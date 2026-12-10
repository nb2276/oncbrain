// The 10 loop studies from the v0.65 card design loop, as test fixtures.
//
// The source text is SYNTHETIC: short sentences invented for tests (own
// wording, not the papers'), carrying the same numbers and design facts the
// cards use, plus each paper's identity fields. Full-text excerpts are an IP
// boundary in this public repo, so no copied sentence lands here.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeGroundCtx } from '../../src/lib/grounded-text.ts';
import { sourceNumberCheck, type DigestInputTweet } from '../../src/lib/llm-pipeline.ts';
import { parseDesignBrief, groundDesignBrief, readDesignBrief, type DesignBrief } from '../../src/lib/design-brief.ts';
import { parseCardBrief, groundCardBrief, cardDataText, type CardGroundOptions } from '../../src/lib/card-brief.ts';

export type LoopSource = {
  type: string;
  title?: string;
  authors?: string[];
  journal?: string;
  pub_date?: string;
  doi?: string;
  pmid?: string;
  url?: string;
  author_handle?: string;
  text?: string;
  ocr?: string[];
};
export type LoopFixture = {
  id: string;
  name: string;
  verdict: string | null;
  methodology: string | null;
  post_only: boolean;
  sources: LoopSource[];
  excerpt: string;
  related_trials: { nct: string; brief_title: string }[];
  discussed_trials: string[];
  design_brief: unknown;
  card_brief: unknown;
};

export const LOOP: Record<string, LoopFixture> = (
  JSON.parse(
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/card-brief-synthetic.json'), 'utf8'),
  ) as { _note: string; studies: Record<string, LoopFixture> }
).studies;

/** The fixture's sources as the pipeline's tweet-shaped inputs. */
export function fixtureTweets(f: LoopFixture): DigestInputTweet[] {
  return f.sources.map((s, i) => {
    if (s.type === 'tweet') {
      return {
        source_type: 'tweet',
        id: 1000 + i,
        author: s.author_handle ?? null,
        text: [s.text ?? '', f.excerpt].join('\n'),
        note: null,
        image_urls: [],
        image_ocr_texts: s.ocr ?? [],
      } as DigestInputTweet;
    }
    const parts = [
      `[PAPER ${s.pmid ? `PMID:${s.pmid}` : s.doi ? `doi:${s.doi}` : '?'}]`,
      `Title: ${s.title ?? ''}`,
      s.authors ? `Authors: ${s.authors.join('; ')}` : '',
      s.journal ? `Journal: ${s.journal}${s.pub_date ? ` (${s.pub_date})` : ''}` : '',
      i === 0 ? `\nFull-text excerpt:\n${f.excerpt}` : '',
    ];
    return {
      source_type: 'tweet',
      id: 1_000_000_000 + i,
      author: s.authors?.[0] ?? null,
      text: parts.filter(Boolean).join('\n'),
      note: null,
      image_urls: [],
      image_ocr_texts: [],
    } as DigestInputTweet;
  });
}

export function fixtureOptions(f: LoopFixture, designBrief: DesignBrief | null): CardGroundOptions {
  const tweets = fixtureTweets(f);
  const sourceText = tweets.flatMap((t) => [t.text, ...(t.image_ocr_texts ?? [])]).join('\n');
  return {
    ctx: makeGroundCtx(sourceText, cardDataText(f.related_trials, f.discussed_trials)),
    numberCheck: sourceNumberCheck(tweets),
    sourceText,
    designBrief,
    registry: { related: f.related_trials, discussed: f.discussed_trials },
  };
}

/** Ground one fixture the way buildDigest does: design brief first, then the card. */
export function groundFixture(f: LoopFixture, cardOverride?: unknown, designOverride?: unknown) {
  const tweets = fixtureTweets(f);
  const sourceText = tweets.flatMap((t) => [t.text, ...(t.image_ocr_texts ?? [])]).join('\n');
  const opts0 = fixtureOptions(f, null);
  const design = groundDesignBrief(parseDesignBrief(designOverride ?? f.design_brief), opts0.numberCheck, sourceText, opts0.ctx);
  const opts = fixtureOptions(f, readDesignBrief(design.brief));
  const card = groundCardBrief(parseCardBrief(cardOverride ?? f.card_brief), opts);
  return { design, card, opts };
}
