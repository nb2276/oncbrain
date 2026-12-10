// v0.64: the card's question-first head and the grouped fold, asserted on the
// built pages (dist/), because both properties are about what reaches the
// reader: where markup lands relative to the fold, and that regrouping eleven
// section labels into five headings dropped no text.

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { listStudyPages } from '../src/lib/digest-data.ts';
import { designRowText } from '../src/lib/design-brief.ts';

const pageFor = (param: string) => resolve(process.cwd(), 'dist', 'study', param, 'index.html');

/** The study card on a standalone page, split at its fold. */
function cardParts(html: string): { head: string; fold: string; card: string } {
  const start = html.indexOf('<div class="study');
  let card = start < 0 ? html : html.slice(start);
  const end = card.indexOf('class="interpretation"');
  if (end >= 0) card = card.slice(0, end);
  const i = card.indexOf('<details class="study-depth"');
  return i < 0 ? { head: card, fold: '', card } : { head: card.slice(0, i), fold: card.slice(i), card };
}

/** Visible text: tags out, the few entities the renderer emits decoded. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
const plain = (s: string) => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

const entries = listStudyPages().filter((e) => existsSync(pageFor(e.param)) && !(e.study as { card_brief?: unknown }).card_brief);
// v0.65: these assertions describe the v0.64 layout; a card_brief card renders
// the question-first card instead and is covered by test/render/ (Codex).

describe('grouped fold keeps every section', () => {
  const withSections = entries.filter((e) => (e.study.analysis_sections ?? []).length > 0);

  it('has cards with structured sections to test', () => {
    expect(withSections.length).toBeGreaterThan(0);
  });

  it('renders the text of every analysis section inside the fold', () => {
    const missing: string[] = [];
    for (const e of withSections) {
      const { fold } = cardParts(readFileSync(pageFor(e.param), 'utf8'));
      const foldText = text(fold);
      for (const sec of e.study.analysis_sections ?? []) {
        // "Applies to" is rewritten into two ✓ / ✕ sentences; checked below.
        if (/^applies/i.test(sec.label)) continue;
        const probe = plain(sec.body).slice(0, 40);
        if (!foldText.includes(probe)) missing.push(`${e.param} [${sec.label}] "${probe}"`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('draws the ✓ / ✕ pair for an "Applies to" section in either wording', () => {
    const wrong: string[] = [];
    for (const e of withSections) {
      const sec = (e.study.analysis_sections ?? []).find((s) => /^applies/i.test(s.label));
      if (!sec || !/\bdoes\s+not\b/i.test(sec.body)) continue;
      const { fold } = cardParts(readFileSync(pageFor(e.param), 'utf8'));
      if (!fold.includes('class="rep yes"') || !fold.includes('class="rep no"')) wrong.push(e.param);
      if (/Does not represent/.test(text(fold))) wrong.push(`${e.param}: old wording`);
    }
    expect(wrong).toEqual([]);
  });

  it('puts the verdict rationale under Caveats, not a separate Rationale row', () => {
    for (const e of withSections) {
      const rationale = e.study.verdict?.rationale;
      if (!rationale) continue;
      const { fold } = cardParts(readFileSync(pageFor(e.param), 'utf8'));
      expect(text(fold), e.param).toContain(plain(rationale).slice(0, 40));
      expect(fold, e.param).not.toMatch(/class="section-label">Rationale</);
    }
  });

  it('labels the fold by what is in it, not by a bullet count', () => {
    for (const e of withSections) {
      const { fold } = cardParts(readFileSync(pageFor(e.param), 'utf8'));
      const summary = /<span class="depth-summary-count"[^>]*>([^<]*)</.exec(fold)?.[1] ?? '';
      expect(summary, e.param).not.toMatch(/^\d+ details?$/);
    }
  });
});

describe('question-first head', () => {
  it('rests the For / Compared / Design rows above the fold when the study has them', () => {
    const wrong: string[] = [];
    for (const e of entries) {
      const st = e.study as { design_brief?: { size: string | null; arms: string[] } | null; methodology?: string | null; content_type?: string };
      const brief = st.design_brief;
      const { head, fold } = cardParts(readFileSync(pageFor(e.param), 'utf8'));
      const arms = brief?.arms ?? [];
      if (arms.length > 0) {
        if (!head.includes('class="fact fact-arms"')) wrong.push(`${e.param}: arms missing`);
        for (const a of arms) if (!text(head).includes(plain(a))) wrong.push(`${e.param}: arm "${a}" missing`);
        if (arms.length >= 2 && !head.includes('class="arm-vs"')) wrong.push(`${e.param}: no vs`);
      } else if (head.includes('fact-arms')) {
        wrong.push(`${e.param}: arms row with no arms`);
      }
      // The Design row is the study-type tag plus the grounded size, on every
      // card that has either, presentations excepted.
      const want = st.content_type === 'presentation' ? null : designRowText(st.methodology ?? null, brief?.size ?? null);
      if (want) {
        if (!text(head).includes(want)) wrong.push(`${e.param}: design row "${want}" missing`);
      } else if (head.includes('fact-design')) {
        wrong.push(`${e.param}: design row with nothing to say`);
      }
      if (fold.includes('fact-arms') || fold.includes('fact-design')) wrong.push(`${e.param}: facts in fold`);
    }
    expect(wrong).toEqual([]);
  });

  it('never draws arms on a talk', () => {
    for (const e of entries) {
      if (e.study.content_type !== 'presentation') continue;
      expect(readFileSync(pageFor(e.param), 'utf8'), e.param).not.toContain('fact-arms');
    }
  });

  it('labels the result line "Result" for a study and "Summary" for a review or talk', () => {
    for (const e of entries) {
      const { head } = cardParts(readFileSync(pageFor(e.param), 'utf8'));
      const label = /<span class="tldr-label"[^>]*>([^<]*)</.exec(head)?.[1];
      const want = e.study.content_type === 'review' || e.study.content_type === 'presentation' ? 'Summary' : 'Result';
      expect(label, e.param).toBe(want);
    }
  });
});
