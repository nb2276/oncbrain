import { describe, it, expect, vi } from 'vitest';
import { rmSync, existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bytesTimeoutFor,
  downloadTelegramFile,
  saveSlidePhotoBytes,
  isSafeSlidePath,
  TelegramFileError,
} from '../src/lib/slide-photo-storage.ts';

function makeFetchMock(
  metaResponse: unknown,
  bytesResponse: { body: Buffer | string; ok?: boolean; status?: number } = { body: 'BYTES' },
) {
  let call = 0;
  return vi.fn(async (url: string) => {
    call++;
    if (call === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => metaResponse,
      } as unknown as Response;
    }
    return {
      ok: bytesResponse.ok ?? true,
      status: bytesResponse.status ?? 200,
      arrayBuffer: async () =>
        typeof bytesResponse.body === 'string'
          ? Buffer.from(bytesResponse.body).buffer
          : bytesResponse.body.buffer.slice(
              bytesResponse.body.byteOffset,
              bytesResponse.body.byteOffset + bytesResponse.body.byteLength,
            ),
    } as unknown as Response;
  });
}

describe('downloadTelegramFile', () => {
  it('two-call flow: getFile → file bytes', async () => {
    // Magic bytes for a tiny JPEG (FFD8FF)
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const fetchImpl = makeFetchMock(
      { ok: true, result: { file_path: 'photos/file_42.jpg', file_size: 6 } },
      { body: jpegBytes },
    );
    const out = await downloadTelegramFile('AgADBQADr', 'fake-token', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(out.mime_type).toBe('image/jpeg');
    expect(out.ext).toBe('jpg');
    expect(out.buffer.equals(jpegBytes)).toBe(true);
  });

  it('detects PNG by magic bytes (header)', async () => {
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const fetchImpl = makeFetchMock(
      { ok: true, result: { file_path: 'photos/file_42.png', file_size: 12 } },
      { body: pngBytes },
    );
    const out = await downloadTelegramFile('AgADBQADr', 'fake-token', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(out.mime_type).toBe('image/png');
    expect(out.ext).toBe('png');
  });

  it('throws auth on missing token', async () => {
    await expect(downloadTelegramFile('AgADBQADr', '')).rejects.toMatchObject({ kind: 'auth' });
  });

  it('throws not_found when getFile result lacks file_path', async () => {
    const fetchImpl = makeFetchMock({ ok: false, description: 'file not found' });
    await expect(
      downloadTelegramFile('bad-id', 'fake-token', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('throws auth on 401 from getFile', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({}),
    }));
    await expect(
      downloadTelegramFile('AgADBQADr', 'fake-token', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'auth', status: 401 });
  });

  it('throws too_large on a 400 whose description says the file is too big', async () => {
    // The real failure mode: Telegram's getFile rejects a >20MB file with 400
    // BEFORE returning any file_size, so the MAX_BYTES check below never runs.
    // PIIS1879850026002730.pdf (22.5MB) hit exactly this and was silently
    // retried forever as if it were a transient 'network' failure.
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ ok: false, error_code: 400, description: 'Bad Request: file is too big' }),
    }));
    await expect(
      downloadTelegramFile('AgADBQADr', 'fake-token', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'too_large', status: 400 });
  });

  it('throws not_found (not network) on an unrecognized 400', async () => {
    // An invalid/expired file_id also 400s. Not the size case, but still
    // permanent — retrying an invalid file_id never succeeds either.
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ ok: false, error_code: 400, description: 'Bad Request: wrong file_id' }),
    }));
    await expect(
      downloadTelegramFile('bad-id', 'fake-token', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'not_found', status: 400 });
  });

  it('still classifies a 400 with an unparseable body as permanent, not network', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => {
        throw new Error('not json');
      },
    }));
    await expect(
      downloadTelegramFile('bad-id', 'fake-token', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'not_found', status: 400 });
  });

  it('throws too_large when file_size exceeds cap', async () => {
    const fetchImpl = makeFetchMock({
      ok: true,
      result: { file_path: 'photos/big.jpg', file_size: 50 * 1024 * 1024 },
    });
    await expect(
      downloadTelegramFile('big-id', 'fake-token', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'too_large' });
  });
});

