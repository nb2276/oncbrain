// PDF metadata extraction via the LLM (v0.8 PR2).
//
// A PDF has no Highwire <meta> tags like a journal HTML page, so we extract
// bibliographic metadata from its text. Unlike the URL path (which resolves a
// DOI/PMID through Crossref/PubMed), a PDF carries the FULL text — the richest
// possible source — so we ask the LLM to read it directly. This also yields a
// provisional disease_site for vault filing and a title even when the paper
// has no DOI/PMID at all (the user chose "store every PDF").
//
// Robustness: the full text is stored separately as fulltext_excerpt_md and
// fed to the build-time study agent regardless, so if the LLM response can't
// be parsed we degrade to a text-derived title rather than dropping the paper.
// A DOI/PMID regex backstops the LLM so dedup against URL-ingested papers
// still works when the model misses an identifier.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createLlmClient, type LlmClient } from './llm-client.ts';
import { diseaseSiteSlugList, isValidDiseaseSiteSlug } from './disease-sites.ts';
import { normalizeDoi } from './doi.ts';
import { summarizePmids } from './pubmed-client.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = resolve(__dirname, '../../prompts/pdf-meta-v1.txt');

// Title/authors/abstract/DOI all sit on the first page; cap the prompt so a
// 200-page PDF doesn't blow the token budget. Identifiers in footers are
// covered by the regex backstop over the full text.
const MAX_PROMPT_CHARS = 16_000;

export type PdfPaperMeta = {
  title: string;
  authors: string[];
  journal: string | null;
  pub_date: string | null;
  doi: string | null;
  pmid: string | null;
  abstract: string | null;
  disease_site: string;
};

export type ExtractMetaOptions = {
  client?: LlmClient;
  model?: string;
  /** PubMed esummary, injectable for tests (verifyPdfPmid). */
  summarize?: (pmids: string[]) => Promise<Array<{ pmid: string; title: string; doi?: string | null }>>;
};

