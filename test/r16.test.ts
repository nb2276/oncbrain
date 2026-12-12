// Opus r16 review of 3ecf86e..67712ff: each finding as a test in production
// (strict) mode, both ways (the wrong card refused, the true card kept).
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
import { groundCardBrief, type CardBrief } from '../src/lib/card-brief.ts';

type Arm = { name: string; aliases?: string[] };
const SO: Arm[] = [{ name: 'SBRT' }, { name: 'Observation' }];
const DURVA: Arm[] = [{ name: 'Durvalumab' }, { name: 'Placebo' }];
const PRIME: Arm[] = [{ name: 'Radiotherapy' }, { name: 'Endocrine therapy alone' }];
const run = (card: string, quotes: string[], arms: Arm[], src?: string) => armFailure(card, quotes, arms, true, makeGroundCtx(src ?? quotes.join('\n')), true);

describe('r16 F1: an arm list after a pair labels both values, not the nearest one', () => {
  const wrong: Array<[string, string, Arm[]]> = [
    ['Median PFS was 12.4 vs 6.1 months in the SBRT and observation arms.', 'Median PFS was 6.1 months with SBRT.', SO],
    ['Median PFS was 12.4 vs 6.1 months for SBRT vs observation.', 'Median PFS was 6.1 months with SBRT.', SO],
    ['Median OS was 47.5 vs 16.4 months with durvalumab and placebo.', 'Median OS was 16.4 months with durvalumab.', DURVA],
    ['2-year PFS was 60% vs 40% in the SBRT and observation arms.', '2-year PFS was 40% with SBRT.', SO],
    ['Median PFS was 12.4 and 6.1 months in the SBRT and observation arms.', 'Median PFS was 6.1 months with SBRT.', SO],
    ['2-year PFS was 60% and 40% in the SBRT and observation groups.', '2-year PFS was 40% with SBRT.', SO],
    ['Median PFS: 12.4 vs 6.1 months for SBRT/observation.', 'Median PFS was 6.1 months with SBRT.', SO],
    // The card lists the values in the wrong order.
    ['Median PFS was 12.4 months with SBRT vs 6.1 months with observation.', 'Median PFS was 6.1 vs 12.4 months with SBRT and observation.', SO],
    ['Median PFS was 6.1 and 12.4 months in the observation and SBRT arms.', 'Median PFS was 6.1 and 12.4 months in the SBRT and observation arms.', SO],
    // One value for both arms where the quote gives it to one.
    ['2-year PFS was 60% with SBRT', '2-year PFS was 60% with SBRT and observation.', SO],
    // "Compared with placebo, durvalumab" is a comparator and a subject, not a list.
    ['Compared with placebo, durvalumab improved 3-year OS, 57.0% vs 43.5%', '3-year OS was 57.0% with placebo.', DURVA],
  ];
  for (const [q, card, arms] of wrong) it(`refuses "${card}" from "${q.slice(0, 60)}"`, () => expect(run(card, [q], arms)).not.toBeNull());
  const right: Array<[string, string, Arm[]]> = [
    ['With SBRT, median PFS was 12.4 vs 6.1 months with observation.', 'Median PFS was 12.4 months with SBRT vs 6.1 months with observation.', SO],
    ['Median PFS was 12.4 and 6.1 months in the SBRT and observation arms, respectively.', 'Median PFS was 6.1 months with observation.', SO],
    ['Median PFS was 12.4 vs 6.1 months in the SBRT and observation arms.', 'Median PFS was 12.4 vs 6.1 months with SBRT and observation.', SO],
    ['Median PFS was 12.4 vs 6.1 months in the SBRT and observation arms.', 'Median PFS was 12.4 months with SBRT vs 6.1 months with observation.', SO],
    ['In the SBRT and observation arms, 2-year PFS was 60% and 40%.', '2-year PFS was 60% with SBRT and 40% with observation.', SO],
    ['Grade 3 toxicity in both the SBRT and observation groups was below 5%', 'Grade 3 toxicity stayed below 5% with SBRT and observation.', SO],
    ['Fewer grade 3 + 4 genitourinary adverse events occurred in the SBRT vs MH-IMRT group (0.6% vs 2.5%, P = .04)', 'Grade 3 + 4 genitourinary adverse events: 0.6% with SBRT vs 2.5% with MH-IMRT (P = .04).', [{ name: 'SBRT' }, { name: 'MH-IMRT' }]],
    // Corpus: ARTO, PACE-A.
    ['56% v 23.2% in the experimental v control arm', 'Complete biochemical response: 56% with AAP with concomitant SBRT vs 23.2% with AAP alone.', [{ name: 'AAP with concomitant SBRT', aliases: ['experimental arm', 'experimental'] }, { name: 'AAP alone', aliases: ['control arm', 'control'] }]],
    ['5-year BCF-free rates 94.8% (84.6, 98.3) and 94.1% (82.6, 98.1) for SBRT and prostatectomy', '5-year BCF-free rate was 94.8% with SBRT vs 94.1% with prostatectomy.', [{ name: 'SBRT' }, { name: 'Prostatectomy' }]],
  ];
  for (const [q, card, arms] of right) it(`keeps "${card}"`, () => expect(run(card, [q], arms)).toBeNull());
});

