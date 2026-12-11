import { describe, it, expect } from 'vitest';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
import { groundedFailure } from '../src/lib/card-brief.ts';
import { armFailure, unitFailure, labelFailure } from '../src/lib/meaning-gate.ts';
import { armsHeadFailure } from '../src/lib/design-brief.ts';

// v0.66: Fable's method re-review r2 (2026-12-10), blocking list section D.
// Each case: the true source sentence kept, the same card with arms or
// meaning swapped refused.
const A2 = [{ name: 'SBRT' }, { name: 'conventional RT', aliases: ['CRT'] }];
const opts = (src: string, arms: Array<{ name: string; aliases?: string[] }> = A2) =>
  ({
    ctx: makeGroundCtx(src),
    numberCheck: () => null,
    sourceText: src,
    designBrief: { size: null, arms: arms.map((a) => ({ name: a.name, aliases: a.aliases ?? [], regimen: null, n: null, n_label: null })) },
  }) as never;
const swap = (t: string, a: string, b: string) => t.replace(a, '@@').replace(b, a).replace('@@', b);

describe('Fable r2 D1: arm binding reads standard result sentences', () => {
  const forms: Array<[string, string, string, string[]]> = [
    ['respectively', 'Local control at 2 years was 85% and 70% with SBRT and conventional RT, respectively (p=0.01).', '2-year local control was 85% with SBRT vs 70% with conventional RT.', ['Local control at 2 years was 85% and 70% with SBRT and conventional RT, respectively (p=0.01)']],
    ['respectively, arms first', 'In the SBRT and conventional RT groups, 2-year local control was 85% and 70%, respectively.', '2-year local control was 85% with SBRT vs 70% with conventional RT.', ['In the SBRT and conventional RT groups, 2-year local control was 85% and 70%, respectively']],
    ['value (CI) in the A group', 'Two-year local control was 85% (95% CI, 80 to 90) in the SBRT group and 70% (95% CI, 64 to 76) in the conventional RT group.', 'Local control was 85% with SBRT vs 70% with conventional RT.', ['Two-year local control was 85% (95% CI, 80 to 90) in the SBRT group and 70% (95% CI, 64 to 76) in the conventional RT group']],
    ['x% vs y% (A vs B)', '2-year local control 85% vs 70% (SBRT vs conventional RT; p=0.01).', '2-year local control was 85% with SBRT vs 70% with conventional RT.', ['2-year local control 85% vs 70% (SBRT vs conventional RT; p=0.01)']],
    ['table row under an arm header', 'Outcome SBRT Conventional RT\n2-year local control (%) 85 70', '2-year local control was 85% with SBRT vs 70% with conventional RT.', ['Outcome SBRT Conventional RT', '2-year local control (%) 85 70']],
    ['median months', 'Median OS was 14.2 months (95% CI 12.1-16.0) with SBRT and 9.8 months (95% CI 8.0-11.9) with conventional RT.', 'Median OS was 14.2 months with SBRT vs 9.8 months with conventional RT.', ['Median OS was 14.2 months (95% CI 12.1-16.0) with SBRT and 9.8 months (95% CI 8.0-11.9) with conventional RT']],
  ];
  for (const [name, src, text, quotes] of forms) {
    it(`${name}: kept as written, refused when swapped`, () => {
      expect(groundedFailure({ text, quotes }, opts(src))).toBeNull();
      const swapped = name === 'median months' ? swap(text, '14.2', '9.8') : swap(text, '85', '70');
      expect(groundedFailure({ text: swapped, quotes }, opts(src))).not.toBeNull();
    });
  }

  it('a quote split at a PDF line break binds through its source sentence (HyTEC liver)', () => {
    const src =
      'The 1-, 2-, and 3-year actuarial local control rates after SBRT for primary liver tumors (n = 431) were\n93%, 89%, and 86%, respectively. Lower 1- (90%), 2- (79%), and 3-year (76%) actuarial local\ncontrol rates were observed for liver metastases (n = 290, log-rank P = .011).';
    const arms = [{ name: 'Primary liver tumors' }, { name: 'Liver metastases' }];
    const quotes = ['93%, 89%, and 86%, respectively', 'Lower 1- (90%), 2- (79%), and 3-year (76%) actuarial local', 'control rates were observed for liver metastases'];
    expect(groundedFailure({ text: '2-year local control was 89% for primary liver tumors vs 79% for liver metastases.', quotes }, opts(src, arms))).toBeNull();
    expect(groundedFailure({ text: '2-year local control was 79% for primary liver tumors vs 89% for liver metastases.', quotes }, opts(src, arms))).not.toBeNull();
  });

  it('an arm name wrapped at a hyphen is still found (SENOMAC)', () => {
    const src = 'The estimated 5-year overall survival was 92.9% (95% confidence interval\n[CI], 91.0 to 94.9) in the sentinel-node biopsy–\nonly group and 92.0% (95% CI, 89.9 to 94.1) in\nthe dissection group.';
    const arms = [{ name: 'Sentinel-node biopsy only', aliases: ['sentinel-node biopsy-only group'] }, { name: 'Dissection', aliases: ['dissection group'] }];
    const quotes = ['The estimated 5-year overall survival was 92.9% (95% confidence interval [CI], 91.0 to 94.9) in the sentinel-node biopsy', '92.0% (95% CI, 89.9 to 94.1) in the dissection group'];
    expect(groundedFailure({ text: '5-yr OS was 92.9% with Sentinel-node biopsy only vs 92.0% with Dissection.', quotes }, opts(src, arms))).toBeNull();
    expect(groundedFailure({ text: '5-yr OS was 92.0% with Sentinel-node biopsy only vs 92.9% with Dissection.', quotes }, opts(src, arms))).not.toBeNull();
  });

  it('a quote naming one arm binds its values; a comparison sentence does not', () => {
    const src = 'Of 28 patients in the GKRS group without vertigo, 1/28 (3.6%) developed new vertigo. In the LINAC group, 2/31 (6.5%) developed new vertigo. SBRT improved OS from 40% to 60%.';
    const arms = [{ name: 'GKRS' }, { name: 'LINAC' }];
    const quotes = ['28 patients in the GKRS group without vertigo, 1/28 (3.6%) developed new vertigo', 'In the LINAC group, 2/31 (6.5%) developed new vertigo'];
    expect(groundedFailure({ text: 'New vertigo: 3.6% with GKRS vs 6.5% with LINAC.', quotes }, opts(src, arms))).toBeNull();
    expect(groundedFailure({ text: 'New vertigo: 6.5% with GKRS vs 3.6% with LINAC.', quotes }, opts(src, arms))).not.toBeNull();
    // "from 40% to 60%" names one arm but compares: 40 is not SBRT's.
    expect(armFailure('OS 40% with SBRT', ['SBRT improved OS from 40% to 60%'], A2, true, makeGroundCtx(src))).not.toBeNull();
  });

  it('bare number quotes still cannot bind arms (Codex 2)', () => {
    const src = 'Overall survival was 60% with SBRT and 40% with conventional RT.';
    expect(groundedFailure({ text: 'OS 40% with SBRT vs 60% with conventional RT', quotes: ['60%', '40%'] }, opts(src))).not.toBeNull();
  });

  it('"PORT ± HT" names both arms: a total beside it is no arm\'s (POSEIDON)', () => {
    const src = 'Complete AFC and PSA data were available for 4781 patients from five randomised phase 3 trials.';
    const arms = [{ name: 'PORT + HT' }, { name: 'PORT alone', aliases: ['PORT'] }];
    expect(armFailure('PORT ± HT trials: 4781 patients, 5 trials', ['Complete AFC and PSA data were available for 4781'], arms, true, makeGroundCtx(src))).toBeNull();
    expect(armFailure('4781 patients with PORT alone', ['Complete AFC and PSA data were available for 4781'], arms, true, makeGroundCtx(src))).not.toBeNull();
  });
});

