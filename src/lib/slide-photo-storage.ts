// Slide photo storage. Downloads Telegram photos via getFile API, saves
// to data/slide-photos/<date>/<uuid>.<ext>, computes hash, runs OCR.
//
// Telegram getFile flow:
//   1. POST /bot<TOKEN>/getFile?file_id=AgADBQADr...
//      → { ok: true, result: { file_path: "photos/file_42.jpg", file_size: ..., file_unique_id: ... } }
//   2. GET https://api.telegram.org/file/bot<TOKEN>/<file_path>
//      → raw bytes
//
// File-size cap: Telegram supports up to 20MB via getFile (regular photos
// are well under 1MB after Telegram's compression). We hard-cap at 25MB
// to surface anomalies (very large documents masquerading as photos).
//
// Path safety: filenames are UUID v4. Path joins resolve under data/
// slide-photos/. Defense-in-depth check rejects anything that escapes.

import { writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export type TelegramPhotoMeta = {
  file_id: string;
  file_unique_id: string;
  width?: number;
  height?: number;
  file_size?: number;
};

export class TelegramFileError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'not_found' | 'too_large' | 'network' | 'parse',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TelegramFileError';
  }
}

const MAX_BYTES = 25 * 1024 * 1024;
const SLIDES_ROOT = resolve(process.cwd(), 'data/slide-photos');

export type DownloadResult = {
  buffer: Buffer;
  mime_type: string;
  ext: string;
};

type DownloadOpts = {
  fetchImpl?: typeof fetch;
  /** getFile call. Default 15 s. */
  timeoutMs?: number;
  /** Whole byte download. Default from the file size (bytesTimeoutFor). */
  bytesTimeoutMs?: number;
  /** Byte download with no data arriving. Default 30 s. */
  idleTimeoutMs?: number;
  /** Waits before the 2nd, 3rd, ... attempt. */
  retryDelaysMs?: readonly number[];
};

// Time allowed for the byte download: 100 KB/s, and never under a minute. A
// fixed 15 s cut off a 14.6 MB PDF on 2026-12-30, and would have every night.
export function bytesTimeoutFor(fileSize: number | undefined): number {
  return Math.max(60_000, Math.ceil((fileSize ?? MAX_BYTES) / 100_000) * 1000);
}

// Downloads in a row that used up their retries. After two, Telegram is down
// rather than slow: later files get one attempt until one succeeds, so a long
// queue cannot hold the build, the publish and the audit behind it.
let exhaustedInARow = 0;

/** Test hook: a process normally handles one enrichment run. */
export function resetDownloadRetryState(): void {
  exhaustedInARow = 0;
}

