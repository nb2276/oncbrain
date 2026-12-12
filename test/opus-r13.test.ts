// Opus review r13 (a29ddf4): the ordered-pair rules and the bare "(x vs y)" bracket.
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';

const arm = (text: string, quotes: string[], arms: Array<{ name: string; aliases?: string[] }>, src = quotes.join('\n')) =>
  armFailure(text, quotes, arms, true, makeGroundCtx(src), true);
const SO = [{ name: 'SBRT' }, { name: 'Observation' }];
const DURVA = [{ name: 'Durvalumab' }, { name: 'Placebo' }];

describe('opus r13: a bare "(x vs y)" the ordered pair does not read binds nothing', () => {
  it('a one-value card cannot take x from the arm named just before the bracket', () => {
    expect(arm('IBTR at 5 years was 4.1% with radiotherapy.', ['Omission of radiotherapy increased ipsilateral breast tumour recurrence (4.1% vs 1.3%)'], [{ name: 'Radiotherapy' }, { name: 'Endocrine therapy alone' }])).not.toBeNull();
    expect(arm('PFS at 2 years was 40% with SBRT.', ['PFS at 2 years was worse without SBRT (40% vs 60%)'], SO)).not.toBeNull();
    expect(arm('3-year OS was 43.5% with durvalumab.', ['Survival with placebo was surpassed by durvalumab at 3 years (43.5% vs 57.0%)'], DURVA)).not.toBeNull();
  });
  it('a quote the source cannot locate (hyphenated line break) gives x to no arm', () => {
    const raves = [{ name: 'Adjuvant RT', aliases: ['aRT'] }, { name: 'Salvage RT', aliases: ['sRT'] }];
    const src = 'In the initial RAVES publication, grade 2 or worse genitourinary toxicity was higher in the adjuvant RT group compared to the salvage-\nRT group (70% vs 54%).';
    expect(arm('GU toxicity was 70% with salvage RT.', ['salvage- RT group (70% vs 54%)'], raves, src)).not.toBeNull();
  });
  it('"A improved PFS over B (x vs y)" reads x as A\'s', () => {
    const q = ['SBRT improved 2-year PFS over observation (60% vs 40%)'];
    expect(arm('PFS at 2 years was 60% with SBRT vs 40% with observation.', q, SO)).toBeNull();
    expect(arm('PFS at 2 years was 60% with observation.', q, SO)).not.toBeNull();
  });
});

describe('opus r13: the one named arm is the comparator, or the bracket compares something else', () => {
  it('"as opposed to", "in contrast to", "inferior OS to" put the arm second', () => {
    expect(arm('Progression at 2 years was 60% with SBRT vs 30% with observation.', ['Progression at 2 years was more frequent with surveillance as opposed to SBRT (60% vs 30%)'], SO)).not.toBeNull();
    expect(arm('Local progression was 45% with SBRT vs 12% with observation.', ['Local progression was common under surveillance in contrast to SBRT (45% vs 12%)'], SO)).not.toBeNull();
    expect(arm('3-year OS was 43.5% with durvalumab vs 57.0% with placebo.', ['the active-surveillance strategy yielded inferior 3-year OS to durvalumab (43.5% vs 57.0%)'], DURVA)).not.toBeNull();
  });
  it('a change within one arm, a crossover subgroup and an outside series are not the other arm', () => {
    expect(arm('Opioid use was 65% with SBRT vs 30% with observation.', ['Opioid use in the SBRT arm fell from baseline to 3 months (65% vs 30%)'], SO)).not.toBeNull();
    expect(arm('PFS was 60% with SBRT vs 41% with observation.', ['PFS in the SBRT arm fell from 2 to 5 years (60% vs 41%)'], SO)).not.toBeNull();
    expect(arm('3-year OS was 60% with SBRT vs 40% with observation.', ['Patients who received SBRT at progression had longer 3-year OS (60% vs 40%)'], SO)).not.toBeNull();
    expect(arm('Local control was 95% with SBRT vs 85% with observation.', ['Local control in the SBRT arm (95% vs 85%) compared favourably with prior surgical series'], SO)).not.toBeNull();
  });
  it('two arms, then a second comparison before the bracket: subgroups, not arms', () => {
    expect(arm('PFS was 60% with SBRT vs 40% with observation.', ['The PFS benefit of SBRT compared with observation was larger in HPV-positive than in HPV-negative patients (60% vs 40%)'], SO)).not.toBeNull();
    expect(arm('Response was 60% with SBRT vs 40% with observation.', ['Response to SBRT versus observation differed in patients with oligometastases relative to oligoprogression (60% vs 40%)'], SO)).not.toBeNull();
  });
  it('"Compared with placebo, durvalumab improved OS (x and y, respectively)" is not read in mention order', () => {
    const q = ['Compared with placebo, durvalumab improved 3-year OS (57.0% and 43.5%, respectively)'];
    expect(arm('3-year OS was 57.0% with placebo vs 43.5% with durvalumab.', q, DURVA)).not.toBeNull();
    const q2 = ['3-year OS was improved with durvalumab compared with placebo (57.0% and 43.5%, respectively)'];
    expect(arm('3-year OS was 57.0% with durvalumab vs 43.5% with placebo.', q2, DURVA)).toBeNull();
    expect(arm('3-year OS was 43.5% with durvalumab vs 57.0% with placebo.', q2, DURVA)).not.toBeNull();
  });
  it('the readings r12 kept still bind', () => {
    // opus r14: refused again (as on ab79abb). "Compared with <not an arm>," cannot be told from "Compared with prior surgical series," (opus-r14.test.ts).
    expect(arm('PFS at 2 years was 60% with SBRT vs 40% with observation.', ['Compared with surveillance, the SBRT arm had higher 2-year PFS (60% vs 40%)'], SO)).not.toBeNull();
    expect(arm('Grade 2 GI adverse events were 17.5% with radiotherapy vs 1.4% with observation.', ['Grade 2 gastrointestinal adverse events were higher in the radiotherapy arm (17.5% versus 1.4%)'], [{ name: 'Adjuvant radiotherapy', aliases: ['radiotherapy'] }, { name: 'Observation' }])).toBeNull();
    expect(arm('Grade 2 GI adverse events were 17.5% with observation.', ['Grade 2 gastrointestinal adverse events were higher in the radiotherapy arm (17.5% versus 1.4%)'], [{ name: 'Adjuvant radiotherapy', aliases: ['radiotherapy'] }, { name: 'Observation' }])).not.toBeNull();
  });
});