describe('Fable r2 D2: volume units', () => {
  it('cm3 on the card matches cm3 or cc in the quote; cm does not', () => {
    expect(unitFailure('median GTV was 1.78 cm3', ['median GTV 1.78 cm3'])).toBeNull();
    expect(unitFailure('10 cm³', ['10 cc'])).toBeNull();
    expect(unitFailure('1.78 cm', ['1.78 cm3'])).not.toBeNull();
  });
});

describe('Fable r2 D3: arms head', () => {
  const arm = (name: string, n: number, label: string | null = null) => ({ name, regimen: null, n: { text: String(n), quotes: [] }, n_label: label }) as never;
  it('a randomised total over arms that sum to it passes; "to each" still needs equal arms', () => {
    const src = '86 patients were randomised (42 TOS, 44 DO-IMRT).';
    const ctx = makeGroundCtx(src);
    expect(armsHeadFailure({ text: '86 randomised', quotes: ['86 patients were randomised'] }, [arm('TOS', 42), arm('DO-IMRT', 44)], ctx)).toBeNull();
    expect(armsHeadFailure({ text: '86 randomised to each', quotes: ['86 patients were randomised'] }, [arm('TOS', 42), arm('DO-IMRT', 44)], ctx)).toMatch(/without an "analysed" label/);
  });
  it('"in the per-protocol population" is a counting phrase', () => {
    const ctx = makeGroundCtx('2540 patients in the per-protocol population');
    expect(armsHeadFailure({ text: '2540 in the per-protocol population', quotes: ['2540 patients in the per-protocol population'] }, [], ctx)).toBeNull();
  });
});