describe('r16 F2: a difference keeps its direction', () => {
  const wrong: Array<[string, string, Arm[]]> = [
    ['SBRT improved 2-year PFS by 20%', 'Observation improved 2-year PFS by 20%.', SO],
    ['Durvalumab reduced the risk of death by 32%', 'Placebo reduced the risk of death by 32%.', DURVA],
    ['Omission of radiotherapy increased 5-year IBTR by an absolute 2.8%', 'Radiotherapy increased 5-year IBTR by 2.8%.', PRIME],
    ['Observation gave an absolute benefit of 20% over SBRT in quality of life', 'SBRT gave an absolute benefit of 20% in quality of life.', SO],
    ['Compared with observation, SBRT improved 2-year PFS by 20%', 'Observation improved 2-year PFS by 20% over SBRT.', SO],
    // An arm's rate is no difference, whatever word stands before it.
    ['Pain improvement at 3 months was 20% with SBRT vs 10% with observation', 'SBRT improved pain response by 20%.', SO],
    ['There was no difference in grade 3 toxicity; 2-year PFS was 60% with SBRT and 40% with observation', 'SBRT improved 2-year PFS by 60%.', SO],
    ['2-year PFS was 20% with SBRT', 'SBRT improved 2-year PFS by 20%.', SO],
    ['SBRT improved 2-year PFS by 20%', '2-year PFS was 20% with SBRT.', SO],
  ];
  for (const [q, card, arms] of wrong) it(`refuses "${card}"`, () => expect(run(card, [q], arms)).not.toBeNull());
  const right: Array<[string, string, Arm[]]> = [
    ['SBRT improved 2-year PFS by 20%', 'SBRT improved 2-year PFS by 20%.', SO],
    ['Durvalumab reduced the risk of death by 32%', 'Durvalumab cut the risk of death by 32%.', DURVA],
    ['Compared with observation, SBRT improved 2-year PFS by 20%', 'SBRT improved 2-year PFS by 20% over observation.', SO],
  ];
  for (const [q, card, arms] of right) it(`keeps "${card}"`, () => expect(run(card, [q], arms)).toBeNull());
  it('keeps the IMPORT HIGH three-arm difference (corpus)', () => {
    const arms = [{ name: '48Gy/15F' }, { name: '53Gy/15F' }, { name: '40Gy/15F + 16Gy/8F', aliases: ['40Gy/15F'] }];
    const quotes = ['Absolute difference in OS at 10 years compared with 40Gy/15F: -0.5 (-3.0, 2.8) for 48Gy/15F', '& 1.5 (-1.4, 5.1) for 53GY/15F'];
    expect(run('Absolute 10-year OS difference vs 40Gy/15F: -0.5 (-3.0, 2.8) with 48Gy/15F, 1.5 (-1.4, 5.1) with 53Gy/15F.', quotes, arms, quotes.join('\n'))).toBeNull();
  });
  it('keeps the DBCG-IMN2 gain: the source sentence names who made it (corpus)', () => {
    const arms = [{ name: 'IMNI', aliases: ['patients with IMNI'] }, { name: 'No IMNI', aliases: ['without IMNI', 'no IMNI'] }];
    const src = 'In the DBCG IMN2 study, IMNI reduced distant metastasis and breast cancer mortality leading to an absolute OS gain of 4.2% at 15 years, HR 0.85 (95% CI, 0.76-0.94, p = 0.0016).';
    expect(run('The 15-year absolute OS gain with IMNI was 4.2% (95% CI 0.9-7.5).', ['absolute OS gain of 4.2% at 15 years'], arms, src)).toBeNull();
    expect(run('The 15-year absolute OS gain without IMNI was 4.2%.', ['absolute OS gain of 4.2% at 15 years'], arms, src)).not.toBeNull();
  });
});

