// r17 (2026-12-12 full run): the false rejects behind the held dates 10-04
// (Alliance A071801), 10-20 (RNI after NACT), 11-02 (UNION) and 11-04 (SANO),
// each in production (strict) mode, both ways: the true card kept, the
// swapped card refused, and the near-miss wordings still read nothing.
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';

type Arm = { name: string; aliases?: string[] };
const run = (card: string, quotes: string[], arms: Arm[], src?: string) => armFailure(card, quotes, arms, true, makeGroundCtx(src ?? quotes.join('\n')), true);
const ALLIANCE: Arm[] = [{ name: 'fSRS', aliases: ['fractionated SRS'] }, { name: 'SRS' }];
const SANO: Arm[] = [{ name: 'Active surveillance', aliases: ['active surveillance group'] }, { name: 'Standard surgery', aliases: ['standard surgery group'] }];
const UNION: Arm[] = [{ name: 'Experimental group', aliases: ['SCRT'] }, { name: 'Standard of care group', aliases: ['standard of care'] }];
const RNI: Arm[] = [{ name: 'With RNI', aliases: ['RNI'] }, { name: 'Without RNI', aliases: ['no RNI'] }];
const SO: Arm[] = [{ name: 'SBRT' }, { name: 'Observation' }];

describe('r17: a time or endpoint label before the bracket values', () => {
  const q = ['surgical bed control was significantly higher in the fSRS arm as compared to the SRS arm (1 year rate 87% versus 81%, p=0.046)'];
  it('reads "(1 year rate 87% versus 81%)" in the arms\' order', () => {
    expect(run('1-year surgical bed control was 87% with fSRS vs 81% with SRS.', q, ALLIANCE)).toBeNull();
    expect(run('1-year surgical bed control was 81% with fSRS vs 87% with SRS.', q, ALLIANCE)).not.toBeNull();
  });
  it('reads "(median OS 29 versus 20 months)"', () => {
    const os = ['OS was longer in the fSRS arm compared with the SRS arm (median OS 29 versus 20 months; p=0.035)'];
    expect(run('Median OS was 29 months with fSRS vs 20 months with SRS.', os, ALLIANCE)).toBeNull();
    expect(run('Median OS was 20 months with fSRS vs 29 months with SRS.', os, ALLIANCE)).not.toBeNull();
  });
  it('an arm-like label ("control 20% vs 30%") is not a lead label', () => {
    const c = ['PFS was higher in the SBRT arm compared with the observation arm (control 20% vs 30%)'];
    expect(run('PFS was 20% with SBRT vs 30% with observation.', c, SO)).not.toBeNull();
  });
  it('a label between the values ("OS 60% vs PFS 40%") compares endpoints, not arms', () => {
    const c = ['outcomes were better in the SBRT arm compared with the observation arm (OS 60% vs PFS 40%)'];
    expect(run('Outcome was 60% with SBRT vs 40% with observation.', c, SO)).not.toBeNull();
  });
});

describe('r17: statistics inside the bracket are not values', () => {
  it('"(91.3% [95% CI, 83.9-95.4] vs 77.4% [...], hazard ratio=0.33 [...])" (UNION)', () => {
    const q = ['The 3-year EFS rate was significantly higher in the experimental group compared with standard of care (91.3% [95% CI, 83.9-95.4] vs 77.4% [95% CI, 67.9-84.4], hazard ratio=0.33 [95% CI, 0.15-0.71], P=0.0029)'];
    expect(run('3-year EFS was 91.3% in the experimental group vs 77.4% in the standard of care group.', q, UNION)).toBeNull();
    expect(run('3-year EFS was 77.4% in the experimental group vs 91.3% in the standard of care group.', q, UNION)).not.toBeNull();
  });
  it('"(46%, 95%CI 39-53 vs. 29%, 95%CI 21-37; P<.01)" (SANO)', () => {
    const q = ['The cumulative incidence of distant metastases at five years was significantly higher in the active surveillance group compared to the standard surgery group (46%, 95%CI 39-53 vs. 29%, 95%CI 21-37; P<.01)'];
    expect(run('Five-year distant metastases were 46% with active surveillance vs 29% with standard surgery.', q, SANO)).toBeNull();
    expect(run('Five-year distant metastases were 29% with active surveillance vs 46% with standard surgery.', q, SANO)).not.toBeNull();
  });
  it('a value in a square bracket is still a value: "(60 [38%] vs 126 [43%])"', () => {
    const q = ['haematuria was more frequent in the SBRT arm compared with the observation arm (60 [38%] vs 126 [43%])'];
    expect(run('Haematuria: 38% with SBRT vs 43% with observation.', q, SO)).toBeNull();
    expect(run('Haematuria: 43% with SBRT vs 38% with observation.', q, SO)).not.toBeNull();
  });
});

