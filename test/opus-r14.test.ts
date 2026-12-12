// Opus review r14 (2f836e6): arm-binding holes in the ordered-pair rules, the
// "respectively" list, the "A vs B" pair, the bare-pair weak reading and the
// production (non-strict) mode.
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';

type Arms = Array<{ name: string; aliases?: string[] }>;
// Both modes: strict (chart-repeat check) and non-strict (groundedFailure, the main card check).
const both = (text: string, quotes: string[], arms: Arms, src = quotes.join('\n')) =>
  [true, false].map((strict) => armFailure(text, quotes, arms, true, makeGroundCtx(src), strict));
const refused = (text: string, quotes: string[], arms: Arms, src?: string) => both(text, quotes, arms, src).forEach((r) => expect(r).not.toBeNull());
const passes = (text: string, quotes: string[], arms: Arms, src?: string) => both(text, quotes, arms, src).forEach((r) => expect(r).toBeNull());

const SO = [{ name: 'SBRT' }, { name: 'Observation' }];
const SABR = [{ name: 'SABR', aliases: ['stereotactic ablative radiation'] }, { name: 'Observation' }];
const PRIME = [{ name: 'Radiotherapy' }, { name: 'Endocrine therapy alone' }];
const DURVA = [{ name: 'Durvalumab' }, { name: 'Placebo' }];

describe('opus r14: rule (b) (one named arm) needs a sentence that leaves nothing else to compare', () => {
  it('an outside series, a time or a benchmark before the comma is not the other arm', () => {
    refused('Local control was 95% with SBRT vs 85% with observation.', ['Compared with prior surgical series, local control in the SBRT arm was excellent (95% vs 85%)'], SO);
    refused('PFS was 41% with SBRT vs 60% with observation.', ['At 5 versus 2 years, PFS in the SBRT arm fell (41% vs 60%)'], SO);
    refused('3-year OS was 57.0% with durvalumab vs 66.3% with placebo.', ['Relative to the PACIFIC benchmark, 3-year OS in the durvalumab arm was lower (57.0% vs 66.3%)'], DURVA);
  });
  it('a subgroup named before the arm is not the arm', () => {
    refused('Local control was 60% with SBRT vs 85% with observation.', ['Patients with treatment interruptions in the SBRT arm had worse local control (60% vs 85%)'], SO);
    refused('PFS was 58% with SBRT vs 60% with observation.', ['Patients aged ≥70 years in the SBRT arm had similar PFS (58% vs 60%)'], SO);
    refused('3-year OS was 78.2% with durvalumab vs 41.0% with placebo.', ['Responders in the durvalumab arm had longer 3-year OS (78.2% vs 41.0%)'], DURVA);
    refused('PFS was 40% with SBRT vs 60% with observation.', ['Patients deemed too frail for SBRT had worse PFS (40% vs 60%)'], SO);
  });
  it('a multiplier puts no order on the pair', () => {
    refused('Median PFS was 6.1 months with SBRT vs 12.4 months with observation.', ['SBRT doubled median PFS (6.1 months vs 12.4 months)'], SO);
  });
  it('"Compared with <not an arm>, the SBRT arm (x vs y)" is not read (as on ab79abb)', () => {
    refused('PFS at 2 years was 60% with SBRT vs 40% with observation.', ['Compared with surveillance, the SBRT arm had higher 2-year PFS (60% vs 40%)'], SO);
  });
  it('the corpus shapes still bind', () => {
    const bart = [{ name: 'Adjuvant radiotherapy', aliases: ['radiotherapy'] }, { name: 'Observation' }];
    passes('Grade 2 GI adverse events were 17.5% with radiotherapy vs 1.4% with observation.', ['Grade 2 gastrointestinal adverse events were higher in the radiotherapy arm (17.5% versus 1.4%)'], bart);
    const nrg = [{ name: 'SBRT' }, { name: 'MH-IMRT' }];
    passes('Grade 3+ GU toxicity was 2.5% with MH-IMRT vs 0.6% with SBRT.', ['treatment-related grade ≥3 genitourinary toxicities occurred more frequently in the MH-IMRT arm (2.5% vs. 0.6%, p=0.04)'], nrg);
    const sib = [{ name: 'SIB-CRT' }, { name: 'CRT' }];
    passes('9-year OS was 74.3% with SIB-CRT vs 48.9% with CRT.', ['the SIB-CRT group showed superior 9-year outcomes in the intention-to-treat (ITT) population: DFS (70.8% vs 47.4%; HR 0.46, P=0.013), OS (74.3% vs 48.9%; HR 0.43, P=0.008)'], sib);
    const tnt = [{ name: 'doublet-LC TNT' }, { name: 'nCRT' }];
    const q = ['grade ≥3 adverse events during the neoadjuvant phase were more frequent with doublet-LC TNT (27.59% v 8.56%; P < .001)'];
    passes('Grade 3 or higher AEs: 27.59% with doublet-LC TNT vs 8.56% with nCRT.', q, tnt);
    refused('Grade 3 or higher AEs: 8.56% with doublet-LC TNT vs 27.59% with nCRT.', q, tnt);
  });
});

