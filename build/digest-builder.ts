// CLI entry point: build one date's digest.
//
// Usage:
//   npm run build:day                            # today
//   npm run build:day -- --date=2026-05-18
//   npm run build:day -- --date=2026-05-18 --dry-run
//   npm run build:day -- --conf=asco2026         # all dates for a conference
//   npm run build:day -- --backfill              # all dates with bookmarks
//
// Flow per date:
//   1. Read bookmarks from SQLite for that date.
//   2. For any bookmark with fetched_via='pending', try oEmbed. Save result back.
//   3. Run the LLM digest pipeline over the resulting tweet set.
//   4. Write the digest to data/digests/<date>.json (committed artifact).
//   5. Write an Obsidian-flavored markdown twin to data/obsidian/<date>[-<conf>].md.
//
// The Astro build then reads these JSON files to produce static digest pages.

import { stampStudyMeetings } from '../src/lib/study-meeting.ts';
import 'dotenv/config';
import {
  openDb,
  queueRebuild,
  listBookmarks,
  listAllSourceDates,
  listPapers,
  listSlideUploads,
  updateBookmarkFetched,
  updateBookmarkOcrTexts,
  dominantConferenceForDate,
  datesWithConference,
  getConference,
  todayIso,
  type Bookmark,
  type Paper,
  type SlideUpload,
} from '../src/lib/db.ts';
import { fetchTweet, TweetFetchError } from '../src/lib/twitter-fetch.ts';
import { parseAllowedChatIds } from '../src/lib/telegram-ingest.ts';
import {
  buildDigest,
  stripPublishedQuotes,
  createRelatedTrialsRunCache,
  type DigestInputItem,
  type DigestInputTweet,
  type DigestInputPaper,
  type DigestInputSlide,
  type DigestOutput,
  type RelatedTrialsRunCache,
  type EnrichRelatedTrialsDeps,
  type DigestStudy,
} from '../src/lib/llm-pipeline.ts';
import { renderObsidian, obsidianNoteName, staleObsidianNotes } from '../src/lib/obsidian-export.ts';
import { archiveTweetImages, isMediaArchiveEnabled } from '../src/lib/tweet-media-archive.ts';
import { markFigureSourcedDetails } from '../src/lib/source-tier.ts';
import { lostPublishedStudies, publishRegressionMessage } from '../src/lib/publish-regression.ts';
import { redactContacts } from '../src/lib/redact.ts';
import {
  loadOverrides,
  applyOverrides,
  formatOverrideSummary,
  saveOverrides,
} from '../src/lib/digest-overrides.ts';
import {
  planLineage,
  findMergedPriors,
  supersedesFrom,
  type LineageArtifact,
  remainingAfterSuppress,
} from '../src/lib/lineage-pass.ts';
import { paperBasis } from '../src/lib/source-basis.ts';
import { persistSlugs } from '../src/lib/slug-persistence.ts';
import { buildPriorIndex, findPriorEstimate, studiesFromArtifacts } from '../src/lib/prior-estimate.ts';
import { clampPreprintVerdict } from '../src/lib/preprint.ts';
import { stripReviewVerdicts, coerceConsensusVerdicts, enforcePresentationInvariants } from '../src/lib/content-type.ts';
import {
  auditDigestSelfConsistency,
  formatUntraceableHeadlines,
  headlineNumbersMissingFromCards,
} from '../src/lib/self-consistency.ts';
import { ingestApprovedResolutions, crossDateResolvedPapers } from '../src/lib/review-trial-ingest.ts';
import { fetchPubMedPaper, type PubMedPaper } from '../src/lib/pubmed-client.ts';
import { listResolutions, isLocalDripPaper } from '../src/lib/db.ts';
import type Database from 'better-sqlite3';

// v0.17 (T6): on each review study, attach discussed_trial_links — a map from a
// discussed-trial acronym (normalized) to the slug of the same-date study that
// was auto-resolved from it. The join is by PMID (robust), not name: the
// manifest gives (review paper, acronym) → chosen_pmid; we map chosen_pmid →
// v0.26 (Thread 1): after Phase 2, deterministically mark each bullet whose
// significant number was read from a figure — union figure OCR (structured
// preferred over raw) across the study's SOURCE papers, minus the abstract. The
// trust signal on the shareable card never depends on the LLM. Mutates
// study.details in place; studies with no figure OCR on any source are left
// untouched (fresh Phase-2 details carry no tier). Exported for testing.
export function markFigureSourcedStudies(digest: DigestOutput, papers: Paper[]): void {
  const byId = new Map(papers.map((p) => [p.id, p] as const));
  for (const site of digest.sites) {
    for (const study of site.studies) {
      const figParts: string[] = [];
      const absParts: string[] = [];
      for (const ref of study.source_ids ?? []) {
        if (ref.type !== 'paper') continue;
        const p = byId.get(ref.id);
        if (!p) continue;
        const fig = p.figure_structured_md || p.figure_ocr_md;
        if (fig) figParts.push(fig);
        if (p.abstract) absParts.push(p.abstract);
      }
      if (figParts.length === 0) continue; // no figure OCR → nothing to vouch for
      study.details = markFigureSourcedDetails(study.details, {
        figureText: figParts.join('\n'),
        abstractText: absParts.join('\n'),
      });
    }
  }
}

// the study whose paper source is that PMID. No-op when nothing was resolved.
export function linkResolvedTrials(
  db: ReturnType<typeof openDb>,
  date: string,
  digest: DigestOutput,
  papers: Paper[],
): void {
  const approved = listResolutions(db, { date, status: 'approved' }).filter((r) => r.chosen_pmid);
  if (approved.length === 0) return;

  const pmidByPaperId = new Map(papers.map((p) => [p.id, p.pmid] as const));
  // chosen PMID → the resolved study's slug.
  const slugByPmid = new Map<string, string>();
  for (const site of digest.sites) {
    for (const study of site.studies) {
      if (!study.slug) continue;
      for (const ref of study.source_ids ?? []) {
        if (ref.type !== 'paper') continue;
        const pmid = pmidByPaperId.get(ref.id);
        if (pmid) slugByPmid.set(pmid, study.slug);
      }
    }
  }

  for (const site of digest.sites) {
    for (const study of site.studies) {
      if (study.content_type !== 'review') continue;
      const reviewPaperId = study.source_ids?.find((s) => s.type === 'paper')?.id;
      if (reviewPaperId == null) continue;
      const links: Record<string, string> = {};
      for (const r of approved) {
        if (r.review_source_paper_id !== reviewPaperId || !r.chosen_pmid) continue;
        const slug = slugByPmid.get(r.chosen_pmid);
        if (slug) links[r.acronym_norm] = slug;
      }
      if (Object.keys(links).length > 0) study.discussed_trial_links = links;
    }
  }
}
import {
  listDigestsStrict,
  assertSlugUniqueness,
  summarizeTagEmissions,
  formatTagEmissionStats,
} from '../src/lib/tag-index.ts';
import { VERDICT_META } from '../src/lib/verdict.ts';
import { toPublicArticleUrl } from '../src/lib/paper-url.ts';
import type { LlmClient } from '../src/lib/llm-client.ts';
import {
  isOcrAvailable,
  ocrImageUrls,
  isOcrEntryFresh,
  type OcrEntry,
} from '../src/lib/vision-ocr.ts';
import { mkdirSync, existsSync, realpathSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { writeFileAtomic } from '../src/lib/atomic-write.ts';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filedPdfMismatch, findFiledPdf } from '../src/lib/pdf-identity.ts';

// DIGEST_THINKING → Phase 2 extended-thinking budget (tokens). Accepts a number
// (e.g. 8000) or a truthy flag (→ 8000 default). Clamped to the api minimum of
// 1024. Returns undefined when unset. Warns when set on the claude-cli backend,
// which can't use it.
function parseThinkingBudget(): number | undefined {
  const raw = process.env.DIGEST_THINKING;
  if (!raw) return undefined;
  const n = Number(raw);
  const budget = Number.isFinite(n) && n > 0 ? Math.max(1024, Math.floor(n)) : 8000;
  const backend = process.env.LLM_BACKEND ?? 'api';
  if (backend !== 'api') {
    console.warn(
      `  [build] DIGEST_THINKING=${raw} set but ignored — extended thinking needs LLM_BACKEND=api (current: ${backend}). Phase 2 model still honors DIGEST_STUDY_MODEL.`,
    );
  }
  return budget;
}

