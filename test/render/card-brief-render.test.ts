// v0.65: the question-first card, rendered through the real StudyCard via
// Astro's container API (run by vitest.render.config.ts, part of npm test).
//
// What is checked on the rendered HTML, per loop card:
//   - element order at rest (label, title, topic, link row, question, arms or
//     who, fits, not for, chart, not yet), the paper link in the first four
//     rows, the folds closed;
//   - every chart mark re-measured from its drawn attributes (a tampered bar
//     is refused), every chart value row tagged with its arm;
//   - a literal sweep: every number the card shows (text, SVG, copy text) is
//     printed in that study's sources or registry data;
//   - no source quote reaches the page;
// and that a study WITHOUT card_brief renders the v0.64 card, untouched.

import { describe, it, expect, beforeAll } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import StudyCard from '../../src/components/StudyCard.astro';
import { LOOP_STUDIES } from '../helpers/card-brief-studies.ts';
import { LOOP, fixtureOptions } from '../helpers/card-brief-fixtures.ts';
import { remeasureChart } from '../../src/lib/card-chart.ts';
import { numbersIn } from '../../src/lib/grounded-text.ts';
import { listStudyPages } from '../../src/lib/digest-data.ts';

let container: AstroContainer;
const rendered: Record<string, string> = {};

beforeAll(async () => {
  container = await AstroContainer.create();
  for (const [id, s] of Object.entries(LOOP_STUDIES)) {
    rendered[id] = await container.renderToString(StudyCard, {
      props: { study: s.study, papers: s.papers, bookmarks: s.bookmarks, anchorId: id },
    });
  }
});

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// Attribute-aware: an attribute value may hold ">" ("BED >100 Gy10").
const text = (html: string) =>
  decode(html.replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The resting layer's row classes in document order. */
function restOrder(html: string): string[] {
  const cb = html.slice(html.indexOf('<div class="cb"'), html.indexOf('<details'));
  const order: string[] = [];
  for (const m of cb.matchAll(/class="(cb-ev|study-name cb-title|cb-topic|cb-links|cb-row cb-(?:asked|onfile|key|arms-inline|arms|who|fit|nf|ny))[" ]|<figure class="card-chart/g)) {
    order.push(m[1] ? m[1].replace('study-name ', '').replace('cb-row ', '') : 'chart');
  }
  return order;
}

describe('question-first card: order at rest', () => {
  it('every loop card follows the spec order', () => {
    const rank = ['cb-ev', 'cb-title', 'cb-topic', 'cb-links', 'cb-asked', 'cb-onfile', 'cb-key', 'cb-arms-inline', 'cb-arms', 'cb-who', 'cb-fit', 'cb-nf', 'chart', 'cb-ny'];
    for (const [id, html] of Object.entries(rendered)) {
      const order = restOrder(html);
      const ranks = order.map((o) => rank.indexOf(o));
      expect(ranks.every((r) => r >= 0), `${id}: ${order.join(',')}`).toBe(true);
      expect([...ranks].sort((a, b) => a - b), `${id}: ${order.join(',')}`).toEqual(ranks);
      // The link row is within the first four rows.
      expect(order.slice(0, 4), id).toContain('cb-links');
      expect(order, id).toContain('chart');
    }
  });

  it('PACE-NODES rests at the spec rows', () => {
    expect(restOrder(rendered.pace!)).toEqual(['cb-ev', 'cb-title', 'cb-topic', 'cb-links', 'cb-asked', 'cb-arms', 'cb-fit', 'cb-nf', 'chart', 'cb-ny']);
    const t = text(rendered.pace!.slice(0, rendered.pace!.indexOf('<details')));
    expect(t).toMatch(/^EARLY FOLLOW-UP|^Early follow-up/i);
    expect(t).toMatch(/Phase 3 RCT · prostate SBRT ± pelvic nodes/);
    expect(t).toMatch(/\(\s*583 randomised to each\s*\)/);
    expect(t).toMatch(/PPN-SBRT 36\.25 Gy prostate \+ 25 Gy nodes, 5 fx · 511 analysed/);
  });

  it('the three folds are closed and named as questions; an empty fold is not rendered', () => {
    for (const [id, html] of Object.entries(rendered)) {
      const folds = [...html.matchAll(/<details class="qfold"([^>]*)>\s*<summary[^>]*>([^<]+)<\/summary>/g)];
      expect(folds.length, id).toBeGreaterThan(0);
      for (const f of folds) {
        expect(f[1], id).not.toMatch(/\sopen/);
        expect(['What else did it find?', 'How sure can we be?', 'How does it compare, and how was it done?', 'How does it compare?', 'How was it done?']).toContain(f[2]!.trim());
      }
    }
    // ESCC has no secondary results: no "What else did it find?" fold.
    expect(rendered.escc).not.toMatch(/What else did it find\?/);
  });

  it('the v0.64 glance, facts block and depth fold are not rendered', () => {
    for (const html of Object.values(rendered)) {
      expect(html).not.toMatch(/class="glance"|class="study-facts"|class="study-depth"|class="clinic-block"/);
    }
  });
});

describe('link row', () => {
  it('builds the button from the source record, never invents one', () => {
    expect(rendered.pace).toMatch(/<a class="cb-btn" href="https:\/\/doi\.org\/10\.1016\/s1470-2045\(26\)00465-1"/i);
    expect(rendered.pace).toMatch(/NCT05613023/);
    // Post only: a keyword search, and the post.
    const btn = /<a class="cb-btn" href="([^"]+)"[^>]*title="([^"]+)"[^>]*>([^<]+)</.exec(rendered.escc!)!;
    expect(btn[1]).toMatch(/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\?term=/);
    expect(btn[2]).toBe('A keyword search, not a paper ID');
    expect(btn[3]).toBe('PubMed keyword search ↗');
    expect(rendered.escc).toMatch(/Post on X ↗/);
    expect(text(rendered.escc!)).toMatch(/No paper link in the post/);
    // No DOI or PMID: a title search, said to be one.
    expect(rendered.liver).toMatch(/PubMed title search ↗/);
    expect(text(rendered.liver!)).toMatch(/No DOI or PMID on file/);
  });

  it('a record that is another paper is never the button', () => {
    const html = rendered.hytecnt!;
    const btn = /<a class="cb-btn" href="([^"]+)"/.exec(html)![1]!;
    expect(btn).toMatch(/pubmed\.ncbi\.nlm\.nih\.gov\/\?term=/);
    expect(btn).not.toMatch(/euo\.2018\.06\.013/);
    expect(text(html)).toMatch(/Linked record is another paper: Fuller 2018/);
    expect(text(html)).toMatch(/^UNCLEAR|Unclear/);
  });
});

