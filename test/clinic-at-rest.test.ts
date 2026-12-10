// v0.52 rested the Monday-clinic line on the card; v0.64 makes it the ONE
// resting prose line, labeled "Bottom line", and moves "why it matters" to the
// top of the fold.
//
// v0.52 rested both texts. With the endpoint block and the For line that made
// five stacked blocks before the fold, and the curator's read of the cards was
// "too many sections, too disjointed". The clinic line is the shorter of the two
// and the one that says what to do with the result, so it stays in the open.
//
// Reads dist/ because the property is about PLACEMENT (which side of the
// <details> boundary the markup lands on), which no component-level assertion
// can see.

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { listStudyPages } from '../src/lib/digest-data.ts';

const has = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const pageFor = (param: string) => resolve(process.cwd(), 'dist', 'study', param, 'index.html');

/** The first card on a standalone study page, split at its fold boundary. */
function split(html: string): { rest: string; fold: string } {
  const start = html.indexOf('<div class="study');
  const card = start < 0 ? html : html.slice(start);
  // The standalone page renders the long read after the card; stop there.
  const end = card.indexOf('class="interpretation"');
  const body = end < 0 ? card : card.slice(0, end);
  const i = body.indexOf('<details class="study-depth"');
  return i < 0 ? { rest: body, fold: '' } : { rest: body.slice(0, i), fold: body.slice(i) };
}
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe('one resting prose line: the bottom line', () => {
  const entries = listStudyPages().filter((e) => existsSync(pageFor(e.param)) && !(e.study as { card_brief?: unknown }).card_brief);
// v0.65: these assertions describe the v0.64 layout; a card_brief card renders
// the question-first card instead and is covered by test/render/ (Codex).
  const both = entries.filter(
    (e) => has(e.study.monday_clinic) && has((e.study as { significance?: unknown }).significance),
  );

  it('has cards carrying both surfaces to test', () => {
    expect(both.length).toBeGreaterThan(0);
  });

  it('rests the bottom line and folds "why it matters" when a card has both', () => {
    const wrong: string[] = [];
    for (const e of both) {
      const { rest, fold } = split(readFileSync(pageFor(e.param), 'utf8'));
      const clinicRests = rest.includes('class="clinic-block"');
      // The v0.31 rationale-overlap guard can still decline the clinic line;
      // then significance keeps the slot, exactly as before.
      if (clinicRests) {
        if (rest.includes('class="significance-block"')) wrong.push(`${e.param}: significance also rests`);
        if (!fold.includes('significance-folded')) wrong.push(`${e.param}: significance missing from fold`);
      } else if (!rest.includes('class="significance-block"')) {
        wrong.push(`${e.param}: nothing rests`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('renders each text at most once (the default, not counting hidden specialty variants)', () => {
    for (const e of entries) {
      const html = readFileSync(pageFor(e.param), 'utf8');
      expect(count(html, 'class="clinic-block"'), e.param).toBeLessThanOrEqual(1);
      const defaults =
        count(html, 'class="significance-block"') + count(html, 'class="significance-block significance-folded"');
      expect(defaults, e.param).toBeLessThanOrEqual(1);
      expect(html).not.toContain('clinic-section');
    }
  });

  it('a card with only a clinic line rests it', () => {
    const clinicOnly = entries.filter(
      (e) => has(e.study.monday_clinic) && !has((e.study as { significance?: unknown }).significance),
    );
    for (const e of clinicOnly) {
      expect(split(readFileSync(pageFor(e.param), 'utf8')).rest, e.param).toContain('class="clinic-block"');
    }
  });

  it('a card with only significance rests it', () => {
    const sigOnly = entries.filter(
      (e) => !has(e.study.monday_clinic) && has((e.study as { significance?: unknown }).significance),
    );
    for (const e of sigOnly) {
      expect(split(readFileSync(pageFor(e.param), 'utf8')).rest, e.param).toContain('class="significance-block"');
    }
  });

  it('never invents a clinic block where the study has no clinic line', () => {
    for (const e of entries) {
      if (has(e.study.monday_clinic)) continue;
      expect(readFileSync(pageFor(e.param), 'utf8')).not.toContain('class="clinic-block"');
    }
  });
});