describe('Fable r2 D8: endpoint and timepoint labels', () => {
  it('"2-year" is in "1-, 2-, and 3-year"; "4-year" is not', () => {
    const src = 'The 1-, 2-, and 3-year local control rates were 93%, 89%, and 86%, respectively.';
    const ctx = makeGroundCtx(src);
    expect(labelFailure('2-year local control 89%', ['93%, 89%, and 86%, respectively'], ctx)).toBeNull();
    expect(labelFailure('4-year local control 89%', ['93%, 89%, and 86%, respectively'], ctx)).not.toBeNull();
  });
  it('"Median 9.14 years" is in "9.14 (IQR 9.04-9.20) years"', () => {
    const src = 'After a median follow-up of 9.14 (IQR 9.04-9.20) years, 1000 events occurred.';
    expect(labelFailure('Median 9.14 years', ['median follow-up of 9.14 (IQR 9.04-9.20) years'], makeGroundCtx(src))).toBeNull();
    expect(labelFailure('Median 9.14 months', ['median follow-up of 9.14 (IQR 9.04-9.20) years'], makeGroundCtx(src))).not.toBeNull();
  });
  it('RFS matches the paper\'s "recurrence or death"; OS does not', () => {
    const src = 'Mastectomy: hazard ratio for recurrence or death 0.79 (95% CI, 0.52 to 1.21).';
    const ctx = makeGroundCtx(src);
    expect(labelFailure('Mastectomy subgroup RFS: HR 0.79', ['hazard ratio for recurrence or death 0.79 (95% CI, 0.52 to 1.21)'], ctx)).toBeNull();
    expect(labelFailure('Mastectomy subgroup OS: HR 0.79', ['hazard ratio for recurrence or death 0.79 (95% CI, 0.52 to 1.21)'], ctx)).not.toBeNull();
  });
});

describe('Fable r2 C2.9: a non-significant ratio is not a gain', () => {
  const src = 'Overall survival with SBRT vs observation: HR 0.85 (95% CI 0.70-1.03), p=0.09. OS 0.85 (0.70-1.03). Local failure HR 0.50 (95% CI 0.30-0.80), p=0.004.';
  const o = { ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: null } as never;
  it('"longer", "higher" and a bare table cell are refused; a significant reduction is kept', () => {
    expect(groundedFailure({ text: 'Overall survival was longer with SBRT (HR 0.85, 95% CI 0.70-1.03).', quotes: ['Overall survival with SBRT vs observation: HR 0.85 (95% CI 0.70-1.03), p=0.09'] }, o)).toMatch(/non-significant/);
    expect(groundedFailure({ text: 'SBRT improved OS (0.85, 0.70-1.03).', quotes: ['OS 0.85 (0.70-1.03)'] }, o)).toMatch(/non-significant/);
    expect(groundedFailure({ text: 'SBRT reduced local failure (HR 0.50, 95% CI 0.30-0.80).', quotes: ['Local failure HR 0.50 (95% CI 0.30-0.80), p=0.004'] }, o)).toBeNull();
  });
});

import { sourceStatesPrimary, primaryStatMismatch } from '../src/lib/primary-claim.ts';
import { groundCardBrief, type CardBrief } from '../src/lib/card-brief.ts';