type Args = {
  date?: string; // exact date
  conferenceSlug?: string; // build every date for this conference
  backfill: boolean; // build every date with bookmarks
  dryRun: boolean;
  skipFetch: boolean;
  outDir: string;
  obsidianDir: string;
  overridesDir: string;
};

function parseArgs(argv: string[]): Args {
  const args: Record<string, string | boolean> = {};
  for (const a of argv.slice(2)) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (!m) continue;
    args[m[1]!] = m[2] ?? true;
  }
  const date = typeof args.date === 'string' ? args.date.trim() : undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`--date must be YYYY-MM-DD, got: ${date}`);
  }
  return {
    date,
    conferenceSlug: typeof args.conf === 'string' ? args.conf.trim() : undefined,
    backfill: !!args.backfill,
    dryRun: !!args['dry-run'],
    skipFetch: !!args['skip-fetch'],
    outDir: typeof args.out === 'string' ? args.out : 'data/digests',
    obsidianDir: typeof args.obsidian === 'string' ? args.obsidian : 'data/obsidian',
    overridesDir: typeof args.overrides === 'string' ? args.overrides : 'data/overrides',
  };
}

async function ensureTweetData(
  db: ReturnType<typeof openDb>,
  bookmarks: Bookmark[],
  skipFetch: boolean,
  refetchHtml: boolean,
): Promise<void> {
  if (skipFetch) return;
  // Targets:
  //   - any bookmark still in `pending` state (never fetched)
  //   - if refetchHtml=true: any oembed-fetched bookmark missing either
  //     tweet_html (carry-over from v0.1) or image_urls (carry-over from
  //     v0.2 — added syndication-CDN image extraction in v0.3)
  const needFetch = bookmarks.filter(
    (b) =>
      b.fetched_via === 'pending' ||
      (refetchHtml && b.fetched_via === 'oembed' && (!b.tweet_html || !b.image_urls)),
  );
  if (needFetch.length === 0) return;

  console.log(`  fetching ${needFetch.length} tweet(s) via oEmbed + syndication...`);
  for (const b of needFetch) {
    try {
      const tweet = await fetchTweet(b.url);
      updateBookmarkFetched(db, b.id, {
        author_handle: tweet.author_handle,
        author_name: tweet.author_name,
        tweet_text: tweet.text,
        tweet_html: tweet.html,
        image_urls: tweet.image_urls,
      });
      const imgInfo = tweet.image_urls.length > 0 ? ` (${tweet.image_urls.length} image${tweet.image_urls.length === 1 ? '' : 's'})` : '';
      console.log(`    [fetched] #${b.id}${imgInfo} ${b.url}`);
    } catch (err) {
      if (err instanceof TweetFetchError) {
        console.warn(`    [skip] #${b.id} ${err.kind}: ${b.url}`);
      } else {
        console.warn(`    [skip] #${b.id} unexpected error: ${(err as Error).message}`);
      }
    }
  }
}

function toDigestInput(bookmarks: Bookmark[]): DigestInputTweet[] {
  return bookmarks
    .filter((b) => (b.tweet_text || '').trim().length > 0)
    .map((b) => ({
      source_type: 'tweet' as const,
      id: b.id,
      author: b.author_handle ?? b.author_name ?? null,
      author_name: b.author_name,
      text: b.tweet_text!,
      note: b.notes,
      image_urls: parseImageUrls(b.image_urls),
      // Pipeline consumes just .text aligned to image_urls. Cache metadata
      // (hash, version) stays in the DB layer; the LLM doesn't need it.
      // Contact details on a slide never reach the model or the card (redact.ts).
      image_ocr_texts: parseOcrEntries(b.image_ocr_texts).map((e) => redactContacts(e.text)),
    }));
}

function papersToDigestInput(papers: Paper[], db?: Database.Database): DigestInputPaper[] {
  // v0.66 (Fable r2 D10): a filed PDF that is another paper (paper 19) feeds
  // no full text or figure text; the card rests on the record's abstract.
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  // The checkout that holds the real DB (a rerun worktree symlinks it) also
  // holds the gitignored PDF vault.
  const dbFile = resolve(process.env.DB_PATH || './oncbrain.db');
  const dbRoot = existsSync(dbFile) ? dirname(realpathSync(dbFile)) : root;
  papers = papers.map((p) => {
    if (p.pdf_path && !findFiledPdf(p.pdf_path, [root, dbRoot])) console.warn(`  [pdf-identity] paper #${p.id}: filed PDF not found on this machine; identity not checked`);
    const why = filedPdfMismatch(p, [root, dbRoot]);
    if (!why) return p;
    console.warn(`  [pdf-identity] paper #${p.id}: ${why}; its full text and figure text are not used`);
    return { ...p, fulltext_excerpt_md: null, figure_ocr_md: null, figure_structured_md: null };
  });
  return papers.map((p) => ({
    source_type: 'paper' as const,
    id: p.id,
    local_drip: db ? isLocalDripPaper(db, p.id) : false,
    // data/obsidian/papers/<site>/<file>.pdf: the site enrichment filed it under.
    drip_site: p.pdf_path?.match(/^data\/obsidian\/papers\/([a-z0-9-]+)\//)?.[1] ?? null,
    pmid: p.pmid,
    title: p.title,
    authors: parseJsonStringArray(p.authors_json, 'name'),
    journal: p.journal,
    pub_date: p.pub_date,
    abstract: p.abstract,
    fulltext_excerpt_md: p.fulltext_excerpt_md,
    figure_ocr_md: p.figure_ocr_md,
    figure_structured_md: p.figure_structured_md,
    doi: p.doi,
    mesh_terms: parseJsonStringArray(p.mesh_terms_json),
    note: p.curator_note,
    // v0.66: decided from the row, never by the model (source-basis.ts).
    basis: paperBasis({ fetched_via: p.fetched_via, fulltext_excerpt_md: p.fulltext_excerpt_md, abstract: p.abstract }),
  }));
}

function slidesToDigestInput(slides: SlideUpload[]): DigestInputSlide[] {
  return slides
    .filter((s) => (s.ocr_text || '').trim().length > 0 || (s.source_label || '').trim().length > 0)
    .map((s) => ({
      source_type: 'slide' as const,
      id: s.id,
      file_path: s.file_path,
      source_label: s.source_label,
      ocr_text: s.ocr_text ? redactContacts(s.ocr_text) : s.ocr_text, // curator slide photos too (Opus r5)
      note: s.curator_note,
      width: s.width,
      height: s.height,
    }));
}

// papers.authors_json is stored as [{name, affiliation?}]; mesh_terms_json
// is stored as [string]. Both need tolerant parsing.
function parseJsonStringArray(raw: string | null, field?: string): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    if (field) {
      return parsed
        .map((item) =>
          item && typeof item === 'object' && typeof (item as Record<string, unknown>)[field] === 'string'
            ? ((item as Record<string, unknown>)[field] as string)
            : null,
        )
        .filter((x): x is string => Boolean(x));
    }
    return parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    return [];
  }
}

function parseImageUrls(raw: string | null): string[] {
  return parseStringArray(raw);
}

function parseStringArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

// Parse the JSON-encoded OcrEntry[] from bookmarks.image_ocr_texts. Tolerant
// of legacy shapes — if a row was written before the entry struct existed
// (string[] only), each string becomes an entry with empty hash/version so
// the freshness check will reject it and trigger re-OCR.
function parseOcrEntries(raw: string | null): OcrEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      if (typeof item === 'string') return { text: item, hash: '', version: '' };
      if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>;
        return {
          text: typeof o.text === 'string' ? o.text : '',
          hash: typeof o.hash === 'string' ? o.hash : '',
          version: typeof o.version === 'string' ? o.version : '',
        };
      }
      return { text: '', hash: '', version: '' };
    });
  } catch {
    return [];
  }
}