// Returns the file's bytes + detected extension. Throws TelegramFileError on
// auth/network/oversize failure. A 'network' failure is tried again in the same
// run: waiting for the next night's run left a paper off its day's digest.
export async function downloadTelegramFile(
  fileId: string,
  token: string,
  opts: DownloadOpts = {},
): Promise<DownloadResult> {
  if (!token) throw new TelegramFileError('Missing TELEGRAM_BOT_TOKEN', 'auth');
  const delays = opts.retryDelaysMs ?? [2_000, 10_000];
  for (let attempt = 0; ; attempt++) {
    try {
      const out = await downloadOnce(fileId, token, opts);
      exhaustedInARow = 0;
      return out;
    } catch (err) {
      if (!(err instanceof TelegramFileError) || err.kind !== 'network') throw err;
      if (attempt >= delays.length || exhaustedInARow >= 2) {
        exhaustedInARow++;
        throw err;
      }
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
}

// A failed fetch or body read, as a TelegramFileError. The message never holds
// the URL, which carries the token.
function networkError(step: string, err: unknown, timedOut: boolean, timeoutMs: number): TelegramFileError {
  if (err instanceof TelegramFileError) return err;
  return new TelegramFileError(
    timedOut ? `${step} timed out after ${Math.round(timeoutMs / 1000)} s` : `${step}: ${(err as Error).message}`,
    'network',
  );
}

// One attempt at the two-call Telegram getFile pattern.
async function downloadOnce(fileId: string, token: string, opts: DownloadOpts): Promise<DownloadResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 15_000;

  // Step 1: resolve file_id → file_path via getFile. Bound it with the same
  // timeout as the byte download — a hung getFile (Telegram incident, network
  // black hole) would otherwise block the whole enrich:inbox run (and the cron
  // chained behind it) indefinitely, since this call had no AbortController.
  const metaUrl = `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`;
  const metaController = new AbortController();
  const metaTimer = setTimeout(() => metaController.abort(), timeoutMs);
  // Keep the timer active through the JSON body read, not just the fetch: a
  // server can send headers then stall during the body, which would hang
  // metaRes.json() indefinitely if the timer were already cleared.
  let metaJson: { ok?: boolean; result?: { file_path?: string; file_size?: number } };
  try {
    const metaRes = await fetchImpl(metaUrl, { signal: metaController.signal });
    if (metaRes.status === 401 || metaRes.status === 403) {
      throw new TelegramFileError(`Telegram getFile auth failed (${metaRes.status})`, 'auth', metaRes.status);
    }
    // Telegram answers getFile with 400 whenever it refuses the request
    // outright, never as a transient blip — almost always "file is too big"
    // (its hard server-side 20MB download cap, which a MAX_BYTES check below
    // never sees because getFile fails before returning a file_size at all)
    // or an invalid/expired file_id. Retrying changes nothing either way, so
    // this must not fall into the generic 'network' branch below (retryable):
    // a PDF over 20MB retried silently forever with no curator DM is exactly
    // how PIIS1879850026002730.pdf (22.5MB, 2026-09-20) went unprocessed for
    // a week without ever surfacing.
    if (metaRes.status === 400) {
      let description = '';
      try {
        const body = (await metaRes.json()) as { description?: string };
        description = body.description ?? '';
      } catch {
        // Telegram's error body is normally valid JSON; an unparseable one
        // still means this exact request will never succeed — fall through
        // with an empty description rather than treating it as transient.
      }
      if (/too big/i.test(description)) {
        throw new TelegramFileError(`Telegram getFile: ${description}`, 'too_large', 400);
      }
      throw new TelegramFileError(`Telegram getFile: ${description || 'Bad Request'}`, 'not_found', 400);
    }
    if (!metaRes.ok) {
      throw new TelegramFileError(`Telegram getFile HTTP ${metaRes.status}`, 'network', metaRes.status);
    }
    try {
      metaJson = await metaRes.json();
    } catch (err) {
      // Only complete-but-invalid JSON is a permanent parse failure. A timeout
      // or a dropped connection during the body read is TRANSIENT (network):
      // 'parse' would permanently park the PDF (only 'network' is retried by
      // the enrichment loop).
      if (!(err instanceof SyntaxError) || metaController.signal.aborted) throw err;
      throw new TelegramFileError(`getFile JSON parse: ${(err as Error).message}`, 'parse');
    }
  } catch (err) {
    throw networkError('getFile', err, metaController.signal.aborted, timeoutMs);
  } finally {
    clearTimeout(metaTimer);
  }
  if (!metaJson.ok || !metaJson.result?.file_path) {
    throw new TelegramFileError('getFile response missing file_path', 'not_found');
  }
  if (metaJson.result.file_size && metaJson.result.file_size > MAX_BYTES) {
    throw new TelegramFileError(
      `File too large: ${metaJson.result.file_size} > ${MAX_BYTES}`,
      'too_large',
    );
  }

  // Step 2: download bytes.
  const bytesUrl = `https://api.telegram.org/file/bot${token}/${metaJson.result.file_path}`;
  const bytesTimeoutMs = opts.bytesTimeoutMs ?? bytesTimeoutFor(metaJson.result.file_size);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), bytesTimeoutMs);
  // A stalled connection ends long before the whole-file limit.
  const idleMs = opts.idleTimeoutMs ?? 30_000;
  let stalled = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, idleMs);
  };
  alive();
  try {
    const bytesRes = await fetchImpl(bytesUrl, { signal: controller.signal });
    if (!bytesRes.ok) {
      throw new TelegramFileError(`Bytes download HTTP ${bytesRes.status}`, 'network', bytesRes.status);
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of bytesRes.body as unknown as AsyncIterable<Uint8Array>) {
      alive();
      total += chunk.byteLength;
      if (total > MAX_BYTES) throw new TelegramFileError(`Downloaded more than ${MAX_BYTES} bytes`, 'too_large');
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    const { ext, mime_type } = sniffImageType(buffer, metaJson.result.file_path);
    return { buffer, mime_type, ext };
  } catch (err) {
    throw networkError('file download', err, controller.signal.aborted, stalled ? idleMs : bytesTimeoutMs);
  } finally {
    clearTimeout(timer);
    clearTimeout(idleTimer);
  }
}