describe('Fable r2 D4: the primary endpoint', () => {
  it('a slide list states the primary; a tumour heading does not', () => {
    expect(sourceStatesPrimary('Endpoints\nPrimary\n• Intracranial PFS\nSecondary\n• OS')).toBe(true);
    expect(sourceStatesPrimary('Site of\nprimary\nlung 40%')).toBe(false);
    expect(sourceStatesPrimary('Primary\nTumour size 3 cm')).toBe(false);
  });
  it('the headline statistic sits under its own endpoint (Wait or Treat)', () => {
    const src = 'Intracranial PFS\nUpfront RT 18.2 months vs 14.8 months\nHR 0.82 (0.61-1.10)\n␞\nCumulative incidence of intracranial progression\nUpfront RT 21.7% Delayed RT 50%\n0.35 (0.21, 0.59)';
    expect(primaryStatMismatch({ name: 'Intracranial PFS', stat_value: 'Sub-HR 0.35' }, src)).toMatch(/another endpoint/);
    expect(primaryStatMismatch({ name: 'Intracranial PFS', stat_value: 'HR 0.82' }, src)).toBeNull();
    // A KM axis printing generic "Progression-free survival" for rPFS agrees.
    expect(primaryStatMismatch({ name: 'radiographic progression-free survival', stat_value: 'HR 0.48' }, 'Progression-free Survival (95% CI)\nHR 0.48')).toBeNull();
  });
  it('the Result line leads with the primary endpoint', () => {
    const src = 'Endpoints\nPrimary\n• Intracranial PFS\nThe 2-year intracranial progression was 21.7% with Upfront RT vs 50% with Delayed RT. Median intracranial PFS was 18.2 months with Upfront RT vs 14.8 months with Delayed RT.';
    const o = { ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: { size: null, arms: [{ name: 'Upfront RT', aliases: [], regimen: null, n: null, n_label: null }, { name: 'Delayed RT', aliases: [], regimen: null, n: null, n_label: null }] } } as never;
    const b = (text: string, quotes: string[]) => ({ card_kind: 'trial', question: null, who: null, fits: [], not_for: [], not_yet: [], chart: { kind: 'abstain', reason: 'x' }, share_line: { text, quotes }, folds: { more: [], sure: [], compare: [], methods: [] } }) as unknown as CardBrief;
    expect(groundCardBrief(b('2-yr intracranial progression was 21.7% with Upfront RT vs 50% with Delayed RT.', ['The 2-year intracranial progression was 21.7% with Upfront RT vs 50% with Delayed RT']), o).brief?.share_line ?? null).toBeNull();
    expect(groundCardBrief(b('Median intracranial PFS was 18.2 months with Upfront RT vs 14.8 months with Delayed RT.', ['Median intracranial PFS was 18.2 months with Upfront RT vs 14.8 months with Delayed RT']), o).brief?.share_line).not.toBeNull();
  });
});

import { exclusionFailure } from '../src/lib/card-brief.ts';
import { checkMethodology } from '../src/lib/evidence-caps.ts';