describe('opus r14: E9 ("Compared with B, A ... (x vs y)") reads the text after the bracket', () => {
  it('an outside comparator after the bracket', () => {
    refused('3-year OS was 57.0% with durvalumab vs 66.3% with placebo.', ['Compared with placebo, durvalumab (57.0% vs 66.3%) fell short of the PACIFIC benchmark'], DURVA);
    passes('3-year OS was 57.0% with durvalumab vs 43.5% with placebo.', ['Compared with placebo, durvalumab improved 3-year OS (57.0% vs 43.5%)'], DURVA);
  });
});

describe('opus r14: a "respectively" list is read in its own sentence, in the order the values point to', () => {
  it('an earlier clause that names the arms in the other order does not set the order', () => {
    const q1 = ['Crossover from observation to SBRT was permitted; 2-year PFS was 60% and 40% with SBRT and observation, respectively'];
    passes('PFS at 2 years was 60% with SBRT vs 40% with observation.', q1, SO);
    refused('PFS at 2 years was 60% with observation vs 40% with SBRT.', q1, SO);
    const q2 = ['Of 54 patients (18 observation, 36 SABR), progression at 6 months occurred in 19% and 61% of patients in the SABR and observation arms, respectively'];
    passes('Progression at 6 months was 19% with SABR vs 61% with observation.', q2, SABR);
    refused('Progression at 6 months was 19% with observation vs 61% with SABR.', q2, SABR);
    const q3 = ['Patients in the placebo arm could not cross over to durvalumab. OS at 3 years was 57.0% and 43.5% with durvalumab and placebo, respectively.'];
    passes('3-year OS was 57.0% with durvalumab vs 43.5% with placebo.', q3, DURVA);
    refused('3-year OS was 57.0% with placebo vs 43.5% with durvalumab.', q3, DURVA);
  });
  it('one arm named, negated: "did and did not receive SBRT, respectively"', () => {
    refused('PFS at 2 years was 40% with SBRT.', ['2-year PFS was 60% and 40% in patients who did and did not receive SBRT, respectively'], SO);
  });
});

describe('opus r14: the "A vs B" pair rule', () => {
  it('a tail that names an arm again, or crosses a sentence end, is not the pair\'s', () => {
    refused('Progression at 6 months was 19% with observation vs 61% with SABR.', ['Observation vs SABR: progression at 6 months was lower with SABR (19% vs 61%)'], SABR);
    const q = ['ORIOLE, observation vs SABR. Progression at 6 months was lower in the SABR arm (19% vs 61%)'];
    refused('Progression at 6 months was 19% with observation vs 61% with SABR.', q, SABR);
    passes('Progression at 6 months was 19% with SABR vs 61% with observation.', q, SABR);
  });
  it('a refused tail binds nothing in the production (non-strict) check either', () => {
    refused('PFS was 60% with observation.', ['SBRT vs observation: PFS was higher in HPV-positive than HPV-negative patients (60% vs 40%)'], SO);
  });
});

describe('opus r14: a bare pair in other spellings, and a negated arm', () => {
  it('"(x v y)", "(x compared with y)" and an unbracketed "x vs y" give x to no arm', () => {
    refused('IBTR at 5 years was 4.1% with radiotherapy.', ['Omission of radiotherapy increased ipsilateral breast tumour recurrence (4.1% v 1.3%)'], PRIME);
    refused('IBTR at 5 years was 4.1% with radiotherapy.', ['Omission of radiotherapy increased 5-year IBTR (4.1% compared with 1.3%)'], PRIME);
    refused('IBTR at 5 years was 4.1% with radiotherapy.', ['Omission of radiotherapy increased 5-year IBTR: 4.1% vs 1.3%'], PRIME);
    refused('PFS at 2 years was 60% with observation.', ['SBRT vs observation: 2-year PFS 60% vs 40%'], SO);
    const q = ['SBRT improved 2-year PFS over observation (60% v 40%)'];
    passes('PFS at 2 years was 60% with SBRT vs 40% with observation.', q, SO);
    refused('PFS at 2 years was 60% with observation.', q, SO);
  });
  it('a value labelled by its own arm is not a bare pair', () => {
    const bart = [{ name: 'Adjuvant radiotherapy', aliases: ['radiotherapy'] }, { name: 'Observation' }];
    passes('2-year LRFFS was 87.1% with adjuvant radiotherapy vs 76.0% with observation.', ['Two-year locoregional failure-free survival was 87.1% (adjuvant radiotherapy) versus 76.0% (observation) (HR 0.43, 95% CI 0.20-0.96, p = 0.04)'], bart);
    passes('3-year DFS was 88.6% with SBRT.', ['At 3 years, DFS for MH-IMRT was 92.1% (95% CI, 88.9%-95.2%) vs 88.6% for SBRT'], [{ name: 'SBRT' }, { name: 'MH-IMRT' }]);
  });
  it('an arm named as what patients did not get is not that arm', () => {
    refused('IBTR at 5 years was 4.1% with radiotherapy.', ['Five-year ipsilateral breast tumour recurrence was 4.1% in women who did not receive radiotherapy'], PRIME);
    refused('IBTR at 5 years was 4.1% with radiotherapy.', ['Ipsilateral breast tumour recurrence at 5 years was 4.1% without radiotherapy'], PRIME);
    passes('IBTR at 5 years was 4.1% without radiotherapy.', ['Ipsilateral breast tumour recurrence at 5 years was 4.1% without radiotherapy'], PRIME);
  });
});
