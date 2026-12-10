// v0.66 (Fable r2 A5/D10): a filed PDF must be the paper its record names.
//
// pdf-meta once took a paper's title and DOI from a reference (paper 19: the
// record is the MROQC ADT paper, the PDF and its 50k-character full text are
// the CAN-2409 trial). A re-run would have fed Phase 2 one trial's abstract
// and another trial's full text under "Full paper". The check reads the PDF's
// first two pages (pdftotext) and asks pdfIdentityOnFrontPage whether the
// record's DOI or most of its title is printed there. Abstains (null) when the
// file or poppler is missing or the PDF has no text layer.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { frontMatter, frontPageTitle, pdfIdentityOnFrontPage } from './pdf-meta.ts';

export type FrontReader = (absPath: string) => string | null;

const defaultReadFront: FrontReader = (absPath) => {
  try {
    return execFileSync('pdftotext', ['-l', '2', absPath, '-'], { encoding: 'utf8', timeout: 20_000, maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};

/** Why the filed PDF is not this paper, or null (it is, or it cannot be told). */
/** The filed PDF's path when it is on this machine under one of the roots. */
export function findFiledPdf(pdfPath: string | null | undefined, roots: string[]): string | null {
  if (!pdfPath) return null;
  return roots.map((r) => resolve(r, pdfPath)).find((a) => existsSync(a)) ?? null;
}

export function filedPdfMismatch(
  p: { title?: string | null; doi?: string | null; pdf_path?: string | null },
  roots: string | string[],
  readFront: FrontReader = defaultReadFront,
): string | null {
  if (!p.pdf_path || process.env.PDF_IDENTITY_CHECK === 'off') return null;
  // A rerun worktree shares the DB by symlink, but the gitignored vault stays
  // in the original checkout: look in every root (Codex v0.66 r4).
  const abs = (Array.isArray(roots) ? roots : [roots]).map((r) => resolve(r, p.pdf_path!)).find((a) => existsSync(a));
  // Missing here: abstain (the text was extracted from it at enrich time), and
  // let the caller warn; the corpus runner refuses to start without the vault.
  if (!abs) return null;
  const front = readFront(abs);
  if (!front || front.trim().length < 200) return null;
  const fm = frontMatter(front);
  if (pdfIdentityOnFrontPage({ title: p.title ?? null, doi: p.doi ?? null } as never, fm)) return null;
  return `the filed PDF's first page is "${(frontPageTitle(fm) ?? '').slice(0, 80)}", not "${(p.title ?? '').slice(0, 80)}"`;
}