describe('Fable r2 D6: guideline scope, contraindications, Not yet wording, patient history', () => {
  const o = (src: string) => ({ ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: null, sourceBasis: 'full_text' }) as never;
  const bladder = 'This guideline is not intended to address surgical management of MIBC, specific details regarding systemic therapy, or bladder preservation techniques that do not include RT. The key outcomes of interest are oncologic results.';
  it('a scope head governs its list; an included item is not excluded', () => {
    expect(exclusionFailure('not_for', { text: 'Surgical management of MIBC', anchor: { kind: 'scope', span: 'This guideline is not intended to address surgical management of MIBC' } }, o(bladder))).toBeNull();
    expect(exclusionFailure('not_for', { text: 'Bladder preservation techniques without RT', anchor: { kind: 'scope', span: 'bladder preservation techniques that do not include RT' } }, o(bladder))).toBeNull();
    const incl = 'This guideline is not intended to address surgery. It includes patients receiving trimodality therapy.';
    expect(exclusionFailure('not_for', { text: 'Trimodality therapy', anchor: { kind: 'scope', span: 'It includes patients receiving trimodality therapy' } }, o(incl))).not.toBeNull();
  });
  it('contraindication and "not routinely recommended" state an exclusion', () => {
    const src = 'A relative contraindication for primary prostate SBRT includes active inflammatory bowel disease. SBRT is not routinely recommended for patients with the need of a pelvic nodal irradiation.';
    expect(exclusionFailure('not_for', { text: 'Active inflammatory bowel disease', anchor: { kind: 'quote', span: 'A relative contraindication for primary prostate SBRT includes active inflammatory bowel disease' } }, o(src))).toBeNull();
    expect(exclusionFailure('not_for', { text: 'Pts who need pelvic nodal irradiation', anchor: { kind: 'quote', span: 'SBRT is not routinely recommended for patients with the need of a pelvic nodal irradiation' } }, o(src))).toBeNull();
    expect(exclusionFailure('not_for', { text: 'Pelvic nodal irradiation', anchor: { kind: 'quote', span: 'SBRT is recommended for patients with the need of a pelvic nodal irradiation' } }, o('SBRT is recommended for patients with the need of a pelvic nodal irradiation.'))).not.toBeNull();
  });
  it('Not yet: "has yet to be", "remains to be", "there are no ... data"; a mature item is not', () => {
    const src = 'Its impact on clinical outcomes has yet to be shown. The clinical benefit of adaptive RT remains to be proven. There are no comparative prospective data using chemo-IO with TMT. Overall survival was mature.';
    expect(exclusionFailure('not_yet', { text: 'Clinical outcomes of motion tracking', anchor: { kind: 'quote', span: 'Its impact on clinical outcomes has yet to be shown' } }, o(src))).toBeNull();
    expect(exclusionFailure('not_yet', { text: 'Clinical benefit of adaptive RT', anchor: { kind: 'quote', span: 'The clinical benefit of adaptive RT remains to be proven' } }, o(src))).toBeNull();
    expect(exclusionFailure('not_yet', { text: 'Comparative prospective data on chemo-IO with TMT', anchor: { kind: 'quote', span: 'There are no comparative prospective data using chemo-IO with TMT' } }, o(src))).toBeNull();
    expect(exclusionFailure('not_yet', { text: 'Overall survival', anchor: { kind: 'quote', span: 'Overall survival was mature' } }, o(src))).not.toBeNull();
  });
  it('a patient history with an endpoint word is a patient exclusion; a bare endpoint is not', () => {
    const src = 'Patients with inadequate organ function were excluded. Patients with local recurrence after prior RT were excluded. Biochemical failure was excluded from the analysis.';
    expect(exclusionFailure('not_for', { text: 'Inadequate organ function', anchor: { kind: 'quote', span: 'Patients with inadequate organ function were excluded' } }, o(src))).toBeNull();
    expect(exclusionFailure('not_for', { text: 'Local recurrence after prior RT', anchor: { kind: 'quote', span: 'Patients with local recurrence after prior RT were excluded' } }, o(src))).toBeNull();
    expect(exclusionFailure('not_for', { text: 'Biochemical failure', anchor: { kind: 'quote', span: 'Biochemical failure was excluded from the analysis' } }, o(src))).toMatch(/endpoint/);
  });
});

describe('Fable r2 C1.5: slide OCR design statements', () => {
  it('"Phase-Ill Randomized" is phase 3; a prior trial is not', () => {
    expect(checkMethodology('phase-3-rct', 'Results of a Phase-Ill Randomized Controlled\nTrial', '').methodology).toBe('phase-3-rct');
    expect(checkMethodology('phase-3-rct', 'Unlike the prior randomized phase 3 trial, this study was a retrospective case series.', '').methodology).toBeNull();
  });
});

import { attributionCheck } from '../src/lib/prose-gate.ts';

describe('Fable r2 D7: attribution only for trial names', () => {
  const src = 'Our trial: sub-HR 0.35 for intracranial progression. Ir-192 delivered 52 Gy. Stage I-III disease. HA-WBRT 30 Gy in 10 fractions. DS-GPA 2.5. SABR-COMET reported HR 0.57.';
  const c = attributionCheck(src, ['WAIT-OR-TREAT', 'PPN-SBRT']);
  it('statistics, isotopes, stages, techniques, scales and arm names are not trials', () => {
    for (const s of ['Sub-HR 0.35 for intracranial progression.', 'Ir-192 delivered 52 Gy.', 'Stage I-III disease in 40%.', 'HA-WBRT gave 30 Gy in 10 fractions.', 'DS-GPA was 2.5.', 'PPN-SBRT gave 52 Gy.', 'Fine-Gray sub-HR 0.35.']) expect(c(s)).toBeNull();
  });
  it('a trial named with a number it does not own is refused; its own number is kept', () => {
    expect(c('SABR-COMET reported HR 0.35.')).toMatch(/SABR-COMET/);
    expect(c('ORIOLE-II showed a benefit.')).toMatch(/ORIOLE-II/);
    expect(c('SABR-COMET reported HR 0.57.')).toBeNull();
  });
});

