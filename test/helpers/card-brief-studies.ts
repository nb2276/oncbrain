// The loop fixtures as rendered studies: grounded by the real gate, stripped
// of quotes like a published artifact, with the source papers / posts the card
// links to. Used by the render checks and the local preview page.
import { LOOP, groundFixture, type LoopFixture } from './card-brief-fixtures.ts';
import { stripCardBriefQuotes } from '../../src/lib/card-brief.ts';
import { stripDesignBriefQuotes } from '../../src/lib/design-brief.ts';
import type { DigestStudy, DigestArtifactPaper, DigestArtifact } from '../../src/lib/digest-data.ts';

type Bookmark = DigestArtifact['bookmarks'][number];

export function fixtureStudy(f: LoopFixture): { study: DigestStudy; papers: DigestArtifactPaper[]; bookmarks: Bookmark[] } {
  const { design, card } = groundFixture(f);
  const papers: DigestArtifactPaper[] = f.sources
    .filter((s) => s.type !== 'tweet')
    .map((s, i) => ({
      id: i + 1,
      pmid: s.pmid ?? null,
      doi: s.doi ?? null,
      pmc_id: null,
      title: s.title ?? '',
      authors: s.authors ?? [],
      journal: s.journal ?? null,
      pub_date: s.pub_date ?? null,
      abstract: null,
      note: null,
    }));
  const bookmarks = f.sources
    .filter((s) => s.type === 'tweet')
    .map((s, i) => ({ id: i + 1, url: s.url ?? '', text: s.text ?? '', author_handle: s.author_handle ?? null, author_name: null, html: null, note: null }) as unknown as Bookmark);
  const study = {
    name: f.name,
    tldr: '',
    details: [],
    tweet_ids: [],
    slug: f.id,
    methodology: f.methodology ?? null,
    verdict: f.verdict ? { soc_implication: f.verdict, rationale: '', audience: null } : undefined,
    design_brief: stripDesignBriefQuotes(design.brief) ?? null,
    card_brief: stripCardBriefQuotes(card.brief) ?? null,
    // The HyTEC normal-tissue source record is the Fuller 2018 paper (curator flag).
    record_mismatch: f.id === 'hytecnt' ? true : null,
    nct: f.id === 'pace' ? 'NCT05613023' : null,
  } as unknown as DigestStudy;
  return { study, papers, bookmarks };
}

export const LOOP_STUDIES = Object.fromEntries(Object.values(LOOP).map((f) => [f.id, fixtureStudy(f)]));
