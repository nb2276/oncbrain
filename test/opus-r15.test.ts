// Opus review r15 (3ecf86e): arm-binding holes in production (strict) mode.
// A pair whose first value has no unit, negated / crossover arms read by the
// leading-arm and one-arm rules, subgroups inside rule (b)'s "higher in the"
// form, a within-arm change, and an absolute difference read as an arm's rate.
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';

type Arms = Array<{ name: string; aliases?: string[] }>;
// Production since 3ecf86e: card-brief.ts calls armFailure(..., strict = true).
const prod = (text: string, quotes: string[], arms: Arms, src = quotes.join('\n')) => armFailure(text, quotes, arms, true, makeGroundCtx(src), true);
const refused = (text: string, quotes: string[], arms: Arms) => expect(prod(text, quotes, arms)).not.toBeNull();
const passes = (text: string, quotes: string[], arms: Arms) => expect(prod(text, quotes, arms)).toBeNull();

const SO = [{ name: 'SBRT' }, { name: 'Observation' }];
const PRIME = [{ name: 'Radiotherapy' }, { name: 'Endocrine therapy alone' }];
const DURVA = [{ name: 'Durvalumab' }, { name: 'Placebo' }];

describe('opus r15: the first value of a pair takes its partner\'s unit', () => {
  it('"(16.4 vs 47.5 months)" after "shorter with placebo than with durvalumab" is not durvalumab\'s 16.4', () => {
    refused('Median OS was 16.4 months with durvalumab.', ['Median OS was shorter with placebo than with durvalumab (16.4 vs 47.5 months)'], DURVA);
    refused('Median OS was 47.5 months with placebo.', ['Median OS was longer with durvalumab than with placebo (47.5 vs 16.4 months)'], DURVA);
  });
  it('a doubling or a reversed order is not read by the arm nearest the pair', () => {
    refused('Median PFS was 6.1 months with SBRT.', ['SBRT more than doubled median PFS (6.1 vs 12.4 months)'], SO);
    refused('Median PFS was 6.1 months with SBRT.', ['With SBRT, median PFS doubled (6.1 vs 12.4 months)'], SO);
    refused('Median PFS was 6.1 months with SBRT.', ['Observation shortened median PFS relative to SBRT: 6.1 vs 12.4 months'], SO);
  });
  it('true lines bind (and the swaps are refused)', () => {
    passes('Median PFS was 12.4 months with SBRT vs 6.1 months with observation.', ['SBRT improved median PFS (12.4 vs 6.1 months)'], SO);
    refused('Median PFS was 12.4 months with observation.', ['SBRT improved median PFS (12.4 vs 6.1 months)'], SO);
    passes('Median OS was 47.5 months with durvalumab vs 16.4 months with placebo.', ['Median OS was longer with durvalumab than with placebo (47.5 vs 16.4 months)'], DURVA);
    passes('Median PFS was 12.4 months with SBRT vs 6.1 months with observation.', ['With SBRT, median PFS was 12.4 vs 6.1 months with observation'], SO);
    passes('2-year PFS was 60% with SBRT vs 40% with observation.', ['2-year PFS was 60 and 40% with SBRT and observation, respectively'], SO);
    refused('2-year PFS was 40% with SBRT vs 60% with observation.', ['2-year PFS was 60 and 40% with SBRT and observation, respectively'], SO);
  });
});

describe('opus r15: an arm patients did not get, or got at crossover, is not the arm', () => {
  it('"not treated with", "too frail for"', () => {
    refused('2-year PFS was 40% with SBRT.', ['In patients not treated with SBRT, 2-year PFS was 40%'], SO);
    refused('2-year PFS was 40% with SBRT.', ['In patients too frail for SBRT, 2-year PFS was 40%'], SO);
    passes('2-year PFS was 60% with SBRT.', ['In patients treated with SBRT, 2-year PFS was 60%'], SO);
  });
  it('"SBRT at progression" was given to the observation arm', () => {
    refused('2-year OS was 45% with SBRT.', ['In patients treated with SBRT at progression, 2-year OS was 45%'], SO);
  });
  it('a hyphenated arm word ("observation-arm", "observation-treated") leaves the one arm named no reading', () => {
    refused('2-year PFS was 40% with SBRT.', ['With SBRT, observation-arm PFS was 40%'], SO);
    refused('2-year PFS was 40% with SBRT.', ['In this SBRT trial, observation-treated patients had 2-year PFS of 40%'], SO);
  });
  it('the leading-arm reading still binds a true line', () => {
    passes('2-year local control was 95% with SBRT.', ['For SBRT, 2-year local control was 95%'], SO);
    refused('2-year local control was 95% with observation.', ['For SBRT, 2-year local control was 95%'], SO);
  });
});

describe('opus r15: rule (b) "was higher <subgroup> in the A arm" and a change within the arm', () => {
  it('a subgroup between the comparative and the arm', () => {
    refused('Local control was 80% with observation.', ['Local control was higher for oligometastases in the SBRT arm (95% vs 80%)'], SO);
    refused('3-year OS was 41.0% with placebo.', ['3-year OS was higher in females in the durvalumab arm (78.2% vs 41.0%)'], DURVA);
  });
  it('a change after treatment within the arm', () => {
    refused('Pain response was 30% with observation.', ['Patients in the SBRT arm reported improved pain response after treatment (60% vs 30%)'], SO);
  });
  it('the plain form still binds', () => {
    passes('Grade 3 toxicity was 12% with SBRT vs 3% with observation.', ['Grade 3 toxicity was higher in the SBRT arm (12% vs 3%)'], SO);
  });
});

describe('opus r15: a difference between the arms is no arm\'s rate', () => {
  it('a difference in the quote does not vouch for an arm rate on the card', () => {
    refused('2-year PFS was 20% with SBRT.', ['SBRT improved 2-year PFS by 20%'], SO);
    refused('32% of patients died with durvalumab.', ['Durvalumab reduced the risk of death by 32%'], DURVA);
    refused('5-year IBTR was 2.8% with radiotherapy.', ['Radiotherapy gave a 2.8% absolute reduction in 5-year IBTR'], PRIME);
    refused('2-year PFS was 20% with SBRT.', ['2-year PFS was 60% with SBRT vs 40% with observation, an absolute difference of 20%'], SO);
  });
  it('an arm rate in the quote does not vouch for a difference on the card', () => {
    refused('SBRT improved 2-year PFS by 40%.', ['2-year PFS was 40% with observation'], SO);
    refused('SBRT improved 2-year PFS by 20%.', ['2-year PFS was 20% with SBRT'], SO);
  });
  it('a difference on the card agrees with the difference in its quote', () => {
    passes('SBRT improved 2-year PFS by 20%.', ['SBRT improved 2-year PFS by 20%'], SO);
    passes('Durvalumab reduced the risk of death by 32%.', ['Durvalumab reduced the risk of death by 32%'], DURVA);
    passes('SBRT improved 2-year PFS by 20% (60% vs 40% with observation).', ['2-year PFS was 60% with SBRT vs 40% with observation, an absolute difference of 20%'], SO);
  });
});