import { gateStudyProse, questionCheck } from '../src/lib/prose-gate.ts';
import { sourceNumberCheck } from '../src/lib/llm-pipeline.ts';

describe('Fable r2 D8: open questions and spelled numbers', () => {
  const check = sourceNumberCheck([{ id: 1, author: null, text: 'Patients received 36.25 Gy in five fractions.' } as never]);
  it('a question about a time is kept; a question asserting an unsourced number is not', () => {
    const s = { name: 'X', tldr: 'X.', open_questions: ['Does local control hold at 10 years?', 'Will the HR of 0.52 hold?', 'Is 36.25 Gy enough?'] } as never as { open_questions: string[] };
    gateStudyProse(s as never, check);
    expect(s.open_questions).toEqual(['Does local control hold at 10 years?', 'Is 36.25 Gy enough?']);
    expect(questionCheck(check)('Local control at 10 years was 90%.')).not.toBeNull();
  });
  it('"5 fractions" in prose is vouched for by "five fractions"', () => {
    expect(check('SBRT was given in 5 fractions.')).toBeNull();
    expect(check('SBRT was given in 7 fractions.')).not.toBeNull();
  });
  it('Codex r4: bracket/colon statistics, ± estimates, claimed durations in questions', async () => {
    const { attributionCheck, questionCheck } = await import('../src/lib/prose-gate.ts');
    const { armFailure } = await import('../src/lib/meaning-gate.ts');
    const c = attributionCheck('Our trial reported HR 0.35. SABR-COMET reported HR 0.57.', ['Our trial']);
    expect(c('SABR-COMET reported a benefit (HR 0.35).')).not.toBeNull();
    expect(c('SABR-COMET reported: HR 0.35.')).not.toBeNull();
    expect(c('SABR-COMET reported a benefit (HR 0.57).')).toBeNull();
    const arms = [{ name: 'SBRT' }, { name: 'conventional RT' }];
    const q = ['OS was 20 ± 2 months with SBRT and 10 ± 3 months with conventional RT'];
    expect(armFailure('OS 10 ± 3 months with SBRT vs 20 ± 2 months with conventional RT', q, arms)).not.toBeNull();
    expect(armFailure('OS 20 ± 2 months with SBRT vs 10 ± 3 months with conventional RT', q, arms)).toBeNull();
    const base = (t: string) => (/\b50\b/.test(t) ? '50 is not in the sources' : null);
    expect(questionCheck(base)('Will the median OS of 50 months hold with longer follow-up?')).not.toBeNull();
    expect(questionCheck(base)('Does local control hold at 50 months?')).toBeNull();
  });
  it('Opus r4: a trial clause runs past "and" and commas to the next trial name', async () => {
    const { attributionCheck } = await import('../src/lib/prose-gate.ts');
    // The source calls SABR-COMET a trial, so the gate treats the name as one.
    const c = attributionCheck('ORIOLE-X reported HR 0.35. The SABR-COMET trial reported HR 0.57.', ['ORIOLE-X']);
    // P1: another trial's number reached through "and" or a comma is refused
    expect(c('SABR-COMET improved OS and PFS (HR 0.35).')).toMatch(/SABR-COMET/);
    expect(c('SABR-COMET improved OS, with HR 0.35.')).toMatch(/SABR-COMET/);
    // P2: each trial keeps its own number when both are named in one sentence
    expect(c('Prior data agree (SABR-COMET HR 0.57, ORIOLE-X HR 0.35).')).toBeNull();
    expect(c('ORIOLE-X: HR 0.35 vs SABR-COMET HR 0.57.')).toBeNull();
    expect(c('Unlike SABR-COMET, ORIOLE-X reported HR 0.35.')).toBeNull();
  });
  it('Opus r4: a question may ask about a time, not claim a result', async () => {
    const { questionCheck } = await import('../src/lib/prose-gate.ts');
    const base = (t: string) => (/\b(?:50|18|6)\b/.test(t) ? 'a number is not in the sources' : null);
    const q = questionCheck(base);
    expect(q('Did median OS improve to 50 months?')).not.toBeNull();
    expect(q('Should ADT continue for 18 months?')).toBeNull();
    expect(q('Is 6 months of ADT enough?')).toBeNull();
    expect(q('Does the benefit hold beyond 50 months?')).toBeNull();
  });
  it('Opus r4: "±" names both arms only when both sides are arms', async () => {
    const { armFailure } = await import('../src/lib/meaning-gate.ts');
    const arms = [{ name: 'SBRT' }, { name: 'conventional RT' }];
    const q = ['OS was 20 months with SBRT and 10 months with conventional RT'];
    expect(armFailure('OS was 10 months with SBRT ± boost', q, arms)).not.toBeNull();
    expect(armFailure('OS was 20 months with SBRT ± boost', q, arms)).toBeNull();
    const adt = [{ name: 'RT alone' }, { name: 'RT plus ADT' }];
    const qa = ['10-year OS was 80% with RT alone and 82% with RT plus ADT'];
    expect(armFailure('RT with or without 6 months of ADT: 10-year OS was 80% vs 82%', qa, adt)).toBeNull();
    expect(armFailure('10-year OS was 82% with RT alone and 80% with RT plus ADT', qa, adt)).not.toBeNull();
  });
  it('Codex r4: a filed PDF missing from every root is reported, and the DB checkout is searched', async () => {
    const { filedPdfMismatch, findFiledPdf } = await import('../src/lib/pdf-identity.ts');
    expect(filedPdfMismatch({ title: 'X', pdf_path: 'data/obsidian/papers/none.pdf' }, ['/nonexistent-a', '/nonexistent-b'])).toBeNull();
    expect(findFiledPdf('package.json', ['/nonexistent-a', process.cwd()])).toMatch(/package\.json$/);
    expect(findFiledPdf('none.pdf', ['/nonexistent-a', process.cwd()])).toBeNull();
  });
});

