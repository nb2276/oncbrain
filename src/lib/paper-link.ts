// v0.65: the card's paper link row, built from the sources, never invented.
//
// | Case                         | Button                                  | Note line                      |
// |------------------------------|-----------------------------------------|--------------------------------|
// | DOI on a source paper        | Paper ↗ (doi.org) · journal year · NCT  | none                           |
// | PMID only                    | Paper ↗ (PubMed)                        | none                           |
// | Paper, no ID                 | PubMed title search ↗                   | No DOI or PMID on file · <jrnl>|
// | Posts only                   | Post on X ↗ + PubMed search ↗           | No paper link in the post      |
// | Record is another paper      | PubMed keyword search ↗                 | ⚠ Linked record is another     |
// |                              |                                         |   paper: <author year> ↗       |
//
// The wrong record is never the button. A search link says it is a search, not
// a paper ID, and its words come from the card's own data.

export type LinkPaper = {
  doi?: string | null;
  pmid?: string | null;
  title?: string | null;
  journal?: string | null;
  pub_date?: string | null;
  authors?: string[] | null;
};

export type PaperLink = {
  kind: 'doi' | 'pmid' | 'title-search' | 'keyword-search' | 'post';
  href: string;
  label: string;
  /** Tooltip for a search button. */
  hint: string | null;
  journalYear: string | null;
  nct: string | null;
  postHref: string | null;
  note: string | null;
  warn: { label: string; href: string } | null;
  /** A secondary keyword search, shown after the primary button. */
  searchHref?: string | null;
};

const isHttp = (u: string | null | undefined): u is string => typeof u === 'string' && /^https?:\/\//i.test(u);

function year(d: string | null | undefined): string | null {
  const m = typeof d === 'string' ? /\b(19|20)\d{2}\b/.exec(d) : null;
  return m ? m[0] : null;
}

/** "Fuller 2018": first author's surname and the year, for the warn line. */
export function authorYear(p: LinkPaper): string {
  const first = (p.authors ?? [])[0] ?? '';
  const surname = first.includes(',') ? first.split(',')[0]!.trim() : first.trim().split(/\s+/).slice(-1)[0] ?? '';
  return [surname, year(p.pub_date)].filter(Boolean).join(' ') || 'the linked record';
}

/** A PubMed search URL. `field` "ti" searches titles. */
export function pubmedSearch(term: string, field?: 'ti'): string {
  const q = field ? `${term}[${field}]` : term;
  return `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(q).replace(/%20/g, '+')}`;
}

/** Search words from the study name: no punctuation, at most eight words. */
export function keywordTerm(name: string): string {
  return name
    .replace(/[()[\]"“”:;,]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .join(' ');
}

export function buildPaperLink(input: {
  papers: LinkPaper[];
  postUrls: string[];
  studyName: string;
  studyDoi?: string | null;
  nct?: string | null;
  /** The source record is a different paper (curator flag). */
  mismatch?: boolean;
}): PaperLink | null {
  const papers = input.papers ?? [];
  const nct = input.nct && /^NCT\d{8}$/.test(input.nct) ? input.nct : null;
  const postHref = input.postUrls.find(isHttp) ?? null;
  const withDoi = papers.find((p) => typeof p.doi === 'string' && p.doi.trim());
  const withPmid = papers.find((p) => typeof p.pmid === 'string' && /^\d+$/.test(p.pmid.trim()));
  const ided = withDoi ?? withPmid ?? null;
  const jy = (p: LinkPaper | null | undefined) => {
    if (!p) return null;
    const s = [p.journal?.trim(), year(p.pub_date)].filter(Boolean).join(' ');
    return s || null;
  };
  const keyword = (note: string | null, warn: PaperLink['warn'], journal: string | null): PaperLink => ({
    kind: 'keyword-search',
    href: pubmedSearch(keywordTerm(input.studyName)),
    label: 'PubMed keyword search ↗',
    hint: 'A keyword search, not a paper ID',
    journalYear: journal,
    nct,
    postHref,
    note,
    warn,
  });

  if (input.mismatch && ided) {
    const href = withDoi ? `https://doi.org/${withDoi.doi!.trim()}` : `https://pubmed.ncbi.nlm.nih.gov/${withPmid!.pmid!.trim()}/`;
    return keyword(null, { label: authorYear(ided), href }, null);
  }
  if (withDoi) {
    return {
      kind: 'doi',
      href: `https://doi.org/${withDoi.doi!.trim()}`,
      label: 'Paper ↗',
      hint: null,
      journalYear: jy(withDoi),
      nct,
      postHref: null,
      note: null,
      warn: null,
    };
  }
  if (withPmid) {
    return {
      kind: 'pmid',
      href: `https://pubmed.ncbi.nlm.nih.gov/${withPmid.pmid!.trim()}/`,
      label: 'Paper ↗',
      hint: null,
      journalYear: jy(withPmid),
      nct,
      postHref: null,
      note: null,
      warn: null,
    };
  }
  if (input.studyDoi && /^10\.\d{4,9}\//.test(input.studyDoi.trim()) && !input.mismatch) {
    return {
      kind: 'doi',
      href: `https://doi.org/${input.studyDoi.trim()}`,
      label: 'Paper ↗',
      hint: null,
      journalYear: null,
      nct,
      postHref,
      note: null,
      warn: null,
    };
  }
  const titled = papers.find((p) => typeof p.title === 'string' && p.title.trim());
  if (titled) {
    return {
      kind: 'title-search',
      href: pubmedSearch(titled.title!.trim(), 'ti'),
      label: 'PubMed title search ↗',
      hint: 'A title search, not a paper ID',
      journalYear: null,
      nct,
      postHref,
      note: ['No DOI or PMID on file', titled.journal?.trim()].filter(Boolean).join(' · '),
      warn: null,
    };
  }
  // A card built from posts only: the post IS the source, so it is the main
  // button; the PubMed keyword search is the secondary link (six-card
  // evaluation: readers went to a search that rarely finds a meeting abstract).
  if (postHref) {
    return {
      kind: 'post',
      href: postHref,
      label: 'Post on X ↗',
      hint: null,
      journalYear: null,
      nct,
      postHref: null,
      note: 'No paper link in the post',
      warn: null,
      searchHref: pubmedSearch(keywordTerm(input.studyName)),
    };
  }
  return null;
}