// Magic-bytes sniff. Telegram doesn't always send a content-type header that
// matches the actual bytes (especially for documents); we read the file's
// own magic to be safe. Falls back to extension from the file_path.
function sniffImageType(buffer: Buffer, file_path: string): { ext: string; mime_type: string } {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime_type: 'image/jpeg' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime_type: 'image/png' };
  }
  if (buffer.length >= 6 && buffer.subarray(0, 6).toString('ascii').startsWith('GIF8')) {
    return { ext: 'gif', mime_type: 'image/gif' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime_type: 'image/webp' };
  }
  // Fallback to file_path extension if magic didn't match.
  const ext = (file_path.split('.').pop() ?? 'bin').toLowerCase();
  return { ext, mime_type: `image/${ext === 'jpg' ? 'jpeg' : ext}` };
}

// Save a slide photo to data/slide-photos/<date>/<uuid>.<ext>.
// Returns the absolute path + sha256 hash for cache + dedup.
// Refuses to write outside SLIDES_ROOT (defense-in-depth against path traversal).
export function saveSlidePhotoBytes(opts: {
  buffer: Buffer;
  ext: string;
  bookmarkDate: string;
}): { absPath: string; relPath: string; hash: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.bookmarkDate)) {
    throw new Error(`bookmarkDate must be YYYY-MM-DD, got: ${opts.bookmarkDate}`);
  }
  if (!/^[a-z0-9]{1,5}$/i.test(opts.ext)) {
    throw new Error(`unsafe extension: ${opts.ext}`);
  }
  const uuid = randomUUID();
  const dir = join(SLIDES_ROOT, opts.bookmarkDate);
  const absPath = resolve(dir, `${uuid}.${opts.ext.toLowerCase()}`);
  if (!absPath.startsWith(SLIDES_ROOT + '/')) {
    throw new Error('refused: resolved path escapes SLIDES_ROOT');
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(absPath, opts.buffer);
  const hash = createHash('sha256').update(opts.buffer).digest('hex');
  // Relative path is what gets persisted in DB so the repo is portable.
  const relPath = `data/slide-photos/${opts.bookmarkDate}/${uuid}.${opts.ext.toLowerCase()}`;
  return { absPath, relPath, hash };
}

// Sanity: make sure the path resolves under SLIDES_ROOT before any read/write.
// Used by Astro static route in Phase E too.
export function isSafeSlidePath(p: string): boolean {
  try {
    const abs = resolve(p);
    return abs.startsWith(SLIDES_ROOT + '/') && existsSync(abs) && statSync(abs).isFile();
  } catch {
    return false;
  }
}

// Used by Phase E rendering layer (not yet shipped) to expose the SLIDES_ROOT
// constant without forcing the import path back into Astro pages.
export const SLIDE_PHOTOS_ROOT = SLIDES_ROOT;