const DOI_IN_TEXT_RE = /\b10\.\d{4,9}\/[^\s"<>)\]}]+/gi;
const PMID_IN_TEXT_RE = /\bPMID\s*[:.]?\s*(\d{4,9})\b/i;

// Extract metadata from a PDF's full text. Never throws on a malformed LLM
// response — falls back to a text-derived title. Re-throws only if the LLM
// CALL itself fails (network/backend), which the caller treats as retryable.
export async function extractPaperMetaFromText(
  text: string,
  opts: ExtractMetaOptions = {},
): Promise<PdfPaperMeta> {
  const client = opts.client ?? createLlmClient();
  const template = readFileSync(PROMPT_PATH, 'utf-8');
  const prompt = template
    .replace('{{SITE_SLUGS}}', diseaseSiteSlugList())
    .replace('{{PDF_TEXT}}', text.slice(0, MAX_PROMPT_CHARS));

  const raw = await client.complete([{ role: 'user', content: prompt }], {
    model: opts.model,
    maxTokens: 1500,
    temperature: 0,
  });

  const meta = parsePdfMeta(raw, text);
  // The paper's own identity is on its first page. A title the first page does
  // not print came from somewhere else in the text, usually the reference list:
  // paper 285 (the HyTEC prostate toxicity review) was filed, linked and cited
  // as Fuller 2018, a trial in its references, and Crossref then "confirmed"
  // that wrong DOI (holdout round 6). Drop the borrowed identifiers and take
  // the title from the first page.
  const front = frontMatter(text);
  if (!pdfIdentityOnFrontPage(meta, front)) {
    const own = frontPageTitle(front);
    console.warn(`  [pdf-meta] "${meta.title}" is not printed on the PDF's first page; dropped its DOI/PMID${own ? `, title read as "${own}"` : ''}`);
    meta.doi = null;
    meta.pmid = null;
    meta.authors = [];
    meta.journal = null;
    meta.pub_date = null;
    if (own) meta.title = own;
  }
  // Regex backstop: fill identifiers the model missed so dedup still works,
  // from the first page only (a reference's DOI is not this paper's).
  if (!meta.doi) {
    const m = front.match(DOI_IN_TEXT_RE);
    if (m && m[0]) meta.doi = normalizeDoi(m[0]);
  }
  if (!meta.pmid) {
    const m = text.match(PMID_IN_TEXT_RE);
    if (m && m[1]) meta.pmid = m[1];
  }
  if (meta.pmid) {
    const kept = await verifyPdfPmid(meta, text, opts.summarize ?? summarizePmids);
    if (!kept) meta.pmid = null;
  }
  return meta;
}

/**
 * Keep a PDF's PMID only when PubMed says it is THIS paper.
 *
 * A PDF's reference list is full of PMIDs, and both the model and the regex
 * backstop took one from it: 4 of the 6 PDF-ingested papers that carried a
 * PMID pointed at a cited paper (ReTEC at Grimm 2011, the vestibular
 * schwannoma series at a 2021 NEJM review, 2026-12-09), so the published
 * Sources fold linked the wrong article. The check: PubMed's DOI for the PMID
 * equals the paper's DOI; with no DOI on the paper, the titles share most of
 * their words. If PubMed cannot be reached, keep the PMID only when it is
 * printed in the paper's front matter (first 3000 characters), never from the
 * references.
 */
/** The first page: the first 3000 characters, cut at a references heading. */
export function frontMatter(text: string): string {
  const head = text.slice(0, 3000);
  const refAt = head.search(/(?:^|\n)\s*(?:references|bibliography)\b/i);
  return refAt >= 0 ? head.slice(0, refAt) : head;
}

const contentWords = (x: string) => x.toLowerCase().match(/[a-z]{4,}/g) ?? [];

/**
 * Is this metadata the PDF's own? Its DOI printed on the first page, or most
 * (80%) of its title's words there. A short title (under four content words)
 * cannot fail this check on its own.
 */
export function pdfIdentityOnFrontPage(meta: Pick<PdfPaperMeta, 'title' | 'doi'>, front: string): boolean {
  const f = front.toLowerCase();
  if (meta.doi && f.includes(meta.doi.toLowerCase())) return true;
  const w = contentWords(meta.title ?? '');
  if (w.length < 4) return true;
  const fw = new Set(contentWords(front));
  if (w.filter((x) => fw.has(x)).length / w.length >= 0.8) return true;
  // A first page may print a shortened title ("Consensus Statement on
  // Radiation Necrosis" for the EANO statement): accept when that printed title
  // is itself part of the recorded one.
  const own = contentWords(frontPageTitle(front) ?? '');
  const ws = new Set(w);
  return own.length >= 3 && own.filter((x) => ws.has(x)).length / own.length >= 0.8;
}

const BOILERPLATE = /public access|author manuscript|available in pmc|manuscript|^\s*page\b|doi|https?:|university|department|hospital|institute|corresponding|@|copyright|©|received|accepted|published|journal|vol\.|issn/i;

/** The first-page title: the first title-like line, plus a continuation line. */
export function frontPageTitle(front: string): string | null {
  const lines = front.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 40);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const words = l.split(/\s+/).length;
    if (BOILERPLATE.test(l) || words < 3 || words > 25 || /\.$/.test(l) || /,.*,/.test(l) || !/^[A-Z]/.test(l)) continue;
    const next = lines[i + 1] ?? '';
    const joined = /^(?:and|or|of|for|in|with|after|versus|vs|to|on|by)\b|^[a-z:]/.test(next) && !BOILERPLATE.test(next) ? `${l} ${next}` : l;
    return joined.replace(/\s+/g, ' ').trim();
  }
  return null;
}