describe('opus r13: later probes', () => {
  it('a % CI inside the bracket does not hide the pair', () => {
    expect(arm('IBTR at 5 years was 4.1% with radiotherapy.', ['Omission of radiotherapy increased ipsilateral breast tumour recurrence (4.1% [95% CI 2.4%-5.7%] vs 1.3% [95% CI 0.5%-2.1%])'], [{ name: 'Radiotherapy' }, { name: 'Endocrine therapy alone' }])).not.toBeNull();
  });
  it('"adherent to the intervention" is a subgroup of one arm, not the subject', () => {
    const arms = [{ name: 'Exercise', aliases: ['intervention group'] }, { name: 'Usual care', aliases: ['control group'] }];
    expect(arm('Fatigue at 12 weeks was 30% with exercise vs 45% with usual care.', ['Fatigue at 12 weeks was lower in patients adherent to the intervention (30% vs 45%)'], arms)).not.toBeNull();
  });
  it('"from" after the bracket is ordinary prose (BART keeps its reading)', () => {
    const arms = [{ name: 'Adjuvant radiotherapy', aliases: ['radiotherapy'] }, { name: 'Observation' }];
    const src = 'Grade 2 gastrointestinal adverse events were higher in the radiotherapy arm (17.5% versus 1.4%), driven mostly by proctitis arising from treatment.';
    const q = ['Grade 2 gastrointestinal adverse events were higher in the radiotherapy arm (17.5% versus 1.4%)'];
    expect(arm('Grade 2 GI adverse events were 17.5% with radiotherapy vs 1.4% with observation.', q, arms, src)).toBeNull();
  });
  it('a bracket the pair refuses still refuses a card that gives x to a different arm (a dose is no arm result)', () => {
    expect(arm('Mean heart dose was 4.2 Gy with observation.', ['Mean heart dose was higher in the SBRT arm than in prior series (4.2 Gy vs 2.1 Gy)'], SO)).not.toBeNull();
  });
  it('a PDF line break in prose is not a table header', () => {
    const src = 'Compared with observation, patients in the SBRT arm\nhad longer 2-year PFS (60% vs 40%; HR 0.52, p=0.01).';
    for (const q of [['Compared with observation, patients in the SBRT arm', 'had longer 2-year PFS (60% vs 40%'], ['had longer 2-year PFS (60% vs 40%']]) {
      expect(arm('PFS at 2 years was 60% with SBRT vs 40% with observation.', q, SO, src)).toBeNull();
      expect(arm('PFS at 2 years was 40% with SBRT vs 60% with observation.', q, SO, src)).not.toBeNull();
    }
    // A real header still binds.
    expect(arm('2-year PFS: 60 with SBRT vs 40 with observation.', ['Outcome SBRT Observation\n2-year PFS (%) 60 40'], SO)).toBeNull();
  });
  it('"Compared with placebo, durvalumab ... (x vs y)": x is the subject\'s; a subgroup after it is not read', () => {
    const q = ['Compared with placebo, durvalumab improved 3-year OS (57.0% vs 43.5%)'];
    expect(arm('3-year OS was 57.0% with durvalumab vs 43.5% with placebo.', q, DURVA)).toBeNull();
    expect(arm('3-year OS was 43.5% with durvalumab vs 57.0% with placebo.', q, DURVA)).not.toBeNull();
    expect(arm('3-year OS was 57.0% with placebo.', q, DURVA)).not.toBeNull();
    expect(arm('3-year OS was 57.0% with durvalumab vs 43.5% with placebo.', ['Compared with placebo, patients in the durvalumab arm with high PD-L1 expression had longer 3-year OS (57.0% vs 43.5%)'], DURVA)).not.toBeNull();
    // "who" that defines the outcome is not a subgroup (NRG-GU005).
    const gu005 = [{ name: 'SBRT', aliases: ['stereotactic body radiation therapy'] }, { name: 'Hypofractionated IMRT', aliases: ['MH-IMRT'] }];
    expect(arm('Bowel decline at 2 years: 35% with SBRT vs 44% with hypofractionated IMRT.', ['There were significantly fewer patients in the stereotactic body radiation therapy arm who experienced a 2-year minimal clinically important decline in bowel health related quality of life (35% versus 44%, p = 0.034)'], gu005)).toBeNull();
  });
  it('the non-inferiority margin skip does not hide a re-excision margin result', () => {
    const arms = [{ name: 'Cavity shave', aliases: ['shave group'] }, { name: 'Standard partial mastectomy', aliases: ['no-shave group'] }];
    const q = ['margin re-excision was needed in 10% of the shave group and 20% of the no-shave group'];
    expect(arm('Non-inferior cosmesis; 10% margin re-excision with cavity shave.', q, arms)).toBeNull();
    expect(arm('Non-inferior cosmesis; 20% margin re-excision with cavity shave.', q, arms)).not.toBeNull();
    expect(arm('Non-inferior cosmesis; 20% margin-related re-operation with cavity shave.', q, arms)).not.toBeNull();
  });
});