// OCR every image whose bookmark has missing or stale OcrEntry. Stale =
// version mismatch (per isOcrEntryFresh) or array length mismatch with
// image_urls. Codex amended-plan finding #4 motivates version pinning over
// the old length-equality check.
async function ensureOcrTexts(db: ReturnType<typeof openDb>, bookmarks: Bookmark[]): Promise<void> {
  if (!isOcrAvailable()) return; // graceful skip — wrapper prints warn-once on first call
  const needOcr = bookmarks.filter((b) => {
    const urls = parseImageUrls(b.image_urls);
    if (urls.length === 0) return false;
    const existing = parseOcrEntries(b.image_ocr_texts);
    if (existing.length !== urls.length) return true;
    return !existing.every((e) => isOcrEntryFresh(e));
  });
  if (needOcr.length === 0) return;
  const totalImages = needOcr.reduce((sum, b) => sum + parseImageUrls(b.image_urls).length, 0);
  console.log(`  running on-device OCR on ${totalImages} image(s) from ${needOcr.length} bookmark(s)...`);
  for (const b of needOcr) {
    const urls = parseImageUrls(b.image_urls);
    const entries = await ocrImageUrls(urls);
    updateBookmarkOcrTexts(db, b.id, entries);
    const recognized = entries.filter((e) => e.text.length > 0).length;
    console.log(`    [ocr] #${b.id} ${recognized}/${urls.length} image(s) recognized`);
  }
}

// v0.59: keep a vault copy of every post image in this build (a speaker's
// slides outlive the post). Idempotent: an archived image or a recorded
// permanent miss costs a stat. Best-effort: a miss never fails a build.
// Skipped on --backfill so a corpus refresh doesn't first pull every historic
// image at full resolution before its first LLM call.
async function ensureMediaArchived(bookmarks: Bookmark[], skip: boolean): Promise<void> {
  if (skip || !isMediaArchiveEnabled()) return;
  let saved = 0;
  const failed: string[] = [];
  for (const b of bookmarks) {
    const urls = parseImageUrls(b.image_urls);
    if (urls.length === 0) continue;
    const r = await archiveTweetImages(b.bookmark_date, urls);
    saved += r.saved;
    failed.push(...r.failed);
  }
  if (saved > 0) console.log(`  archived ${saved} post image(s) to the vault`);
  if (failed.length > 0) {
    console.warn(`    [media-archive] ${failed.length} failed${failed.length > 5 ? ' (showing 5)' : ''}`);
    for (const f of failed.slice(0, 5)) console.warn(`    [media-archive] ${f}`);
  }
}

type DigestArtifact = {
  date: string; // YYYY-MM-DD
  conference: { slug: string; name: string } | null;
  generated_at: number;
  // v0.46: per-study slugs this date has published in the PAST but no longer
  // carries, so /study/<date>-<retired>/ can redirect instead of silently
  // serving the home page (the DO catchall returns 200 for any dead path).
  // ACCUMULATES across rebuilds — it is merged forward from the previous
  // artifact, never recomputed, or the second rebuild would forget the first
  // rebuild's rename.
  slug_aliases?: string[];
  digest: DigestOutput;
  bookmarks: Array<{
    id: number;
    url: string;
    bookmark_date: string;
    author_handle: string | null;
    author_name: string | null;
    text: string;
    html: string | null;
    image_urls: string[];
    image_ocr_texts?: string[];
    note: string | null;
    fetched_via: string;
    conference_slug: string | null;
  }>;
  papers?: Array<{
    id: number;
    pmid: string | null;
    doi: string | null;
    pmc_id: string | null;
    title: string;
    authors: string[];
    journal: string | null;
    pub_date: string | null;
    abstract: string | null;
    source_url: string | null; // v0.15.3: curator-submitted article URL — the link for trade-press (no PMID/DOI). A public citation link, not content; safe to publish.
    pdf_path: string | null; // v0.8 PR2: vault location (gitignored, never published)
    note: string | null;
    resolved_from_review: boolean; // v0.17 (T6): auto-resolved from a review's discussed trials
  }>;
  slides?: Array<{
    id: number;
    file_path: string;
    mime_type: string;
    width: number | null;
    height: number | null;
    source_label: string | null;
    ocr_text: string | null;
    note: string | null;
    source_batch_key: string | null;
  }>;
};

function buildArtifact(
  date: string,
  conference: { slug: string; name: string } | null,
  bookmarks: Bookmark[],
  papers: Paper[],
  slides: SlideUpload[],
  digest: DigestOutput,
  // v0.17 P3: paper ids surfaced cross-date from a review's approved manifest.
  // Their stored fetched_via reflects their ORIGINAL date's ingestion (which may
  // not be 'review-resolved'), so force the provenance-pill flag for them.
  forceResolvedFromReview: Set<number> = new Set(),
  slugAliases: string[] = [],
): DigestArtifact {
  return {
    date,
    conference,
    generated_at: Date.now(),
    slug_aliases: slugAliases.length > 0 ? slugAliases : undefined,
    digest,
    bookmarks: bookmarks.map((b) => ({
      id: b.id,
      url: b.url,
      bookmark_date: b.bookmark_date,
      author_handle: b.author_handle,
      author_name: b.author_name,
      text: b.tweet_text!,
      html: b.tweet_html,
      image_urls: parseImageUrls(b.image_urls),
      // Contact details on a slide are not republished (redact.ts).
      image_ocr_texts: parseOcrEntries(b.image_ocr_texts).map((e) => redactContacts(e.text)),
      note: b.notes,
      fetched_via: b.fetched_via,
      conference_slug: b.conference_slug,
    })),
    papers: papers.length > 0
      ? papers.map((p) => ({
          id: p.id,
          pmid: p.pmid,
          doi: p.doi,
          pmc_id: p.pmc_id,
          title: p.title,
          authors: parseJsonStringArray(p.authors_json, 'name'),
          journal: p.journal,
          pub_date: p.pub_date,
          // papers.abstract is publishable: the PDF enrichment path nulls the
          // LLM-from-PDF abstract at the source (inbox-enrichment) so only
          // authoritative provider abstracts (Crossref/PubMed/page meta) are
          // ever stored here. See that IP-boundary comment for why the gate is
          // at ingestion, not here (fetched_via can't tell a Crossref abstract
          // from a leaked one on a pdf-with-DOI row).
          abstract: p.abstract,
          // NOTE: fulltext_excerpt_md, figure_ocr_md, AND figure_structured_md are
          // deliberately NOT written to the committed artifact — all are
          // copyrighted full-text / near-verbatim figure content, and the
          // build-time LLM reads them from the DB (not the artifact), so they have
          // no consumer here. Keeping them out of data/digests keeps copyrighted
          // material out of git (v0.8 IP constraint). pdf_path is a vault path
          // string (file itself stays gitignored) used by the Obsidian embed.
          pdf_path: p.pdf_path,
          // v0.15.3: the curator-submitted article URL, the ONLY link for
          // trade-press papers (UroToday/ASCO Post/OncLive — no PMID/DOI/PMC).
          // toPublicArticleUrl drops the query + fragment (no tracking tags /
          // session tokens leak into the public artifact, codex P1) and rejects
          // non-http(s) schemes (no javascript: in a rendered href). The raw URL
          // stays in the DB as the local audit trail.
          source_url: toPublicArticleUrl(p.source_url),
          note: p.curator_note,
          // v0.17 (T6): true when this paper was auto-resolved from a review's
          // discussed-trials manifest (curator-approved). Drives the StudyCard
          // "surfaced from a review" provenance pill. A boolean, not the raw
          // fetched_via, so internal fetch methods stay out of the public artifact.
          // v0.17 P3: also true for papers surfaced cross-date (forceResolvedFromReview),
          // whose own fetched_via reflects their original date.
          resolved_from_review: p.fetched_via === 'review-resolved' || forceResolvedFromReview.has(p.id),
        }))
      : undefined,
    slides: slides.length > 0
      ? slides.map((s) => ({
          id: s.id,
          file_path: s.file_path,
          mime_type: s.mime_type,
          width: s.width,
          height: s.height,
          source_label: s.source_label,
          ocr_text: s.ocr_text ? redactContacts(s.ocr_text) : s.ocr_text, // curator slide photos too (Opus r5)
          note: s.curator_note,
          source_batch_key: s.source_batch_key,
        }))
      : undefined,
  };
}