describe('eval6: arm binding false rejects (SENOMAC, LBA8005, NRG-GY020)', () => {
  const run = (text: string, quotes: string[], arms: Array<{ name: string }>) => armFailure(text, quotes, arms, true, makeGroundCtx(quotes.join('\n')));
  it('an arm name broken at a dash in the PDF still binds; a swap is refused', () => {
    const arms = [{ name: 'Sentinel-node biopsy only' }, { name: 'Dissection' }];
    const q = ['The estimated 5-year overall survival was 92.9% (95% confidence interval [CI], 91.0 to 94.9) in the sentinel-node biopsy– only group', '92.0% (95% CI, 89.9 to 94.1) in the dissection group'];
    expect(run('5-yr OS was 92.9% with sentinel-node biopsy only vs 92.0% with dissection.', q, arms)).toBeNull();
    expect(run('5-yr OS was 92.0% with sentinel-node biopsy only vs 92.9% with dissection.', q, arms)).not.toBeNull();
  });
  it('a shorter arm name inside a longer one is the longer arm; HR, CI and p are the comparison\'s', () => {
    const arms = [{ name: 'Chemoimmunotherapy plus TRT' }, { name: 'Chemoimmunotherapy' }];
    const q = ['HR 1.14, 95% CI 0.84 - 1.56, p=0.40', 'Chemoimmunotherapy plus TRT 10.0 months 8.3 - 11.7', 'Chemoimmunotherapy\n11.8 months 10.0 - 13.6'];
    expect(run('Median OS 10.0 months with Chemoimmunotherapy plus TRT vs 11.8 months with Chemoimmunotherapy (HR 1.14, p=0.40).', q, arms)).toBeNull();
    expect(run('Median OS 11.8 months with Chemoimmunotherapy plus TRT vs 10.0 months with Chemoimmunotherapy.', q, arms)).not.toBeNull();
  });
  it('"RT alone" is "RT" in the source; "6 or 12" is still read', () => {
    const arms = [{ name: 'RT+pembro' }, { name: 'RT alone' }];
    const q = ['RFS3 was 73% for RT vs 70% for RT+pembro', 'p=0.68'];
    expect(run('RFS at 3 years was 70% with RT+pembro vs 73% with RT alone (p=0.68).', q, arms)).toBeNull();
    expect(run('RFS at 3 years was 73% with RT+pembro vs 70% with RT alone (p=0.68).', q, arms)).not.toBeNull();
    expect(run('Grade 2 toxicity 12% with RT alone or 6% with RT+pembro', ['grade 2 toxicity was 6% for RT and 12% for RT+pembro'], arms)).not.toBeNull();
  });
});
