// r18 review of 67712ff..55f5f62: each finding both ways, production (strict) mode.
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
type Arm = { name: string; aliases?: string[] };
const run = (card: string, quotes: string[], arms: Arm[], src?: string) => armFailure(card, quotes, arms, true, makeGroundCtx(src ?? quotes.join('\n')), true);
const SO: Arm[] = [{ name: 'SBRT' }, { name: 'Observation' }];
const DURVA: Arm[] = [{ name: 'Durvalumab' }, { name: 'Placebo' }];
const A3: Arm[] = [{ name: 'SBRT' }, { name: 'MH-IMRT' }, { name: 'CF-IMRT' }];

describe('r18 F1: an arm list over a pooled population or a noun pair is no order', () => {
  it('refuses', () => {
    expect(run('Toxicity was 60% with SBRT vs 40% with observation.', ['In both the SBRT and observation arms, acute and late toxicity were 60% and 40%'], SO)).not.toBeNull();
    expect(run('PFS was 40% with observation.', ['In the SBRT and observation arms combined, PFS and OS were 60% and 40%'], SO)).not.toBeNull();
  });
  it('keeps', () => expect(run('2-year PFS was 60% with SBRT and 40% with observation.', ['In the SBRT and observation arms, 2-year PFS was 60% and 40%.'], SO)).toBeNull());
});
describe('r18 F2: an order header does not override arms named after it', () => {
  const q = ['In the randomised comparison (SBRT vs observation), PFS was 40% vs 60% in the observation and SBRT arms, respectively'];
  it('refuses', () => {
    expect(run('PFS was 40% with SBRT vs 60% with observation.', q, SO)).not.toBeNull();
    expect(run('PFS was 40% with SBRT.', ['PFS (SBRT vs observation) was 40% with observation vs 60% with SBRT'], SO)).not.toBeNull();
  });
  it('keeps', () => expect(run('PFS was 40% with observation vs 60% with SBRT.', q, SO)).toBeNull());
});
describe('r18 F3: crossover at failure / of disease / during follow-up', () => {
  for (const q of ['Patients in the observation arm who received SBRT at failure had a local control rate of 80%', 'Patients in the observation arm who received SBRT at progression of disease had a local control rate of 80%', 'Patients in the observation arm treated with SBRT at progression during follow-up had local control of 80%'])
    it(`refuses from "${q.slice(40, 90)}"`, () => expect(run('Local control was 80% with SBRT.', [q], SO)).not.toBeNull());
});
describe('r18 F4: a hyphenated other arm that labels no value keeps the sentence unread', () => {
  it('refuses', () => {
    expect(run('Local control was 85% with SBRT.', ['Local control was 85% with SBRT as salvage in observation-arm patients'], SO)).not.toBeNull();
    expect(run('PFS was 40% with SBRT.', ['Observation-arm PFS was 40% with SBRT given at progression'], SO)).not.toBeNull();
  });
});
describe('r18 F5: a value run and a list with commas', () => {
  it('refuses', () => {
    expect(run('Grade 2+ GU toxicity was 5% with SBRT.', ['Grade 2+ GU toxicity was 12%, 9%, and 5% in the SBRT, MH-IMRT, and CF-IMRT arms'], A3)).not.toBeNull();
    expect(run('2-year PFS was 40% with SBRT.', ['2-year PFS was 60% and 40% in the SBRT, and observation arms'], SO)).not.toBeNull();
  });
  it('keeps', () => expect(run('Grade 2+ GU toxicity was 12% with SBRT vs 5% with CF-IMRT.', ['Grade 2+ GU toxicity was 12%, 9%, and 5% in the SBRT, MH-IMRT, and CF-IMRT arms'], A3)).toBeNull());
});
describe('r18 F6: true cards r16/r17 withheld', () => {
  it('"60% with SBRT compared with observation"', () => {
    expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS improved to 60% with SBRT compared with observation (HR 0.52; P = .01)'], SO)).toBeNull();
    expect(run('Median OS was 47.5 months with durvalumab.', ['Median OS was 47.5 months with durvalumab versus placebo'], DURVA)).toBeNull();
    expect(run('2-year PFS was 60% with observation.', ['2-year PFS improved to 60% with SBRT compared with observation (HR 0.52; P = .01)'], SO)).not.toBeNull();
  });
  it('an absolute difference that names its arm', () => {
    expect(run('Durvalumab improved 3-year OS by an absolute 9.5%.', ['Durvalumab improved 3-year OS (absolute difference, 9.5%)'], DURVA)).toBeNull();
    expect(run('SBRT improved 2-year PFS by 20%.', ['The absolute benefit of SBRT in 2-year PFS was 20%'], SO)).toBeNull();
    expect(run('Observation improved 2-year PFS by 20%.', ['The absolute benefit of SBRT in 2-year PFS was 20%'], SO)).not.toBeNull();
  });
  it('a card value beside both arms (corpus: TOS/DO-IMRT, IMPT/IMRT)', () => {
    expect(run('Grade 3 or higher treatment-related AEs: 21% in each arm, TOS and DO-IMRT.', ['Grade >=3 treatment-related AEs: 21% each'], [{ name: 'TOS' }, { name: 'DO-IMRT' }])).toBeNull();
    expect(run('With IMPT and IMRT, HR-QoL fell at end of treatment, recovered, and mostly stabilised from 12 months.', ['HR-QoL scores decline at the end of treatment with subsequent recovery; most stabilise from 12 months'], [{ name: 'IMPT' }, { name: 'IMRT' }])).toBeNull();
    expect(run('Toxicity was 21% with SBRT and observation.', ['Toxicity was 21% with SBRT'], SO)).not.toBeNull();
  });
});

