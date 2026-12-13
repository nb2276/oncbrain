// Codex review of 327c4f5 (r19 batch): 1 false accept, 4 false rejects.
import { describe, expect, it } from 'vitest';
import { armFailure, nonSigFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
import { groundCardBrief, type CardBrief } from '../src/lib/card-brief.ts';

type Arm = { name: string; aliases?: string[] };
const run = (card: string, quotes: string[], arms: Arm[]) => armFailure(card, quotes, arms, true, makeGroundCtx(quotes.join('\n')), true);
const SO: Arm[] = [{ name: 'SBRT' }, { name: 'Observation' }];

describe('Codex P1: a numbered endpoint pair is two endpoints, not one per arm', () => {
  const q = ['In the SBRT and observation arms, 1-year and 2-year survival were 60% and 40%.'];
  it('refuses the per-arm reading', () => {
    expect(run('1-year survival was 60% with SBRT and 40% with observation.', q, SO)).not.toBeNull();
    expect(run('6-month and 12-month', ['x'], SO)).toBeNull(); // no arm value on the card: nothing to check
    expect(run('Survival was 60% with SBRT and 40% with observation.', ['In the SBRT and observation arms, 12 months and 24 months survival were 60% and 40%.'], SO)).not.toBeNull();
  });
  it('"grade 3 or 4" is still one endpoint', () =>
    expect(run('Severe toxicity was 12% with SBRT and 5% with observation.', ['In the SBRT and observation arms, grade 3 or 4 toxicity was 12% and 5%, respectively'], SO)).toBeNull());
});

describe('Codex P2: the comparator\'s own singular label is not a collective label', () => {
  it('keeps "60% with SBRT compared with the observation group/arm"', () => {
    expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS improved to 60% with SBRT compared with the observation group.'], SO)).toBeNull();
    expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS improved to 60% with SBRT compared with the observation arm.'], SO)).toBeNull();
  });
  it('still refuses a plural or a whole-trial label', () => {
    expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS was 60% in the SBRT vs observation arms'], SO)).not.toBeNull();
    expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS was 60% in the SBRT vs observation trial'], SO)).not.toBeNull();
  });
});

describe('Codex P2: a shared result in other units and with the phrase first', () => {
  it('keeps', () => {
    expect(run('Median OS was 12 months with SBRT and observation.', ['Median OS was 12 months in each arm.'], SO)).toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21%.'], SO)).toBeNull();
  });
  it('still refuses a pooled rate, a count, and another unit', () => {
    expect(run('Toxicity was 21% with SBRT and observation.', ['Across both arms, overall toxicity was 21%.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms combined, toxicity was 21%.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, overall toxicity was 21%.'], SO)).not.toBeNull();
    // r19b: a pool word after the value.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% overall.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% in total.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21%, and overall survival was similar.'], SO)).toBeNull();
    // r19c: a pool word in a later phrase does not pool the value.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21% after a total dose of 60 Gy.'], SO)).toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21% after combined chemotherapy and radiotherapy.'], SO)).toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% across both arms.'], SO)).not.toBeNull();
    // r19d: a later phrase that pools the arms.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% when both arms were pooled.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% in the pooled analysis.'], SO)).not.toBeNull();
    // r19e/r19g: a pool phrase anywhere later in the sentence refuses (fail
    // closed). A true card in this rare form is withheld, by design.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21% and survival was 80% in the pooled analysis.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% (in the pooled analysis).'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21% and median survival was over 2 years in the pooled analysis.'], SO)).not.toBeNull();
    // r19h: punctuation inside a bracket or an abbreviation does not end the sentence.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% (95% CI: 18–24%; n=100) in the pooled analysis.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% (Fig. 2) in the pooled analysis.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% (see Fig. 2), pooled analysis.'], SO)).not.toBeNull();
    // r19i: a next sentence that starts with a number or a citation is still a new sentence.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21%. 2-year survival was 80% in the pooled analysis.'], SO)).toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21%. [12] Survival was 80% in the pooled analysis.'], SO)).toBeNull();
    // A pool phrase in the NEXT sentence is not this one's.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21%. Survival was 80% in the pooled analysis.'], SO)).toBeNull();
    // r19f: a CI or a timepoint between the value and the pool phrase.
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% (95% CI 18-24%) in the pooled analysis.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% [18-24] in the pooled analysis.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In both arms, toxicity was 21% at 2 years when both arms were pooled.'], SO)).not.toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['In each arm, toxicity was 21% (95% CI 18-24%) at 2 years.'], SO)).toBeNull();
    expect(run('Grade 3 toxicity was 21% with SBRT and observation.', ['We randomised 21 each to SBRT and observation; grade 3 toxicity was 30%'], SO)).not.toBeNull();
    expect(run('Median OS was 12 months with SBRT and observation.', ['Median OS was 12% in each arm.'], SO)).not.toBeNull();
  });
});

describe('Codex P2: only the quoted endpoint\'s own qualifier counts', () => {
  const o = (src: string) => ({ ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: { size: null, arms: ['SBRT', 'observation'].map((name) => ({ name, aliases: [], regimen: null, n: null, n_label: null })) } }) as never;
  const b = (text: string, quotes: string[]) => ({ card_kind: 'trial', question: null, who: null, fits: [], not_for: [], not_yet: [], chart: { kind: 'abstain', reason: 'x' }, share_line: { text, quotes }, folds: { more: [], sure: [], compare: [], methods: [] } }) as unknown as CardBrief;
  it('keeps rPFS shorthand after an unrelated "Clinical PFS" sentence', () => {
    const src = 'The primary endpoint was radiographic progression-free survival. Clinical PFS was also assessed. Radiographic PFS was 60% with SBRT and 40% with observation.';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['Radiographic PFS was 60% with SBRT and 40% with observation']), o(src)).brief?.share_line ?? null).not.toBeNull();
  });
  it('still refuses a dropped "PSA" qualifier', () => {
    const src = 'The primary endpoint was radiographic progression-free survival. PSA PFS was 60% with SBRT and 40% with observation.';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['PFS was 60% with SBRT and 40% with observation']), o(src)).brief?.share_line ?? null).toBeNull();
  });
  it('r19b: a PDF line wrap keeps the qualifier; a blank line ends it', () => {
    const wrap = 'The primary endpoint was radiographic progression-free survival. PSA\nPFS was 60% with SBRT and 40% with observation.';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['PFS was 60% with SBRT and 40% with observation']), o(wrap)).brief?.share_line ?? null).toBeNull();
    const para = 'The primary endpoint was radiographic progression-free survival. Secondary: clinical PFS\n\nRadiographic PFS was 60% with SBRT and 40% with observation.';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['Radiographic PFS was 60% with SBRT and 40% with observation']), o(para)).brief?.share_line ?? null).not.toBeNull();
  });
  it('r19d: a lower-case quote continues the wrapped line above', () => {
    const wrap = 'The primary endpoint was radiographic progression-free survival. PSA progression-free\nsurvival was 60% with SBRT and 40% with observation.';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['survival was 60% with SBRT and 40% with observation']), o(wrap)).brief?.share_line ?? null).toBeNull();
  });
  it('r19e: a lower-case abbreviation on its own line is a new entry', () => {
    const src = 'The primary endpoint was radiographic progression-free survival.\nSecondary: clinical PFS\nrPFS was 60% with SBRT and 40% with observation';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['rPFS was 60% with SBRT and 40% with observation']), o(src)).brief?.share_line ?? null).not.toBeNull();
  });
  it('a label before a value-first quote still counts ("PSA PFS: 60%")', () => {
    const src = 'The primary endpoint was radiographic progression-free survival. PSA PFS: 60% with SBRT and 40% with observation.';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['60% with SBRT and 40% with observation']), o(src)).brief?.share_line ?? null).toBeNull();
  });
  it('r19c: a list line before the quote is another entry (slide OCR)', () => {
    const list = 'The primary endpoint was radiographic progression-free survival.\nSecondary: clinical PFS\nRadiographic PFS was 60% with SBRT and 40% with observation';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['Radiographic PFS was 60% with SBRT and 40% with observation']), o(list)).brief?.share_line ?? null).not.toBeNull();
    const list2 = 'The primary endpoint was radiographic progression-free survival.\nSecondary: clinical PFS\nPFS was 60% with SBRT and 40% with observation';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['PFS was 60% with SBRT and 40% with observation']), o(list2)).brief?.share_line ?? null).not.toBeNull();
  });
});

describe('Codex P2: "never lowered" is a negation; "never been lower" is a claim', () => {
  const q = ['Local failure HR 0.85 (95% CI 0.70-1.03), p=0.09'];
  it('keeps the negation', () => expect(nonSigFailure('SBRT never significantly lowered local failure.', q)).toBeNull());
  it('refuses the superlative', () => expect(nonSigFailure('Local failure has never been lower than with SBRT (HR 0.85).', q)).not.toBeNull());
});