describe('downloadTelegramFile time limit and retries (2026-12-30)', () => {
  const PDF = Buffer.from('%PDF-1.7 body');
  // A scripted Telegram: each entry answers one file download; getFile always works.
  function telegram(downloads: (((signal: AbortSignal) => Promise<ArrayBuffer>) | Error)[]) {
    const calls = { meta: 0, bytes: 0 };
    const impl = async (url: string, init: { signal: AbortSignal }) => {
      if (url.includes('/getFile?')) {
        calls.meta++;
        return { ok: true, status: 200, json: async () => ({ ok: true, result: { file_path: 'documents/f.pdf', file_size: 14_557_619 } }) };
      }
      const d = downloads[calls.bytes++];
      if (d instanceof Error) throw d;
      return { ok: true, status: 200, arrayBuffer: () => d(init.signal) };
    };
    return { calls, fetchImpl: impl as unknown as typeof fetch };
  }
  const good = async () => new Uint8Array(PDF).buffer;
  const after = (ms: number) => (signal: AbortSignal) =>
    new Promise<ArrayBuffer>((res, rej) => {
      const t = setTimeout(() => res(new Uint8Array(PDF).buffer), ms);
      signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('This operation was aborted', 'AbortError')); });
    });

  it('gives a file time for its size, and never under a minute', () => {
    expect(bytesTimeoutFor(200_000)).toBe(60_000);
    expect(bytesTimeoutFor(14_557_619)).toBe(146_000);
    expect(bytesTimeoutFor(undefined)).toBeGreaterThanOrEqual(250_000);
  });

  it('a download slower than the getFile limit still arrives', async () => {
    const t = telegram([after(80)]);
    const out = await downloadTelegramFile('id', 'tok', { fetchImpl: t.fetchImpl, timeoutMs: 20, retryDelaysMs: [] });
    expect(out.buffer.equals(PDF)).toBe(true);
  });

  it('tries a network failure again, from getFile', async () => {
    const t = telegram([new TypeError('fetch failed'), good]);
    const out = await downloadTelegramFile('id', 'tok', { fetchImpl: t.fetchImpl, retryDelaysMs: [0, 0] });
    expect(out.buffer.equals(PDF)).toBe(true);
    expect(t.calls).toEqual({ meta: 2, bytes: 2 });
  });

  it('gives up after the last retry with a retryable error that names the time-out, not the token', async () => {
    const t = telegram([after(5_000), after(5_000), after(5_000)]);
    const err = await downloadTelegramFile('id', 'SECRET', { fetchImpl: t.fetchImpl, bytesTimeoutMs: 10, retryDelaysMs: [0, 0] }).catch((e) => e);
    expect(err).toBeInstanceOf(TelegramFileError);
    expect(err.kind).toBe('network');
    expect(err.message).toMatch(/file download timed out/);
    expect(err.message).not.toContain('SECRET');
    expect(t.calls.bytes).toBe(3);
  });

  it('does not repeat a permanent refusal', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ description: 'Bad Request: file is too big' }) }));
    await expect(downloadTelegramFile('id', 'tok', { fetchImpl: fetchImpl as unknown as typeof fetch, retryDelaysMs: [0, 0] })).rejects.toMatchObject({ kind: 'too_large' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('saveSlidePhotoBytes', () => {
  it('writes the file under data/slide-photos/<date>/<uuid>.<ext>', () => {
    // Work in a scratch CWD so the test doesn't pollute the repo.
    const scratch = mkdtempSync(join(tmpdir(), 'oncbrain-slide-test-'));
    const prevCwd = process.cwd();
    process.chdir(scratch);
    try {
      const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
      const result = saveSlidePhotoBytes({
        buffer,
        ext: 'jpg',
        bookmarkDate: '2026-05-18',
      });
      expect(existsSync(result.absPath)).toBe(true);
      expect(result.relPath).toMatch(/^data\/slide-photos\/2026-05-18\/[a-f0-9-]{36}\.jpg$/);
      expect(result.hash).toMatch(/^[a-f0-9]{64}$/);
      expect(readFileSync(result.absPath).equals(buffer)).toBe(true);
    } finally {
      process.chdir(prevCwd);
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('rejects unsafe extension (path-traversal attempt)', () => {
    expect(() =>
      saveSlidePhotoBytes({
        buffer: Buffer.alloc(0),
        ext: '../etc',
        bookmarkDate: '2026-05-18',
      }),
    ).toThrow(/unsafe extension/);
  });

  it('rejects malformed bookmark_date', () => {
    expect(() =>
      saveSlidePhotoBytes({
        buffer: Buffer.alloc(0),
        ext: 'jpg',
        bookmarkDate: 'today',
      }),
    ).toThrow(/YYYY-MM-DD/);
  });
});

describe('isSafeSlidePath', () => {
  it('returns false for paths outside SLIDES_ROOT', () => {
    expect(isSafeSlidePath('/etc/passwd')).toBe(false);
    expect(isSafeSlidePath('../../../etc/passwd')).toBe(false);
  });

  it('returns false for nonexistent files even under SLIDES_ROOT', () => {
    expect(isSafeSlidePath('data/slide-photos/2026-05-18/nonexistent.jpg')).toBe(false);
  });
});