// v0.46: the previously published artifact for this same date, or null. Used to
// hold slugs across a rebuild. Best-effort by design: a first build, a
// hand-deleted artifact or a malformed file must not fail the build, it just
// means there is no prior slug to honour.
function readPublishedArtifact(args: Args, date: string): DigestArtifact | null {
  try {
    const p = resolve(args.outDir, `${date}.json`);
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, 'utf8')) as DigestArtifact;
  } catch {
    return null;
  }
}

function readPublishedStudies(args: Args, date: string): DigestStudy[] {
  const prev = readPublishedArtifact(args, date);
  return prev ? prev.digest.sites.flatMap((site) => site.studies) : [];
}

function writeArtifact(args: Args, artifact: DigestArtifact): { json: string; obsidian: string } {
  const jsonPath = resolve(args.outDir, `${artifact.date}.json`);
  if (!existsSync(dirname(jsonPath))) mkdirSync(dirname(jsonPath), { recursive: true });
  // v0.65: card-head quotes are source excerpts and never leave the build.
  // buildDigest already strips them; this is the last door before disk, for
  // every caller of writeArtifact (rebuilds, backfills, overrides).
  stripPublishedQuotes(artifact.digest);
  // Atomic: a torn artifact is a published date that no longer parses, and
  // every pass that reads it degrades to "no prior coverage" — the exact input
  // state that makes lineage treat a returning trial as brand new.
  writeFileAtomic(jsonPath, JSON.stringify(artifact, null, 2) + '\n');

  const obsidianName = obsidianNoteName(artifact.date, artifact.conference?.slug);
  const obsidianPath = resolve(args.obsidianDir, obsidianName);
  if (!existsSync(dirname(obsidianPath))) mkdirSync(dirname(obsidianPath), { recursive: true });
  writeFileAtomic(obsidianPath, renderObsidian(artifact, { publicSiteUrl: process.env.PUBLIC_SITE_URL }));
  // A changed day label renames the note; remove the old name's stale twin.
  const readNote = (f: string) => {
    try {
      return readFileSync(resolve(dirname(obsidianPath), f), 'utf8');
    } catch {
      return null;
    }
  };
  for (const f of staleObsidianNotes(readdirSync(dirname(obsidianPath)), artifact.date, obsidianName, readNote)) {
    unlinkSync(resolve(dirname(obsidianPath), f));
  }

  return { json: jsonPath, obsidian: obsidianPath };
}

