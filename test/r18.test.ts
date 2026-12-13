// r18 (Codex review of fix/review-round-10 vs main, 2026-12-13): each case
// both ways, the true line kept and the wrong line refused.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
import { statedPrimaryPhrases, primaryEndpointMismatch } from '../src/lib/primary-claim.ts';
import { groundCardBrief, type CardBrief } from '../src/lib/card-brief.ts';
import { nonSigFailure } from '../src/lib/meaning-gate.ts';

describe('r18: "Primary endpoint: X" with no space before the colon', () => {
  const src = 'Primary endpoint: OS. PFS was 60%.';
  it('reads the stated primary', () => {
    expect(statedPrimaryPhrases(src)).toContain('OS');
  });
  it('a card that calls another endpoint primary is refused; the stated one is kept', () => {
    expect(primaryEndpointMismatch('PFS', src)).not.toBeNull();
    expect(primaryEndpointMismatch('OS', src)).toBeNull();
  });
  it('the spaced form still reads', () => {
    expect(statedPrimaryPhrases('The primary endpoint was overall survival.')).toContain('overall survival');
    expect(statedPrimaryPhrases('Primary endpoint : OS.')).toContain('OS');
  });
});

describe('r18: a negated benefit verb is not a benefit claim', () => {
  const q = ['SBRT failed to improve OS (HR 0.85, p=0.09).'];
  it('"failed to improve" over a non-significant quote is kept', () => {
    expect(nonSigFailure('SBRT failed to improve OS (HR 0.85, p=0.09).', q)).toBeNull();
    expect(nonSigFailure('OS was not improved with SBRT (HR 0.85).', q)).toBeNull();
    expect(nonSigFailure('There was no improvement in OS with SBRT (HR 0.85).', q)).toBeNull();
  });
  it('a plain benefit claim over the same quote is still refused', () => {
    expect(nonSigFailure('SBRT improved OS (HR 0.85).', q)).not.toBeNull();
  });
  it('a second, un-negated benefit verb in the sentence is still checked', () => {
    expect(nonSigFailure('SBRT failed to reduce toxicity and prolonged OS (HR 0.85).', q)).not.toBeNull();
  });
});

describe('r18: a generic PFS Result line over a stated rPFS', () => {
  const src = 'The primary endpoint was radiographic progression-free survival. PFS was 60% with SBRT and 40% with observation. Extracranial PFS was 50% with SBRT and 30% with observation.';
  const o = { ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: { size: null, arms: [{ name: 'SBRT', aliases: [], regimen: null, n: null, n_label: null }, { name: 'observation', aliases: [], regimen: null, n: null, n_label: null }] } } as never;
  const b = (text: string, quotes: string[]) => ({ card_kind: 'trial', question: null, who: null, fits: [], not_for: [], not_yet: [], chart: { kind: 'abstain', reason: 'x' }, share_line: { text, quotes }, folds: { more: [], sure: [], compare: [], methods: [] } }) as unknown as CardBrief;
  it('the generic PFS line is kept', () => {
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['PFS was 60% with SBRT and 40% with observation']), o).brief?.share_line).not.toBeNull();
  });
  it('a PFS the line qualifies as another one is still refused', () => {
    expect(groundCardBrief(b('Extracranial PFS was 50% with SBRT vs 30% with observation.', ['Extracranial PFS was 50% with SBRT and 30% with observation']), o).brief?.share_line ?? null).toBeNull();
  });
});

describe('r18: the runner marks a date done only after its commit', () => {
  const script = readFileSync(resolve(process.cwd(), 'scripts/rerun-corpus.sh'), 'utf8');
  it('a failed commit is held, unstaged and restored before done.txt', () => {
    const block = script.slice(script.indexOf('if git commit -q'), script.indexOf('echo "$d" >> "$DONE"'));
    expect(block).toMatch(/else[\s\S]*commit-failed[\s\S]*git reset -q --[\s\S]*reset_date[\s\S]*continue/);
    expect(block).toMatch(/then\s+say "\$d: committed[^\n]*\n\s+since_push=/);
  });
});