describe('exclusion lines', () => {
  it('"None found" appears only for an empty Not for list, never "None stated"', () => {
    for (const [id, html] of Object.entries(rendered)) {
      expect(html, id).not.toMatch(/None stated/);
      const nf = /<p class="cb-row cb-nf"([^>]*)>([\s\S]*?)<\/p>/.exec(html);
      if (!nf) {
        expect(LOOP_STUDIES[id]!.study.card_brief!.card_kind).toBe('editorial');
        continue;
      }
      const empty = (LOOP_STUDIES[id]!.study.card_brief!.not_for ?? []).length === 0;
      expect(/No patient exclusions stated in the (paper|post)\./.test(text(nf[2]!)), id).toBe(empty);
    }
    expect(text(rendered.delphi!)).toMatch(/Not covered No patient exclusions stated in the post\./i);
    expect(text(rendered.axilla!)).toMatch(/Not for No patient exclusions stated in the paper\./i);
  });
});

describe('chart', () => {
  it('every drawn mark re-measures to its printed value', () => {
    for (const [id, html] of Object.entries(rendered)) {
      for (const svg of html.match(/<svg class="cc-svg"[\s\S]*?<\/svg>/g) ?? []) {
        expect(remeasureChart(svg), id).toEqual([]);
      }
    }
  });

  it('a bar drawn longer than its printed value is refused', () => {
    const svg = /<svg class="cc-svg"[\s\S]*?<\/svg>/.exec(rendered.pace!)![0];
    const bad = svg.replace(/(<rect class="bar a" data-mark="bar" data-v="28"[^>]*width=")[\d.]+/, '$180.00');
    expect(bad).not.toBe(svg);
    expect(remeasureChart(bad).join('\n')).toMatch(/bar PPN-SBRT drawn to/);
  });

  it('a counted cell missing from an icon array is refused', () => {
    const svg = '<svg class="cc-svg"><g data-mark="cells" data-kind="ok" data-count="3"><circle class="cell ok" cx="1" cy="1" r="8"></circle><circle class="cell ok" cx="2" cy="1" r="8"></circle></g></svg>';
    expect(remeasureChart(svg).join('\n')).toMatch(/2 cells drawn for a printed count of 3/);
  });

  it('every chart value row names its arm', () => {
    for (const [id, html] of Object.entries(rendered)) {
      const kind = /<figure class="card-chart[^"]*" data-kind="(\w+)"/.exec(html)![1];
      if (kind !== 'arm_bars' && kind !== 'dose_rows' && kind !== 'ratio_forest') continue;
      const vals = [...html.matchAll(/<text[^>]*class="val"([^>]*)>/g)];
      expect(vals.length, id).toBeGreaterThan(0);
      for (const v of vals) expect(v[1], id).toMatch(/data-arm="[^"]+"/);
    }
  });

  it('chart colours come from theme classes, never a hex', () => {
    for (const html of Object.values(rendered)) {
      for (const svg of html.match(/<svg class="cc-svg"[\s\S]*?<\/svg>/g) ?? []) {
        expect(svg).not.toMatch(/#[0-9a-f]{3,6}\b|fill="(?!url)/i);
      }
    }
  });
});

describe('literal sweep and the publish boundary', () => {
  it('every number on the card is printed in that study\'s sources or registry data', () => {
    for (const [id, html] of Object.entries(rendered)) {
      const f = LOOP[id]!;
      const o = fixtureOptions(f, null);
      const pool = new Set([...numbersIn(o.sourceText), ...numbersIn(o.ctx.card)]);
      // The card head and chart, minus tick labels (an axis, not a datum).
      const head = html.slice(html.indexOf('<div class="cb"'), html.indexOf('<details')).replace(/<text[^>]*class="mu tick"[^>]*>[^<]*<\/text>/g, '');
      const folds = html.slice(html.indexOf('<details class="qfold"'), html.indexOf('<details class="sources"') > 0 ? html.indexOf('<details class="sources"') : undefined);
      const copy = [...html.matchAll(/data-copy="([^"]*)"/g)].map((m) => decode(m[1]!)).join(' ');
      const shown = `${text(head)} ${text(folds)} ${copy}`
        // URLs and registration numbers in links are identifiers, checked by
        // the link tests above.
        .replace(/https?:\/\/\S+/g, ' ');
      const misses = numbersIn(shown)
        .filter((n) => !pool.has(n))
        .map((n) => {
          const i = shown.indexOf(String(n));
          return `${n} in "${shown.slice(Math.max(0, i - 60), i + 20)}"`;
        });
      expect(misses, id).toEqual([]);
    }
  });

  it('no source quote or anchor span reaches the page', () => {
    for (const [id, html] of Object.entries(rendered)) {
      const raw = LOOP[id]!.card_brief as { not_for?: Array<{ anchor?: { span?: string } }> };
      const spans = (raw.not_for ?? []).map((i) => i.anchor?.span).filter((s): s is string => Boolean(s && s.length > 30));
      const t = text(html);
      for (const sp of spans) expect(t, id).not.toContain(sp);
      expect(html).not.toMatch(/"quotes"|data-quote/);
    }
    // The PACE randomisation quote is evidence, not card text.
    expect(text(rendered.pace!)).not.toContain('randomly assigned, 583 to each arm');
  });

  it('Copy result carries the grounded share line and the paper link', () => {
    const copy = decode(/data-copy="([^"]*)"/.exec(rendered.pace!)![1]!);
    expect(copy).toMatch(/^PACE-NODES: grade 2\+ bowel side effects within 12 weeks, 28\.0% on PPN-SBRT vs 21\.3% on P-SBRT/);
    expect(copy).toMatch(/ https:\/\/doi\.org\/10\.1016\/s1470-2045\(26\)00465-1$/i);
    // No nowrap markup or no-break characters leak into the copy text.
    expect(copy).not.toMatch(/[ ⁠<]/);
  });
});

describe('a study without card_brief renders the v0.64 card', () => {
  it('no corpus study renders any card-brief markup, and each keeps its v0.64 blocks', async () => {
    const pages = listStudyPages();
    expect(pages.length).toBeGreaterThan(100);
    const bad: string[] = [];
    for (const e of pages.slice(0, 60)) {
      const html = await container.renderToString(StudyCard, {
        props: { study: e.study, papers: e.papers, bookmarks: e.bookmarks, slides: e.slides },
      });
      if (e.study.card_brief) continue;
      if (/class="cb"|class="qfold"|data-card-brief|has-card-brief/.test(html)) bad.push(`${e.param}: card-brief markup`);
      if (!/class="glance"/.test(html)) bad.push(`${e.param}: no glance`);
    }
    expect(bad).toEqual([]);
  });

  it('the same study with a card_brief switches to the question-first card', async () => {
    const e = listStudyPages()[0]!;
    const withBrief = { ...e.study, card_brief: LOOP_STUDIES.pace!.study.card_brief };
    const html = await container.renderToString(StudyCard, { props: { study: withBrief, papers: e.papers, bookmarks: e.bookmarks } });
    expect(html).toMatch(/class="cb"/);
    expect(html).not.toMatch(/class="glance"/);
  });
});