// Exported so the v0.10 backfill smoke test can drive one date end-to-end
// without spawning the CLI: it seeds an in-memory SQLite DB, passes a mock
// LlmClient via `deps.client`, and asserts the written artifact preserves
// study identity, source refs, and tag emissions. CLI callers omit `deps`
// and get the default LlmClient via createLlmClient().
export async function buildOneDate(
  args: Args,
  db: ReturnType<typeof openDb>,
  date: string,
  deps?: {
    client?: LlmClient;
    // v0.13: optional injectable seams for the related-trials orchestrator.
    // `relatedTrialsRunCache` lets `main()` allocate ONE cache and share it
    // across every `buildOneDate` invocation in a backfill so overlapping
    // drug+condition queries dedup across dates (codex round-2 #20). When
    // omitted, buildDigest allocates a per-call cache (single-date semantic).
    // `relatedTrialsDeps` is injectable for tests (ctgovFetch, rerankClient,
    // etc.); production callers omit it.
    relatedTrialsRunCache?: RelatedTrialsRunCache;
    relatedTrialsDeps?: EnrichRelatedTrialsDeps;
    // v0.17 (T5): injectable PubMed fetch for ingesting curator-approved
    // review-trial resolutions. Tests pass a mock; production omits it (defaults
    // to fetchPubMedPaper). The ingest is a no-op when there are no approved
    // resolutions for the date.
    ingestPaper?: (pmid: string) => Promise<PubMedPaper>;
  },
): Promise<void> {
  // v0.17 (T5): pull any curator-APPROVED review-trial resolutions into the DB
  // as ordinary same-date paper sources BEFORE papersForDate is read, so they
  // cluster as normal study cards through the existing pipeline. No-op when none.
  const ingest = await ingestApprovedResolutions(db, date, {
    fetchPaper: deps?.ingestPaper ?? fetchPubMedPaper,
    log: (m) => console.log(m),
  });
  if (ingest.ingested > 0) {
    console.log(`  ${ingest.ingested} approved review-trial(s) ingested as sources`);
  }
  if (ingest.failed > 0) {
    // review fix #5: never let a transient NCBI failure silently publish a
    // digest WITHOUT a curator-approved trial. The approved rows are not
    // consumed, so the next build retries — but surface it loudly now.
    console.warn(
      `  ⚠ ${ingest.failed} approved review-trial(s) FAILED to ingest (transient NCBI error); they will retry on the next build`,
    );
  }

  const allForDate = listBookmarks(db, { bookmark_date: date });
  const papersForDate = listPapers(db, { bookmark_date: date });
  const slidesForDate = listSlideUploads(db, { bookmark_date: date });

  // v0.17 P3 (cross-date surfacing): a review on this date may discuss a trial
  // whose primary paper is already a source on an EARLIER date. papers.pmid is
  // UNIQUE so the row lives on its first date; inject those approved-resolution
  // papers into THIS date's build inputs so the trial gets a card here too (the
  // manifest is the many-to-many review-date↔paper link). De-duped against the
  // date's own paper PMIDs. crossDateIds drives the provenance pill: these
  // papers' stored fetched_via reflects their ORIGINAL date, so resolved_from_review
  // can't key on it for them.
  const sameDatePmids = new Set(
    papersForDate.filter((p) => p.pmid).map((p) => p.pmid as string),
  );
  const crossDatePapers = crossDateResolvedPapers(db, date, sameDatePmids);
  const allPapers = [...papersForDate, ...crossDatePapers];
  const crossDateIds = new Set(crossDatePapers.map((p) => p.id));

  if (allForDate.length === 0 && papersForDate.length === 0 && slidesForDate.length === 0) {
    console.log(`${date}: no bookmarks/papers/slides, skipping.`);
    return;
  }

  // refetchHtml: pick up bookmarks that were saved with v0.1 and never got
  // the oEmbed HTML stored. One-shot backfill on the next build for that date.
  await ensureTweetData(db, allForDate, args.skipFetch, true);

  // v0.4: OCR newly-fetched images via Apple Vision before the LLM call.
  // Reads from the freshly-updated bookmarks. Idempotent — skips bookmarks
  // whose ocr is already aligned with image_urls length.
  const afterFetch = listBookmarks(db, { bookmark_date: date });
  await ensureOcrTexts(db, afterFetch);
  // Not on --backfill (see above), and never on --dry-run / --skip-fetch: both
  // promise no network and no writes.
  await ensureMediaArchived(afterFetch, args.backfill || args.dryRun || args.skipFetch);

  // Re-read after the fetch step may have updated rows.
  const bookmarks = listBookmarks(db, { bookmark_date: date }).filter(
    (b) => (b.tweet_text || '').trim().length > 0,
  );
  if (bookmarks.length === 0 && papersForDate.length === 0 && slidesForDate.length === 0) {
    console.warn(`${date}: no usable items after fetch; skipping.`);
    return;
  }

  const confSlug = dominantConferenceForDate(db, date);
  const conference = confSlug ? getConference(db, confSlug) : undefined;
  const confMeta = conference ? { slug: conference.slug, name: conference.name } : null;

  console.log(
    `${date}${confMeta ? ` · ${confMeta.name}` : ''}: ${bookmarks.length} tweet(s), ${papersForDate.length} paper(s), ${slidesForDate.length} slide(s)` +
      (crossDatePapers.length > 0 ? ` + ${crossDatePapers.length} cross-date review-trial(s)` : '') +
      ` → digest`,
  );

  const tweetInputs = toDigestInput(bookmarks);
  const paperInputs = papersToDigestInput(allPapers, db);
  const slideInputs = slidesToDigestInput(slidesForDate);
  const inputs: DigestInputItem[] = [...tweetInputs, ...paperInputs, ...slideInputs];
  // Dry-run must NOT write: the committed data/digests/<date>.json and the
  // Obsidian note are publish-on-push artifacts, and the old placeholder-digest
  // path fell through to writeArtifact below, clobbering the real committed
  // digest with a hollow one (a documented footgun). Log what would happen and
  // return before any LLM call, override application, or disk write.
  if (args.dryRun) {
    console.log(
      `  [dry-run] LLM not called; would process ${inputs.length} input(s) ` +
        `(${tweetInputs.length} tweet, ${paperInputs.length} paper, ${slideInputs.length} slide) ` +
        `→ would write data/digests/${date}.json (committed artifact left untouched)`,
    );
    return;
  }
  let digest: DigestOutput = await buildDigest(inputs, {
      conferenceName: confMeta?.name ?? `Day digest — ${date}`,
      conferenceDay: date,
      client: deps?.client,
      // Optional model overrides (config, not hardcoded). DIGEST_MODEL sets the
      // default for all phases; each phase can also be selected independently —
      // DIGEST_GROUPING_MODEL (Phase 1), DIGEST_STUDY_MODEL (Phase 2, the deep
      // per-study analysis — e.g. 'opus' on claude-cli), DIGEST_SYNTHESIS_MODEL
      // (Phase 3) — each falling back to DIGEST_MODEL, then the client default
      // (sonnet) when unset.
      model: process.env.DIGEST_MODEL || undefined,
      groupingModel: process.env.DIGEST_GROUPING_MODEL || undefined,
      studyModel: process.env.DIGEST_STUDY_MODEL || undefined,
      synthesisModel: process.env.DIGEST_SYNTHESIS_MODEL || undefined,
      // DIGEST_THINKING: extended-thinking token budget for Phase 2 (api backend
      // only). Deeper reasoning before each study agent answers.
      studyThinkingBudget: parseThinkingBudget(),
      // DIGEST_PERSPECTIVE: specialty lens for Phase 2 (e.g. 'radonc', 'medonc').
      // Resolved to prompts/perspectives/<name>.md. Unset = no bias.
      perspectiveName: process.env.DIGEST_PERSPECTIVE || undefined,
      // v0.13: thread the shared cache + injectable seams.
      relatedTrialsRunCache: deps?.relatedTrialsRunCache,
      relatedTrialsDeps: deps?.relatedTrialsDeps,
      // v0.30: resume cache — skip already-built studies on a re-run so a big
      // multi-study date that hit the claude-cli session limit finishes across
      // windows. OFF for --backfill (a refresh path that must rebuild fresh) and
      // when RESUME_CACHE=off (rebuild:queued sets that).
      resumeCache: process.env.RESUME_CACHE !== 'off' && !args.backfill,
    });

  // v0.26 (Thread 1): mark figure-sourced bullets deterministically, before
  // overrides + publish. The union figure OCR / abstract come from this date's
  // source papers.
  markFigureSourcedStudies(digest, papersForDate);

  // T18: build-time tag emission summary so the curator can see at a glance
  // whether Phase 2 produced the expected distribution. Logged before override
  // application — these are the raw LLM emissions, separate from curator-
  // applied corrections (override summary logs immediately after).
  console.log(`  tag emissions: ${formatTagEmissionStats(summarizeTagEmissions(digest))}`);

  // Advisory: a card whose TL;DR states a number its own body never repeats. The
  // quality-eval caught several of these — "the single most visible number on
  // that card isn't the one in its table" — and nothing else looks for them,
  // because every value involved is individually grounded. Never fatal.
  console.log(`  ${formatUntraceableHeadlines(auditDigestSelfConsistency(digest))}`);

  // v0.46: hold each study's PUBLISHED slug across the rebuild. Phase 1 derives
  // the slug from the name it just wrote, so a rebuild silently renames studies
  // and moves their permalinks — five dates rebuilt on 2026-08-10 broke 7 of 12
  // per-study URLs. Identity comes from provenance (same source rows = same
  // card), not the name.
  //
  // MUST run BEFORE overrides: a curator sidecar is keyed to the slug the
  // curator saw on the live site, so the persisted slug is the one it has to
  // match. Running after would reintroduce exactly the silent no-op this fixes.
  // Merged forward from the previous artifact so aliases accumulate; a second
  // rebuild must not forget the first rebuild's rename.
  let retiredSlugs: string[] = readPublishedArtifact(args, date)?.slug_aliases ?? [];
  const previousStudies = readPublishedStudies(args, date);
  if (previousStudies.length > 0) {
    const flat = digest.sites.flatMap((site) => site.studies);
    const { slugs, retired } = persistSlugs(previousStudies, flat);
    let held = 0;
    flat.forEach((study, i) => {
      if (study.slug !== slugs[i]) held++;
      study.slug = slugs[i];
    });
    if (held > 0 || retired.length > 0) {
      console.log(
        `  slug persistence: held ${held} published slug(s) across the rebuild` +
          (retired.length > 0 ? `; retired ${retired.length} (${retired.join(', ')})` : ''),
      );
    }
    retiredSlugs = [...new Set([...retiredSlugs, ...retired])];
  }

  // Apply durable curator overrides last, so suppressed/edited studies survive
  // every rebuild (the LLM regenerates the digest from scratch each run).
  const overrides = loadOverrides(date, args.overridesDir);
  if (overrides) {
    const applied = applyOverrides(digest, overrides, {
      digestDate: date,
      // A Phase 2 casualty means a missing slug may be a VANISHED card rather
      // than a renamed one, which changes how far a provenance-free identity can
      // be trusted to re-point. The LIST, not a flag: the question is whether one
      // of these could be the override's own target.
      droppedStudies: digest.meta?.dropped ?? [],
    });
    digest = applied.digest;
    console.log(`  applied overrides: ${formatOverrideSummary(applied.summary)}`);
    // v0.49: an unmatched SUPPRESS is fatal, not a warning.
    //
    // A suppress override is the curator's explicit decision to hide a card —
    // in practice almost always a cross-date duplicate. The slug is the only
    // handle it has, and a rebuild can rename a study, so the override silently
    // stops applying and the hidden card is PUBLISHED AGAIN with nothing but a
    // WARN buried in a summary line. That is exactly what happened rebuilding
    // 2026-05-17 and 2026-05-18: `radiosa` became `radiosa-mfs-posthoc`,
    // `extend` became `extend-trial`, `peace2-pelvic-rt` became `peace-2`, and
    // three deliberately-suppressed duplicates went live.
    //
    // Fail rather than guess. Matching the intended study by acronym was
    // considered and rejected: `studyDedupKey` derives from the study NAME
    // while an override stores a SLUG, so any fallback is inference, and
    // over-suppressing (silently deleting a card the curator wants) is as bad
    // as under-suppressing. A failed build is loud, safe and one CLI call to
    // fix; a silent republication is invisible.
    //
    // Low operational risk: a fresh date cannot have a stale override, so this
    // can only fire on a REBUILD of a past date, which is where the hazard is.
    if (applied.summary.suppressMissing.length > 0) {
      const missing = applied.summary.suppressMissing.join(', ');
      throw new Error(
        `Suppress override(s) did not match any study on ${date}: ${missing}\n` +
          `  A rebuild probably renamed the study, so a card the curator hid would be PUBLISHED AGAIN.\n` +
          `  Check the current slugs and repoint the override:\n` +
          `    npm run override -- --date=${date} --list\n` +
          `    npm run override -- --date=${date} --unsuppress=<old> --suppress=<new>`,
      );
    }

    // A suppression can strand the DAY'S HEADLINE. Phase 3 synthesises
    // top_line / tldr over every study Phase 2 produced, and overrides are
    // applied afterwards by design (they must survive a rebuild that
    // regenerates the digest from scratch) — so dropping a card can leave the
    // day led by a number no surviving card carries.
    //
    // Latent while suppression was a rare manual act; trial lineage now
    // suppresses automatically, which makes it routine. Rebuilding 2026-07-08
    // after the NRG-GU005 DFS card was superseded left the headline reading
    // "crosses the DFS futility bound (5-yr 89% vs 92%, HR 1.38)" while the
    // only GU005 card left on the page was the quality-of-life one.
    //
    // Reported, not repaired: re-synthesising would spend another LLM call and
    // rewrite a headline the curator may have already edited, and the fix is
    // one --top-line override.
    const orphaned = headlineNumbersMissingFromCards(digest);
    if (applied.summary.suppressed.length > 0 && orphaned.length > 0) {
      console.warn(
        `  WARN headline cites ${orphaned.join(', ')} — no surviving card on ${date} carries ${orphaned.length > 1 ? 'those numbers' : 'that number'} after suppressing ${applied.summary.suppressed.join(', ')}.\n` +
          `    Repoint it:  npm run override -- --date=${date} --top-line="..."`,
      );
    }
  }

  // v0.14.5 (E5): re-assert the preprint verdict cap AFTER overrides. A curator
  // verdict edit runs after the Phase-2 clamp and could otherwise restore an
  // over-confident verdict on a flagged preprint — the clinical-safety floor
  // must hold regardless of override. Idempotent on already-capped verdicts.
  //
  for (const site of digest.sites) {
    for (const study of site.studies) {
      if (study.is_preprint) study.verdict = clampPreprintVerdict(study.verdict) ?? undefined;
    }
  }
  // v0.16: force every `review` (v0.59: and `presentation`) study verdict-less in the same post-override
  // phase (Codex #9). A multi-trial review has no single SOC implication to
  // triage; it surfaces discussed_trials instead. Runs AFTER overrides so a
  // curator verdict edit can't reintroduce one. See stripReviewVerdicts.
  const strippedReviewVerdicts = stripReviewVerdicts(digest);
  if (strippedReviewVerdicts > 0) {
    console.log(`  stripped ${strippedReviewVerdicts} verdict(s) from review/presentation studies`);
  }
  const presentationFixes = enforcePresentationInvariants(digest);
  if (presentationFixes > 0) {
    console.log(`  cleared single-result fields on ${presentationFixes} presentation(s) after overrides`);
  }

  // v0.41: a consensus/guideline document takes the `consensus` verdict. Same
  // post-override phase and same reasoning: the efficacy taxonomy has no bucket
  // for a paper with no efficacy endpoint, and leaving it to the prompt produced
  // a different answer on every build of the same document.
  const coercedConsensus = coerceConsensusVerdicts(digest);
  if (coercedConsensus > 0) {
    console.log(`  set ${coercedConsensus} consensus-guideline verdict(s) to 'consensus'`);
  }

  // Comparator grounding and the DOI backstop run inside buildDigest (see the
  // note there) so the eval exercises them too. Nothing to do here.

  // v0.17 (T6): link each review's discussed-trial acronyms to the same-date
  // study auto-resolved from it (via the approved manifest), so the rendered
  // "Trials discussed" list can deep-link to the resolved card.
  linkResolvedTrials(db, date, digest, allPapers);

  // v0.37 (E5): stamp each study with the same trial's PREVIOUS reading of the
  // same endpoint, when it moved. Runs after overrides so a suppressed card can
  // never become someone's cited prior, and reads only committed artifacts from
  // strictly earlier dates. Build-stamped, never LLM-generated.
  const priorHits = stampPriorEstimates(date, digest, args.outDir);
  for (const h of priorHits) {
    console.log(`  magnitude moved: ${h.slug} ${h.from} → ${h.to} (prior ${h.priorDate})`);
  }
  if (priorHits.length === 0) console.log('  magnitude moved: none');

  // A dropped study warns once mid-Phase-2, which is one line inside a very long
  // cron log. Repeat it in the end-of-build summary where the other one-line
  // verdicts live, so "which study is missing" survives a skim.
  const droppedStudies = digest.meta?.dropped ?? [];
  if (droppedStudies.length > 0) {
    console.warn(
      `  DROPPED ${droppedStudies.length} study(ies): ${droppedStudies.map((d) => d.name).join(', ')} — re-run to retry`,
    );
  }

  // Trial lineage: a trial the digest already covered has come back. Decide
  // whether this is the same objective matured (update — supersede the earlier
  // card), a different objective (new-card — both publish), or the same reading
  // again (duplicate). Runs after prior-estimate so both passes see the same
  // post-override set of studies.
  const pendingSuppressions = applyLineage(db, date, digest, args);

  // Any alias pointing at a slug the date now carries again is stale — drop it
  // so a live study can never be shadowed by a redirect to itself.
  const liveSlugs = new Set(digest.sites.flatMap((site) => site.studies.map((x) => x.slug)));
  const aliases = retiredSlugs.filter((x) => !liveSlugs.has(x));
  // v0.62.2: each study's meeting comes from its own sources, not the day.
  stampStudyMeetings(db, digest);
  const artifact = buildArtifact(date, confMeta, bookmarks, allPapers, slidesForDate, digest, crossDateIds, aliases);

  // A REBUILD MUST NOT PUBLISH A DELETION. Overwriting the artifact is how a
  // Phase 2 flake silently unpublishes an already-live card — see
  // src/lib/publish-regression.ts for the full sequence and why nothing reports
  // it. Fail before the write, so the published artifact survives intact.
  const lostStudies = lostPublishedStudies({
    published: readPublishedStudies(args, date),
    dropped: droppedStudies,
    // What this build DID produce. Without it the name-key fallback cannot tell
    // a removal from a sibling: one trial's efficacy and QoL cards share an
    // acronym key, so a brand-new QoL cluster failing Phase 2 read as the loss
    // of the untouched efficacy card and aborted a healthy publish.
    surviving: digest.sites.flatMap((site) => site.studies),
    intentionallyRemoved: new Set(overrides?.suppress ?? []),
  });
  if (lostStudies.length > 0) {
    throw new Error(publishRegressionMessage(date, lostStudies));
  }
  // v0.66 (adversarial review 1.1): the name-key fallback above cannot see a
  // dropped card that Phase 1 also renamed (172 of 316 cards have no name key),
  // and slug persistence then retires its slug as if it were a rename. On a
  // date that is already published, ANY Phase 2 drop fails the build before the
  // write; the cron queues the date and the next window retries it.
  // REBUILD_ALLOW_DROPS=1 overrides for a deliberate partial publish.
  // A curator suppression is recorded as a drop too; it is intended.
  const realDrops = droppedStudies.filter((d) => !/presentation names a speaker|suppressed via override/.test(d.reason ?? ''));
  if (realDrops.length > 0 && readPublishedStudies(args, date).length > 0 && process.env.REBUILD_ALLOW_DROPS !== '1') {
    throw new Error(
      `${date}: ${realDrops.length} study agent(s) failed (${realDrops.map((d) => `${d.slug}: ${d.reason}`).join('; ')}). ` +
        'The published artifact is kept. Re-run the date (the cache keeps the studies that succeeded).',
    );
  }

  const paths = writeArtifact(args, artifact);

  // The successor is durable. Only now may the predecessor come down — see
  // commitLineageSuppressions for why the order is load-bearing.
  commitLineageSuppressions(db, date, pendingSuppressions, args);
  console.log(`  wrote ${paths.json}`);
  console.log(`  wrote ${paths.obsidian}`);
}