describe('r16 F4: an exclusion-list line is not inverted into "Outside …"', () => {
  const shell = {
    card_kind: 'trial', label_reason: null, question: null, who: null, primary: null, follow_up: null, safety: null,
    fits: [], not_for: [], not_yet: [], not_yet_label: null, chart: { kind: 'abstain', reason: 'x' }, share_line: null,
    folds: { more: [], sure: [], compare: [], methods: [] },
  };
  const src = 'Key eligibility\nStage III NSCLC\nECOG 0-1\nKey exclusions\nPrior thoracic radiotherapy\nResults\nLocal control at 2 years was 85% with SBRT and 70% with conventional RT.';
  const opts = { ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: null } as never;
  const notFor = (text: string, span: string) => groundCardBrief({ ...shell, not_for: [{ text, anchor: { kind: 'scope', span } }] } as unknown as CardBrief, opts).brief!.not_for.map((x) => x.text);
  it('refuses the complement of an exclusion criterion, in either wording', () => {
    expect(notFor('Outside “Prior thoracic radiotherapy”', 'Prior thoracic radiotherapy')).toEqual([]);
    expect(notFor('No prior thoracic radiotherapy', 'Prior thoracic radiotherapy')).toEqual([]);
  });
  it('still inverts an inclusion criterion under the eligibility heading', () => {
    expect(notFor('ECOG 2 or higher', 'ECOG 0-1')).toEqual(['Outside “ECOG 0-1”']);
    expect(notFor('Outside “ECOG 0-1”', 'ECOG 0-1')).toEqual(['Outside “ECOG 0-1”']);
  });
});

describe('r16 F3: true values the b6420ce rules withheld', () => {
  it('a labelled value keeps its arm when a hyphenated other arm follows', () => {
    expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS was 60% with SBRT vs 40% in observation-arm patients'], SO)).toBeNull();
    expect(run('2-year PFS was 40% with SBRT.', ['With SBRT, observation-arm PFS was 40%'], SO)).not.toBeNull();
  });
  it('"SBRT after failure / after progression on" is the arm, not a crossover', () => {
    expect(run('Median PFS was 12.4 months with SBRT.', ['Median PFS with SBRT after failure of first-line therapy was 12.4 months'], SO)).toBeNull();
    expect(run('Median PFS was 12.4 months with SBRT.', ['Median PFS with SBRT after progression on osimertinib was 12.4 months'], SO)).toBeNull();
    expect(run('2-year OS was 45% with SBRT.', ['In patients treated with SBRT at progression, 2-year OS was 45%'], SO)).not.toBeNull();
  });
});