export async function verifyPdfPmid(
  meta: { pmid: string | null; doi: string | null; title: string },
  text: string,
  summarize: (pmids: string[]) => Promise<Array<{ pmid: string; title: string; doi?: string | null }>>,
): Promise<boolean> {
  if (!meta.pmid) return false;
  // The first page, cut at a references heading: a short letter can print its
  // references inside the first 3000 characters (gate review round 5).
  const head = text.slice(0, 3000);
  const refAt = head.search(/(?:^|\n)\s*(?:references|bibliography)\b/i);
  const front = refAt >= 0 ? head.slice(0, refAt) : head;
  const flat = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const frontFlat = flat(front);
  const pmidOnPage1 = new RegExp(`(?<!\\d)${meta.pmid}(?!\\d)`).test(front);
  let rec: { pmid: string; title: string; doi?: string | null } | undefined;
  try {
    rec = (await summarize([meta.pmid])).find((r) => r.pmid === meta.pmid);
  } catch {
    return pmidOnPage1;
  }
  // An empty answer for a PMID the model gave is not evidence for it: a short
  // abstract can print a reference's PMID on its first page (gate review r5).
  if (!rec) return false;
  const words = (x: string) => x.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const recWords = words(rec.title);
  // A title is identifying only with four or more content words: "Vestibular
  // Schwannomas" (the NEJM review, PMID 33826821) is also every VS paper's topic.
  const longTitle = recWords.length >= 4;
  const titleMatches = (() => {
    const a = words(meta.title);
    if (a.length === 0 || recWords.length === 0) return false;
    const [short, long] = a.length <= recWords.length ? [a, new Set(recWords)] : [recWords, new Set(a)];
    if (short.length >= 4) return short.filter((w) => long.has(w)).length / short.length >= 0.8;
    return short.filter((w) => long.has(w)).length / Math.max(a.length, recWords.length) >= 0.6 && longTitle;
  })();
  // The paper's OWN first page must carry the evidence: its DOI, its PMID, or
  // PubMed's (identifying) title as one phrase.
  const doiOnPage1 = meta.doi ? front.toLowerCase().includes(meta.doi.toLowerCase()) : false;
  const titleOnPage1 = longTitle && frontFlat.includes(flat(rec.title));
  if (!(doiOnPage1 || pmidOnPage1 || titleOnPage1)) return false;
  if (meta.doi && rec.doi) return normalizeDoi(rec.doi) === normalizeDoi(meta.doi);
  return titleMatches;
}

// Parse the LLM JSON. Tolerant: on any structural failure, return a minimal
// meta keyed off a text-derived title so the paper is still captured.
export function parsePdfMeta(raw: string, fallbackText = ''): PdfPaperMeta {
  const fallbackTitle = firstMeaningfulLine(fallbackText) || '(untitled PDF)';
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFences(raw));
  } catch {
    return minimalMeta(fallbackTitle);
  }
  if (!parsed || typeof parsed !== 'object') return minimalMeta(fallbackTitle);
  const o = parsed as Record<string, unknown>;

  const title = str(o.title) ?? fallbackTitle;
  const authors = Array.isArray(o.authors)
    ? o.authors.filter((a): a is string => typeof a === 'string' && a.trim().length > 0).map((a) => a.trim())
    : [];
  const siteRaw = str(o.disease_site) ?? '';
  const disease_site = isValidDiseaseSiteSlug(siteRaw) ? siteRaw : 'other';
  const pmidRaw = str(o.pmid);
  const pmid = pmidRaw && /^\d{4,9}$/.test(pmidRaw) ? pmidRaw : null;

  return {
    title,
    authors,
    journal: str(o.journal),
    pub_date: normalizePubDate(str(o.pub_date)),
    doi: normalizeDoi(str(o.doi)),
    pmid,
    abstract: str(o.abstract),
    disease_site,
  };
}

function minimalMeta(title: string): PdfPaperMeta {
  return {
    title,
    authors: [],
    journal: null,
    pub_date: null,
    doi: null,
    pmid: null,
    abstract: null,
    disease_site: 'other',
  };
}

function str(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

// Accept "YYYY" or "YYYY-MM-DD" (or longer ISO); reject anything else so a
// free-text date doesn't pollute the column.
function normalizePubDate(v: string | null): string | null {
  if (!v) return null;
  const m = v.match(/\b(\d{4}(?:-\d{2}(?:-\d{2})?)?)\b/);
  return m ? m[1]! : null;
}

function firstMeaningfulLine(text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (t.length >= 8) return t.slice(0, 300);
  }
  return '';
}

function stripFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}