// Trial lineage: apply the update/new-card/duplicate verdict for every study on
// this date whose trial the digest already covered.
//
// The three verdicts get three different actions:
//   update    → stamp `supersedes` on the new card, suppress the earlier one,
//               and queue its date for rebuild so it republishes without it.
//               The reader sees the matured reading at the top of the feed with
//               a link back, not two cards to reconcile.
//   new-card  → nothing. Both publish. A trial's QoL paper and its efficacy
//               paper are two findings.
//   duplicate → suppress the earlier card ONLY when identity is registered
//               (shared NCT) and nothing moved. Otherwise log it and leave the
//               existing curator nudge to ask.
//
// WHOLE-PASS GUARD. Lineage is a curation nicety layered on a digest that is
// already correct without it; it must never be the reason a day fails to
// publish. Same rule the prior-estimate pass and the OG-card mark follow.
export type PendingSuppression = {
  priorDate: string;
  entries: { slug: string; name: string; nct: string | null; source_ids: { type: string; id: number }[] }[];
  stillPublished: Set<string>;
};

function applyLineage(
  db: ReturnType<typeof openDb>,
  date: string,
  digest: { sites: { disease_site?: string | null; studies: DigestStudy[] }[] },
  args: Args,
): PendingSuppression[] {
  if (process.env.TRIAL_LINEAGE === 'off') {
    console.log('  lineage: off (TRIAL_LINEAGE=off)');
    return [];
  }
  try {
    const artifacts: LineageArtifact[] = [];
    let names: string[] = [];
    try {
      names = readdirSync(args.outDir).filter((f: string) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
    } catch {
      return [];
    }
    for (const f of names) {
      if (f.slice(0, 10) >= date) continue; // strictly earlier; also skips a rebuild of this date
      try {
        artifacts.push(JSON.parse(readFileSync(resolve(args.outDir, f), 'utf-8')));
      } catch {
        continue;
      }
    }

    // A prior card built from sources reporting DIFFERENT objectives has no
    // single objective of its own, so lineage cannot act on it — suppressing it
    // would take an unrelated finding down with it. Report it: the merged card
    // is a live defect AND the reason a real supersession was withheld.
    for (const m of findMergedPriors(db, date, digest, artifacts)) {
      console.log(
        `  lineage: ${m.date}/${m.slug} merges ${m.facets.join(' + ')} — cannot supersede a card with two objectives; split it to enable lineage`,
      );
    }

    // What each prior date ALREADY hides. Without this the empty-day guard only
    // sees the current run's decisions, so two runs can together empty a date
    // that neither would have emptied alone.
    const suppressedByDate = new Map<string, readonly string[]>();
    for (const a of artifacts) {
      const ov = loadOverrides(a.date, args.overridesDir);
      if (ov?.suppress?.length) suppressedByDate.set(a.date, ov.suppress);
    }

    // Default OFF. See planLineage's autoSuppress parameter for why.
    // AUTO-SUPPRESS REQUIRES A LOCKED-DOWN INGEST PATH.
    //
    // The flag alone is not enough, because of what feeds it. With
    // TELEGRAM_ALLOWED_CHAT_IDS unset, `pull:telegram` accepts a source from ANY
    // Telegram user, and the 1am cron runs pull → enrich → build with no human
    // between inboxing and lineage. A stranger could submit a source claiming a
    // published card's NCT with a registration cue, the same facet and endpoint,
    // and a later follow-up — and the evidence gate, reading only what the
    // source says about itself, would authorise removing the real card.
    //
    // The gate's inputs are attacker-controlled exactly when ingestion is open,
    // so the two settings are one decision. Requiring both is not defence in
    // depth; it is the missing half of the original condition.
    const ingestLockedDown = (parseAllowedChatIds(process.env.TELEGRAM_ALLOWED_CHAT_IDS)?.size ?? 0) > 0;
    const autoSuppressRequested = process.env.TRIAL_LINEAGE_AUTOSUPPRESS === 'on';
    if (autoSuppressRequested && !ingestLockedDown) {
      console.warn(
        '  ⚠ lineage: TRIAL_LINEAGE_AUTOSUPPRESS=on IGNORED — TELEGRAM_ALLOWED_CHAT_IDS is unset, ' +
          'so any Telegram user can feed the evidence gate. Set the allowlist to enable auto-suppress.',
      );
    }
    const autoSuppress = autoSuppressRequested && ingestLockedDown;
    const actions = planLineage(db, date, digest, artifacts, suppressedByDate, autoSuppress);
    if (!autoSuppress && actions.some((a) => a.gateAuthorized)) {
      console.log(
        '  lineage: auto-suppress is OFF — nothing will be unpublished; the curator DM carries the drop token',
      );
    }
    if (actions.length === 0) {
      console.log('  lineage: no prior coverage matched');
      return [];
    }

    // Group suppressions by the date they land on, so one date gets one
    // override write and one rebuild enqueue however many of its cards are
    // superseded.
    const byPriorDate = new Map<
      string,
      { slug: string; name: string; nct: string | null; source_ids: { type: string; id: number }[] }[]
    >();

    for (const a of actions) {
      const v = a.verdict;
      if (v.kind === 'unrelated') continue;
      const tag =
        v.kind === 'duplicate' ? `duplicate${v.certain ? ' (certain)' : ' (uncertain)'}` : v.kind;
      console.log(`  lineage: ${a.slug} — ${tag} of ${v.prior.date}/${v.prior.slug} · ${v.reason}`);

      if (v.kind === 'update') {
        const sup = supersedesFrom(v, a.suppress !== null, a.declined, a.gateAuthorized || a.identityOnly);
        for (const site of digest.sites) {
          for (const st of site.studies) {
            if (st.slug !== a.slug) continue;
            st.supersedes = sup;
            // prior_estimate renders a LINK to the earlier card. When lineage is
            // about to suppress that very card the link goes nowhere — and this
            // site sets catchall_document: index.html, so a dead study URL
            // returns 200 with the home page rather than a 404. A silent wrong
            // page is worse than no link, so the number-level note yields to the
            // card-level one, which names the date without linking to it.
            if (
              a.suppress &&
              st.prior_estimate &&
              st.prior_estimate.date === a.suppress.date &&
              st.prior_estimate.slug === a.suppress.slug
            ) {
              st.prior_estimate = null;
            }
          }
        }
      }
      if (a.declined) {
        console.log(`  lineage: kept ${v.prior.date}/${v.prior.slug} — ${a.declined}`);
      }
      if (a.suppress) {
        const list = byPriorDate.get(a.suppress.date) ?? [];
        list.push({
          slug: a.suppress.slug,
          name: a.suppress.name,
          nct: a.suppress.nct,
          source_ids: a.suppress.source_ids,
        });
        byPriorDate.set(a.suppress.date, list);
      }
    }

    if (args.dryRun) {
      for (const [d, list] of byPriorDate) {
        console.log(`  lineage: [dry-run] would suppress ${list.map((x) => `${d}/${x.slug}`).join(', ')}`);
      }
      return [];
    }

    // STAGED, NOT WRITTEN. The caller commits these only after the successor
    // artifact is durably on disk — see commitLineageSuppressions.
    return [...byPriorDate].map(([priorDate, entries]) => ({
      priorDate,
      entries,
      // Which of these the prior date STILL publishes, captured now while the
      // artifact is in hand. Drives the self-heal in the commit step.
      stillPublished: new Set(
        entries
          .filter((e) => {
            const art = artifacts.find((a) => a.date === priorDate);
            return (art?.digest?.sites ?? []).some((site) =>
              (site?.studies ?? []).some((st) => st?.slug === e.slug),
            );
          })
          .map((e) => e.slug),
      ),
    }));
  } catch (err) {
    console.warn(`  lineage pass skipped: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

/**
 * Commit the suppressions lineage staged, AFTER the successor artifact is on
 * disk.
 *
 * ORDER IS THE WHOLE POINT. Writing the override first meant a failed artifact
 * write left the predecessor suppressed and the successor unpublished — both
 * cards gone, which is the one outcome worse than either alone. Written this way
 * the worst case is a successor whose `supersedes` line claims a drop that has
 * not happened yet: mildly stale, nothing lost.
 *
 * Within the commit, queueRebuild runs BEFORE saveOverrides for the same reason.
 * A queued rebuild with no override is a wasted build; an override with no
 * queued rebuild is a card that stays live until something else happens to
 * rebuild that date.
 *
 * Never throws. A lineage bookkeeping failure must not fail a publish that has
 * already succeeded.
 */
export function commitLineageSuppressions(
  db: ReturnType<typeof openDb>,
  date: string,
  pending: PendingSuppression[],
  args: Args,
): void {
  for (const { priorDate, entries, stillPublished } of pending) {
    try {
      const ov = loadOverrides(priorDate, args.overridesDir) ?? {};
      const suppress = new Set(ov.suppress ?? []);
      const identity = { ...(ov.identity ?? {}) };
      const added: string[] = [];
      const alreadyPending: string[] = [];

      for (const x of entries) {
        if (suppress.has(x.slug)) {
          // SELF-HEAL. An earlier run wrote the override and then failed to
          // queue the rebuild, so the card is still live with nothing scheduled
          // to remove it — and skipping here on "already suppressed" is what
          // made that permanent. If the prior date still publishes the slug, the
          // suppression has not taken effect and the rebuild is still owed.
          if (stillPublished.has(x.slug)) alreadyPending.push(x.slug);
          continue;
        }
        suppress.add(x.slug);
        // Record what the card WAS, so the suppression survives the rename that
        // suppressing it causes. Provenance is the load-bearing field: once one
        // trial has two cards they share an acronym key, so name alone matches
        // both and the override is correctly refused as ambiguous.
        identity[x.slug] = { nct: x.nct, name: x.name, source_ids: x.source_ids };
        added.push(x.slug);
      }

      if (added.length === 0 && alreadyPending.length === 0) continue;

      // RE-CHECK THE EMPTY-DATE GUARD HERE, against state read moments ago.
      //
      // planLineage ran this check, but on a snapshot taken before Phase 2, the
      // artifact write and every other suppression this build planned. Between
      // then and now the prior date's override file can have grown: a curator
      // `drop` reply landing mid-build, a concurrent build committing its own
      // supersession, or simply this build's own earlier loop iterations. Each
      // of those independently saw a survivor; together they can take the last
      // one. The plan-time check cannot see any of them — `ov` here can.
      //
      // Refuse the whole batch for this date rather than part of it. This is the
      // last guard before an unpublish, and an empty day wants the ARTIFACT
      // removed, which is a different act and a human's to make.
      const priorArtifact = readPublishedArtifact(args, priorDate);
      // An artifact carrying no studies at all tells us nothing to protect —
      // there is no last card to take. Only count it as an empty-date risk when
      // the date actually publishes something today.
      const publishedNow = priorArtifact
        ? remainingAfterSuppress(priorArtifact as LineageArtifact, [], [])
        : 0;
      if (publishedNow > 0 && added.length > 0) {
        const remaining = remainingAfterSuppress(
          priorArtifact as LineageArtifact,
          added,
          ov.suppress ?? [],
        );
        if (remaining < 1) {
          console.warn(
            `  lineage: REFUSED to suppress ${added.map((x) => `${priorDate}/${x}`).join(', ')} — ` +
              `would leave ${priorDate} with a headline and no studies. ` +
              `Unpublish the date instead (git rm data/digests/${priorDate}.json) if that is what you want.`,
          );
          continue;
        }
      }

      queueRebuild(
        db,
        priorDate,
        `superseded by ${date}: ${[...added, ...alreadyPending].join(', ')}`,
      );
      if (added.length > 0) {
        saveOverrides(priorDate, { ...ov, suppress: [...suppress], identity }, args.overridesDir);
        console.log(
          `  lineage: suppressed ${added.map((x) => `${priorDate}/${x}`).join(', ')} + queued rebuild`,
        );
      }
      if (alreadyPending.length > 0) {
        console.log(
          `  lineage: re-queued ${priorDate} — ${alreadyPending.join(', ')} already suppressed but still published`,
        );
      }
    } catch (err) {
      console.warn(
        `  lineage: commit for ${priorDate} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

// v0.37 (E5): attach `prior_estimate` to every study whose trial the digest has
// covered before with a DIFFERENT magnitude on the same endpoint. Returns the
// hits so the build log (and the curator DM) can name them — the detector half
// of E5 is exactly this list.
//
// Reads the committed artifacts off disk rather than listDigests(), because the
// builder's output dir is configurable and tests inject a fixture dir. A
// missing or malformed artifact is skipped, never fatal: a longitudinal note is
// a nice-to-have and must not be able to fail a publish.
export function stampPriorEstimates(
  date: string,
  digest: { sites: { disease_site?: string | null; studies: DigestStudy[] }[] },
  outDir: string,
): { slug: string; from: string; to: string; priorDate: string }[] {
  const artifacts: Parameters<typeof studiesFromArtifacts>[0] = [];
  let names: string[] = [];
  try {
    names = readdirSync(outDir).filter((f: string) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
  } catch {
    return [];
  }
  for (const f of names) {
    const d = f.slice(0, 10);
    if (d >= date) continue; // strictly earlier; also skips the date being rebuilt
    try {
      artifacts.push(JSON.parse(readFileSync(resolve(outDir, f), 'utf-8')));
    } catch {
      continue;
    }
  }
  // Whole-pass guard. A longitudinal note is strictly additive; it must never be
  // the reason a day fails to publish. Same rule the OG-card mark follows.
  try {
    const index = buildPriorIndex(studiesFromArtifacts(artifacts));
    if (index.length === 0) return [];

    const hits: { slug: string; from: string; to: string; priorDate: string }[] = [];
    for (const site of digest.sites) {
      for (const study of site.studies) {
        if (!study.slug) continue;
        const prior = findPriorEstimate(
          {
            date,
            slug: study.slug,
            name: study.name,
            nct: study.nct ?? null,
            // Required for acronym-only matching; without it a bare acronym can
            // never match, which would silently disable half the detector.
            disease_site: site.disease_site ?? null,
            primary_endpoint: study.primary_endpoint,
          },
          index,
        );
        if (!prior) continue;
        study.prior_estimate = prior;
        hits.push({
          slug: study.slug,
          from: prior.stat_value,
          to: study.primary_endpoint?.stat_value ?? '?',
          priorDate: prior.date,
        });
      }
    }
    return hits;
  } catch (err) {
    console.warn(`  prior-estimate pass skipped: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

function pickDatesToBuild(db: ReturnType<typeof openDb>, args: Args): string[] {
  if (args.backfill) {
    const dates = listAllSourceDates(db);
    if (args.conferenceSlug) {
      // A meeting's dates: any source tagged with it, not only days it labels.
      const withConf = new Set(datesWithConference(db, args.conferenceSlug));
      return dates.filter((d) => withConf.has(d));
    }
    return dates;
  }
  if (args.conferenceSlug && !args.date) {
    // Build every date for this conference.
    // Every date with a source from the meeting, papers and slides included
    // (a paper-only meeting day has no bookmark).
    return datesWithConference(db, args.conferenceSlug);
  }
  return [args.date ?? todayIso()];
}

async function main() {
  const args = parseArgs(process.argv);
  const db = openDb();
  const dates = pickDatesToBuild(db, args);
  if (dates.length === 0) {
    console.error('No dates to build. Did you add any bookmarks?');
    process.exit(1);
  }
  console.log(`Building ${dates.length} date(s): ${dates.join(', ')}`);
  // v0.13: allocate ONE related-trials run cache for the entire backfill so
  // overlapping drug+condition queries dedup across dates. For single-date
  // builds this is functionally identical to per-call allocation.
  // Codex round-2 #20.
  const relatedTrialsRunCache = createRelatedTrialsRunCache();
  for (const date of dates) {
    await buildOneDate(args, db, date, { relatedTrialsRunCache });
  }

  // v0.10: cross-namespace slug uniqueness assertion. Reads the freshly
  // written data/digests/*.json corpus + the verdict enum, fails the build
  // on collision or malformed slug. Slug-only /tags/<slug>/ URLs require
  // every value to be globally unique across modality + intent + methodology
  // + verdict + meeting; this assertion is what catches a future tag value
  // (or a freshly imported conference) that would silently route the wrong
  // studies to a tag landing page.
  const corpus = listDigestsStrict();
  const verdictSlugs = Object.keys(VERDICT_META);
  assertSlugUniqueness(corpus, verdictSlugs);
}

// Only run as a CLI when invoked directly. Guard added in v0.10 so the
// smoke test can import `buildOneDate` without triggering the full builder
// loop (which would otherwise call openDb('./oncbrain.db') against the
// curator's local DB at module load time).
//
// Symlink hazard: the curator's working dir is in Dropbox, which exposes
// BOTH `/Users/<u>/Library/CloudStorage/Dropbox/...` (real path) and
// `/Users/<u>/Dropbox/...` (symlink). Node ESM resolves `import.meta.url`
// to the realpath while `process.argv[1]` is preserved literally — so a
// naive `===` compare would skip `main()` when the cron starts under the
// symlinked path and the build silently no-ops. Realpath both sides so
// the cron + manual invocations both fire `main()` regardless of which
// alias was used to launch tsx.
function isInvokedAsScript(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isInvokedAsScript()) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
