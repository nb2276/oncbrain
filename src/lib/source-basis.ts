// v0.66: what kind of source a study rests on, and how complete it is.
//
// Fable's method review (2026-12-09): Phase 2 was never told what it held, so
// "not reported" and "No patient exclusions stated in the paper" were claims
// about an abstract, a news article or a post. 109 of 274 papers have no PDF
// and 68 of 316 studies are post-only. The basis is decided here, from the
// database row, never by the model; it is passed into the Phase 2 input, shown
// as a fixed line on the card, scopes the card's "not stated" wording, and
// caps the verdict.

export type SourceBasis =
  | 'full_text' // a PDF text layer, OCR'd PDF, or a PMC Methods/Results excerpt
  | 'abstract' // PubMed / Crossref abstract, no full text
  | 'meeting_abstract' // a meeting-portal abstract (not peer reviewed)
  | 'news' // a trade-press article
  | 'post_slides' // an X post with slide images (OCR)
  | 'post' // an X post, text only
  | 'title_only'; // a record with no abstract or text

// Strongest first.
// Slides are the presenter's own data; a news article is a journalist's account
// of them, so post_slides outranks news (Codex method review 15).
export const BASIS_RANK: SourceBasis[] = ['full_text', 'abstract', 'meeting_abstract', 'post_slides', 'news', 'post', 'title_only'];

const FULL_TEXT_MIN = 3000;

export function paperBasis(p: {
  fetched_via?: string | null;
  fulltext_excerpt_md?: string | null;
  abstract?: string | null;
}): SourceBasis {
  const via = p.fetched_via ?? '';
  const ft = (p.fulltext_excerpt_md ?? '').trim().length;
  if (via === 'conference_abstract') return 'meeting_abstract';
  if (via === 'trade_html') return 'news';
  if (ft >= FULL_TEXT_MIN) return 'full_text';
  if ((p.abstract ?? '').trim().length > 0 || ft > 0) return 'abstract';
  return 'title_only';
}

export function postBasis(imageCount: number): SourceBasis {
  return imageCount > 0 ? 'post_slides' : 'post';
}

/** The study's basis: its strongest source. */
export function studyBasis(bases: SourceBasis[]): SourceBasis {
  let best = BASIS_RANK.length - 1;
  for (const b of bases) best = Math.min(best, BASIS_RANK.indexOf(b));
  return BASIS_RANK[best] ?? 'title_only';
}

/** The fixed "Source" line on the card. */
export function basisLabel(b: SourceBasis | null | undefined, slideCount = 0): string | null {
  switch (b) {
    case 'full_text':
      // The text is a selected excerpt of the paper, not the whole document.
      return 'Full paper (excerpt)';
    case 'abstract':
      return 'Abstract only';
    case 'meeting_abstract':
      return 'Meeting abstract, not peer reviewed';
    case 'news':
      return 'News article';
    case 'post_slides':
      return slideCount > 0 ? `X post with ${slideCount} slide image${slideCount === 1 ? '' : 's'}` : 'X post with slides';
    case 'post':
      return 'X post';
    case 'title_only':
      return 'Title only';
    default:
      return null;
  }
}

/** Where a "not stated" claim is scoped: "in the paper", "in the abstract"... */
export function basisScope(b: SourceBasis | null | undefined): string {
  switch (b) {
    case 'full_text':
      return 'in the paper';
    case 'abstract':
    case 'meeting_abstract':
      return 'in the abstract';
    case 'news':
      return 'in the article';
    case 'post_slides':
    case 'post':
      return 'in the post';
    default:
      return 'in the source';
  }
}

/** May the model claim something is absent from the study? Only from full text. */
export function absenceClaimsAllowed(b: SourceBasis | null | undefined): boolean {
  return b === 'full_text';
}

/** Is the study seen only through posts or a news article? */
export function isSecondHand(b: SourceBasis | null | undefined): boolean {
  return b === 'news' || b === 'post' || b === 'post_slides' || b === 'title_only';
}