describe('r17: "between A and B (x vs y)"', () => {
  const q = ['Five-year overall survival was not statistically significantly different between active surveillance and standard surgery (50%, 95%CI 34-57 vs. 54%, 95%CI 46-64; HR 1.17, 95%CI 0.77-1.77)'];
  it('reads the pair in the order of the arms (SANO)', () => {
    expect(run('Five-year OS was 50% with active surveillance vs 54% with standard surgery.', q, SANO)).toBeNull();
    expect(run('Five-year OS was 54% with active surveillance vs 50% with standard surgery.', q, SANO)).not.toBeNull();
  });
  it('not across a subgroup after the arms', () => {
    const s = ['OS differed between SBRT and observation in patients aged over 70 years (60% vs 40%)'];
    expect(run('OS was 60% with SBRT vs 40% with observation.', s, SO)).not.toBeNull();
  });
  it('not when the pair is measured against an outside benchmark after the bracket', () => {
    const s = ['PFS did not differ between SBRT and observation (60% vs 40%) compared with historical series'];
    expect(run('PFS was 60% with SBRT vs 40% with observation.', s, SO)).not.toBeNull();
  });
  it('not "between" a timepoint pair: "between 2 and 5 years in the SBRT arm (60% vs 40%)"', () => {
    const s = ['PFS fell between 2 and 5 years in the SBRT arm (60% vs 40%)'];
    expect(run('PFS was 60% with SBRT vs 40% with observation.', s, SO)).not.toBeNull();
  });
});

describe('r17: a bracket of arm-labelled values', () => {
  const q = ['year LRR risk (no RNI, 9.4%; RNI, 8.1%; P Z .62)'];
  it('"(no RNI, 9.4%; RNI, 8.1%; P Z .62)" gives each value its label', () => {
    expect(run('10-year LRR was 9.4% without RNI vs 8.1% with RNI.', q, RNI)).toBeNull();
    expect(run('10-year LRR was 8.1% without RNI vs 9.4% with RNI.', q, RNI)).not.toBeNull();
  });
  it('an item with two values reads nothing', () => {
    const s = ['LRR (SBRT, 9.4% and 7.0%; observation, 8.1%)'];
    expect(run('LRR was 9.4% with SBRT.', s, SO)).not.toBeNull();
  });
});

describe('r17: a value run that ends in its arm', () => {
  const q = ['grade 1+ radiation necrosis and cerebral edema were 14% and 8% in the fSRS arm and 10% and 9% in the SRS arm'];
  it('"14% and 8% in the fSRS arm and 10% and 9% in the SRS arm" (Alliance A071801)', () => {
    expect(run('Grade 1 or higher radiation necrosis: 14% with fSRS vs 10% with SRS.', q, ALLIANCE)).toBeNull();
    expect(run('Grade 1 or higher radiation necrosis: 10% with fSRS vs 14% with SRS.', q, ALLIANCE)).not.toBeNull();
  });
  it('an arm list after the run is the list, not one arm ("in the SBRT and observation arms")', () => {
    const s = ['2-year PFS was 60% and 40% in the SBRT and observation arms'];
    expect(run('2-year PFS was 40% with SBRT.', s, SO)).not.toBeNull();
  });
  // Known gap, not this rule: one arm named only after the value, past a
  // clause mark ("toxicity was 14% overall and 8% in the SBRT arm"), is read by
  // the one-named-arm fallback in bindInText. Narrowing it moved 9 corpus items
  // (4 new refusals, 1 lost refusal), so it waits for its own measured batch.
  it.todo('one arm named only after the value, past a clause mark, binds nothing');
  it('the negated arm stays negated ("14% and 8% in patients without SBRT")', () => {
    const s = ['rates were 14% and 8% without SBRT'];
    expect(run('Rate was 14% with SBRT.', s, SO)).not.toBeNull();
  });
});