describe('r18 F1 scope: a noun pair counts only on the values\' own line', () => {
  const OPTI: Arm[] = [{ name: 'Sac-TMT + Pembro', aliases: ['sac-TMT + pembro', 'Sac-TMT+Pembro'] }, { name: 'Pembro', aliases: ['Pembrolizumab', 'pembro'] }];
  const post = 'OptiTROP-Lung05: 1L Sac-TMT + Pembro vs Pembro in PD-L1+ NSCLC\n✅mPFS NR vs 5.7m (HR 0.35)\n✅ORR 70.2% vs 42.0%\n✅OS HR 0.55 (95%CI 0.36-0.85, immature)';
  it('a title "A vs B" over a line "ORR x% vs y%" keeps its order (OptiTROP-Lung05 post)', () => {
    expect(run('Per the post, ORR was 70.2% with Sac-TMT + Pembro vs 42.0% with Pembro.', ['ORR 70.2% vs 42.0%'], OPTI, post)).toBeNull();
    expect(run('Per the post, ORR was 42.0% with Sac-TMT + Pembro vs 70.2% with Pembro.', ['ORR 70.2% vs 42.0%'], OPTI, post)).not.toBeNull();
  });
});

describe('r18b (Codex review of the r18 fixes)', () => {
  it('an overall rate does not vouch for "in each arm"; "21% each" does', () => {
    const src = 'Patients were randomized to SBRT or observation. Overall grade 3 toxicity was 21%.';
    expect(run('Grade 3 toxicity was 21% in each arm, SBRT and observation.', [src], SO, src)).not.toBeNull();
    const each = 'Grade 3 toxicity was 21% each with SBRT and observation.';
    expect(run('Grade 3 toxicity was 21% in each arm, SBRT and observation.', [each], SO, each)).toBeNull();
  });
  it('"grade 3 or higher" is one endpoint: the arm list keeps its order', () => {
    const q = ['In the SBRT and observation arms, grade 3 or higher toxicity was 60% and 40%.'];
    expect(run('Grade 3 or higher toxicity was 60% with SBRT and 40% with observation.', q, SO)).toBeNull();
    expect(run('Grade 3 or higher toxicity was 40% with SBRT and 60% with observation.', q, SO)).not.toBeNull();
    // A real endpoint pair on the values' line still reads nothing.
    expect(run('PFS was 60% with SBRT and 40% with observation.', ['In the SBRT and observation arms, PFS and OS were 60% and 40%.'], SO)).not.toBeNull();
  });
  it('a CI bracket before "in observation-arm patients" keeps the label', () => {
    const q = ['Toxicity was 60% with SBRT vs 40% (95% CI 30-50) in observation-arm patients.'];
    expect(run('Toxicity was 60% with SBRT.', q, SO)).toBeNull();
    expect(run('Toxicity was 40% with SBRT.', q, SO)).not.toBeNull();
  });
});

describe('r18b: "from N months"', () => {
  it('"from 12 months to 18 months" is still a value change, not a timepoint: the swap is refused', () => {
    const q = ['Median OS improved from 12 months with observation to 18 months with SBRT.'];
    expect(run('Median OS was 12 months with SBRT vs 18 months with observation.', q, SO)).not.toBeNull();
  });
  // Pre-existing (55f5f62 too): the true card on this from-to wording is refused
  // ("its quote gives it to observation"). Not this batch.
  it.todo('"from X with A to Y with B" keeps the true card');
});

describe('r18c (Codex review of the r18 batch)', () => {
  it('a pooled rate near "both arms" does not vouch for "in each arm"', () => {
    const q = 'Across both arms, overall toxicity was 21%.';
    expect(run('Toxicity was 21% in each arm, SBRT and observation.', [q], SO, `Patients received SBRT or observation. ${q}`)).not.toBeNull();
    expect(run('Toxicity was 21% in each arm, SBRT and observation.', ['Toxicity was 21% in both arms.'], SO)).toBeNull();
  });
  it('a decimal CI does not hide "to 18 months": the swapped card is refused', () => {
    const q = ['Median OS improved from 12 months (95% CI 10.5-13.5) with observation to 18 months with SBRT.'];
    expect(run('Median OS was 12 months with SBRT vs 18 months with observation.', q, SO)).not.toBeNull();
  });
  it('"grade 3 or 4" and "head and neck" are one endpoint', () => {
    expect(run('Grade 3 or 4 toxicity was 60% with SBRT and 40% with observation.', ['In the SBRT and observation arms, grade 3 or 4 toxicity was 60% and 40%.'], SO)).toBeNull();
    expect(run('Grade 3 or 4 toxicity was 40% with SBRT and 60% with observation.', ['In the SBRT and observation arms, grade 3 or 4 toxicity was 60% and 40%.'], SO)).not.toBeNull();
    expect(run('Head and neck toxicity was 60% with SBRT and 40% with observation.', ['In the SBRT and observation arms, head and neck toxicity was 60% and 40%.'], SO)).toBeNull();
    expect(run('Acute toxicity was 60% with SBRT.', ['In the SBRT and observation arms, acute and late toxicity were 60% and 40%.'], SO)).not.toBeNull();
  });
});
