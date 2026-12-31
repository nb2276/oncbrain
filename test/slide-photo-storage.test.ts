import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { rmSync, existsSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bytesTimeoutFor,
  downloadTelegramFile,
  resetDownloadRetryState,
  saveSlidePhotoBytes,
  isSafeSlidePath,
  TelegramFileError,
  type DownloadResult,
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
      body: new Response(bytesResponse.body as BodyInit).body,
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

describe('downloadTelegramFile time limits and retries (2026-12-30)', () => {
  // Fake clock and no option overrides unless a test says so: these assert the
  // limits the nightly job really uses.
  beforeEach(() => { vi.useFakeTimers(); resetDownloadRetryState(); });
  afterEach(() => vi.useRealTimers());

  const SIZE = 14_557_619;
  const sleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((res, rej) => {
      const t = setTimeout(res, ms);
      signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('This operation was aborted', 'AbortError')); });
    });
  /** `chunks` pieces, one every `gapMs`; then the connection hangs if `hang`. */
  const stream = (chunks: number, gapMs: number, hang = false) => async function* (signal: AbortSignal) {
    for (let i = 0; i < chunks; i++) { await sleep(gapMs, signal); yield Buffer.from('%PDF-'); }
    if (hang) await sleep(1e9, signal);
  };
  type Body = (signal: AbortSignal) => AsyncIterable<Uint8Array>;
  function telegram(next: (n: number) => Body | Error) {
    const calls = { meta: 0, bytes: 0 };
    const impl = async (url: string, init: { signal: AbortSignal }) => {
      if (url.includes('/getFile?')) {
        calls.meta++;
        return { ok: true, status: 200, json: async () => ({ ok: true, result: { file_path: 'documents/f.pdf', file_size: SIZE } }) };
      }
      const d = next(calls.bytes++);
      if (d instanceof Error) throw d;
      return { ok: true, status: 200, body: d(init.signal) };
    };
    return { calls, fetchImpl: impl as unknown as typeof fetch };
  }
  /** Runs one download to its end on the fake clock: [result or error, seconds]. */
  async function run(fetchImpl: typeof fetch): Promise<[DownloadResult | TelegramFileError, number]> {
    const t0 = Date.now();
    let done: [DownloadResult | TelegramFileError, number] | undefined;
    void downloadTelegramFile('id', 'SECRET', { fetchImpl }).then(
      (v) => { done = [v, (Date.now() - t0) / 1000]; },
      (e) => { done = [e, (Date.now() - t0) / 1000]; },
    );
    while (!done) await vi.advanceTimersByTimeAsync(500);
    return done;
  }

  it('gives a file time for its size, and never under a minute', () => {
    expect(bytesTimeoutFor(200_000)).toBe(60_000);
    expect(bytesTimeoutFor(SIZE)).toBe(146_000);
    expect(bytesTimeoutFor(undefined)).toBeGreaterThanOrEqual(250_000);
  });

  it('a 14.6 MB file that takes 100 s arrives on the first try', async () => {
    const t = telegram(() => stream(10, 10_000));
    const [out] = await run(t.fetchImpl);
    expect((out as DownloadResult).buffer?.length).toBe(50);
    expect(t.calls.bytes).toBe(1);
  });

  it('a file still trickling after its whole-file limit is cut off', async () => {
    const [err, secs] = await run(telegram(() => stream(1e6, 20_000)).fetchImpl);
    expect((err as Error).message).toBe('file download timed out after 146 s');
    expect(secs).toBeLessThan(3 * 146 + 15);
  });

  it('tries a network failure again, from getFile', async () => {
    const t = telegram((n) => (n === 0 ? new TypeError('fetch failed') : stream(1, 1)));
    const [out] = await run(t.fetchImpl);
    expect((out as DownloadResult).buffer?.toString()).toBe('%PDF-');
    expect(t.calls).toEqual({ meta: 2, bytes: 2 });
  });

  it('a stalled download ends after 30 s without data, three times, and never names the token', async () => {
    const t = telegram(() => stream(1, 1, true));
    const [err, secs] = await run(t.fetchImpl);
    expect(err).toBeInstanceOf(TelegramFileError);
    expect((err as TelegramFileError).kind).toBe('network');
    expect((err as Error).message).toBe('file download timed out after 30 s');
    expect((err as Error).message).not.toContain('SECRET');
    expect(t.calls.bytes).toBe(3);
    expect(secs).toBeLessThan(110);
  });

  it('an outage stops the retries: 13 stalled files take minutes, and a success turns retries back on', async () => {
    let down = true;
    const t = telegram(() => (down ? stream(0, 0, true) : stream(1, 1)));
    let secs = 0;
    for (let i = 0; i < 13; i++) secs += (await run(t.fetchImpl))[1];
    expect(t.calls.bytes).toBe(3 + 3 + 11);
    expect(secs).toBeLessThan(10 * 60);
    down = false;
    await run(t.fetchImpl);
    down = true;
    const before = t.calls.bytes;
    await run(t.fetchImpl);
    expect(t.calls.bytes - before).toBe(3);
  });

  it('a connection dropped inside the getFile answer is retried; invalid JSON is not', async () => {
    const meta = (err: Error) => {
      const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => { throw err; } }));
      return f as unknown as typeof fetch & typeof f;
    };
    const dropped = meta(new TypeError('terminated'));
    expect((await run(dropped))[0]).toMatchObject({ kind: 'network' });
    expect(dropped).toHaveBeenCalledTimes(3);
    const bad = meta(new SyntaxError('Unexpected token'));
    expect((await run(bad))[0]).toMatchObject({ kind: 'parse' });
    expect(bad).toHaveBeenCalledTimes(1);
  });

  it('does not repeat a permanent refusal', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ description: 'Bad Request: file is too big' }) }));
    expect((await run(fetchImpl as unknown as typeof fetch))[0]).toMatchObject({ kind: 'too_large' });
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
