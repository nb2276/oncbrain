// Search (2026-12-22): the <title> of a standalone /study/<date>-<slug>/ page.
// A trial that reports again gets a second card on a later date with the same
// name (ROADS, SARON, PACE-NODES...). Both pages then had the same <title>, and
// Search Console showed Google picking one of the pair. When a name appears on
// more than one page, every page with that name carries its date (or its page
// param, when two pages share the name on the same date).

export interface TitledStudyPage {
  param: string;
  date: string;
  study: { name: string };
}

const SUFFIX = ' — oncbrain';

function nameKey(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Map of page param -> <title> for every study page. */
export function studyPageTitles(entries: readonly TitledStudyPage[]): Map<string, string> {
  const count = new Map<string, number>();
  const bump = (k: string) => count.set(k, (count.get(k) ?? 0) + 1);
  for (const e of entries) {
    bump(nameKey(e.study.name));
    bump(`${nameKey(e.study.name)}\u0000${e.date}`);
  }
  const titles = new Map<string, string>();
  for (const e of entries) {
    const name = e.study.name;
    let title = `${name}${SUFFIX}`;
    if ((count.get(nameKey(name)) ?? 0) > 1) {
      const sameDate = (count.get(`${nameKey(name)}\u0000${e.date}`) ?? 0) > 1;
      title = `${name} (${sameDate ? e.param : e.date})${SUFFIX}`;
    }
    titles.set(e.param, title);
  }
  // A name can already end in "(date)" and meet another page's suffixed title.
  // Any title still shared falls back to the page param, which is unique.
  const byTitle = new Map<string, string[]>();
  for (const [param, title] of titles) byTitle.set(title, [...(byTitle.get(title) ?? []), param]);
  for (const [, params] of byTitle) {
    if (params.length < 2) continue;
    for (const param of params) {
      const e = entries.find((x) => x.param === param)!;
      titles.set(param, `${e.study.name} (${param})${SUFFIX}`);
    }
  }
  return titles;
}
