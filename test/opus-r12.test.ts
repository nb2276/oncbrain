// Opus review r12 (2fb0022): each case is refused or bound as the source reads it.
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';

const arm = (text: string, quotes: string[], arms: Array<{ name: string; aliases?: string[] }>, src = quotes.join('\n')) =>
  armFailure(text, quotes, arms, true, makeGroundCtx(src), true);
const SO = [{ name: 'SBRT' }, { name: 'Observation' }];
const RAVES = [{ name: 'Adjuvant RT', aliases: ['aRT'] }, { name: 'Salvage RT', aliases: ['sRT'] }];
const RAVES_SRC = 'In the initial RAVES publication, grade 2 or worse genitourinary toxicity was higher in the aRT group compared to the\nsRT group (70% vs 54%).';
const TRUE = 'GU toxicity was 70% with adjuvant RT vs 54% with salvage RT.';
const SWAP = 'GU toxicity was 54% with adjuvant RT vs 70% with salvage RT.';

describe('opus r12: the ordered pair reads the quote in its source sentence', () => {
  it('a fragment quoted alone, or the fragments out of order, binds as the sentence reads', () => {
    for (const q of [['sRT group (70% vs 54%)'], ['sRT group (70% vs 54%)', 'the initial RAVES publication, grade 2 or worse genitourinary toxicity was higher in the aRT group compared to the']]) {
      expect(arm(TRUE, q, RAVES, RAVES_SRC)).toBeNull();
      expect(arm(SWAP, q, RAVES, RAVES_SRC)).not.toBeNull();
    }
  });
  it('the one named arm must be the subject: omission, "without", an object of a verb, "declined"', () => {
    const prime = [{ name: 'Radiotherapy' }, { name: 'Endocrine therapy alone' }];
    expect(arm('IBTR was 4.1% with radiotherapy vs 1.3% with endocrine therapy alone.', ['Omission of radiotherapy increased ipsilateral breast tumour recurrence (4.1% vs 1.3%)'], prime)).not.toBeNull();
    const swap = 'PFS at 2 years was 40% with SBRT vs 60% with observation.';
    expect(arm(swap, ['PFS at 2 years was worse without SBRT (40% vs 60%)'], SO)).not.toBeNull();
    expect(arm(swap, ['Patients who declined SBRT had lower 2-year PFS (40% vs 60%)'], SO)).not.toBeNull();
    expect(arm('5-year OS was 60% with SABR vs 40% with standard of care.', ['Standard palliative treatment outperformed SABR for 5-year OS (60% vs 40%)'], [{ name: 'SABR' }, { name: 'Standard of care' }])).not.toBeNull();
    // "higher in the X arm (x vs y)" still binds (BART, NRG-GU005).
    expect(arm('Grade 2 GI adverse events were 17.5% with radiotherapy vs 1.4% with observation.', ['Grade 2 gastrointestinal adverse events were higher in the radiotherapy arm (17.5% versus 1.4%)'], [{ name: 'Adjuvant radiotherapy', aliases: ['radiotherapy'] }, { name: 'Observation' }])).toBeNull();
  });
  it('a bracket that compares subgroups, times or an outside benchmark is not the arms', () => {
    const card = 'PFS at 2 years was 60% with SBRT vs 58% with observation.';
    expect(arm(card, ['the SBRT arm had similar 2-year PFS in HPV-positive and HPV-negative patients (60% vs 58%)'], SO)).not.toBeNull();
    expect(arm(card, ['the hazard of progression with SBRT compared with observation was similar in men and women (60% vs 58%)'], SO)).not.toBeNull();
    expect(arm(card, ['In patients treated with SBRT compared with observation, the HPV-positive subgroup had better 2-year PFS (60% vs 58%)'], SO)).not.toBeNull();
    expect(arm(card, ['the SBRT arm had higher 2-year PFS than reported in SABR-COMET (60% vs 58%)'], SO)).not.toBeNull();
  });
});

describe('opus r12: line breaks, joins, margins, generic words', () => {
  it('a PDF line break in prose does not move a value to the next arm', () => {
    const arms = [{ name: 'Sentinel-node biopsy only', aliases: ['SLNB-only group'] }, { name: 'Dissection', aliases: ['dissection group'] }];
    const src = 'Five-year overall survival was higher in the SLNB-only group\n(92.0%) than in the dissection group (89.7%) among the 2540 patients.';
    const q = ['Five-year overall survival was higher in the SLNB-only group', '(92.0%) than in the dissection group (89.7%)'];
    expect(arm('5-year OS was 92.0% with sentinel-node biopsy only vs 89.7% with dissection.', q, arms, src)).toBeNull();
    const src2 = 'Two-year PFS in the SBRT arm\n(60%) exceeded that of the observation arm\n(40%) favouring SBRT in every subgroup.';
    const q2 = ['Two-year PFS in the SBRT arm', '(60%) exceeded that of the observation arm', '(40%) favouring SBRT in every subgroup'];
    expect(arm('PFS at 2 years was 40% with SBRT vs 60% with observation.', q2, SO, src2)).not.toBeNull();
  });
  it('quotes are not joined across a sentence end', () => {
    expect(arm('PFS at 2 years was 40% with SBRT.', ['2-year PFS was 40%.', 'SBRT was well tolerated'], SO, 'In the observation arm, 2-year PFS was 40%. SBRT was well tolerated, with no grade 3 events.')).not.toBeNull();
    const src = 'Local control at 2 years was 90% with SBRT. PFS at 2 years was 60% and 40% with SBRT and observation, respectively.';
    expect(arm('PFS at 2 years was 60% with SBRT vs 40% with observation; local control 90% with SBRT.', ['Local control at 2 years was 90% with SBRT.', 'PFS at 2 years was 60% and 40% with SBRT and observation, respectively.'], SO, src)).toBeNull();
  });
  it('a resection margin is an arm result; only a non-inferiority margin is skipped', () => {
    const arms = [{ name: 'Cavity shave', aliases: ['shave group'] }, { name: 'Standard partial mastectomy', aliases: ['no-shave group'] }];
    const q = ['positive margins occurred in 19% of the shave group and 34% of the no-shave group'];
    expect(arm('34% margin-positive with cavity shave vs 19% margin-positive with standard partial mastectomy.', q, arms)).not.toBeNull();
  });
  it('"improved the control (" is no arm', () => {
    const arms = [{ name: 'SBRT', aliases: ['experimental arm'] }, { name: 'Palliative RT', aliases: ['control arm'] }];
    expect(arm('Pain control was 82% with palliative RT.', ['SBRT improved the control (82% vs 61%) of painful sites'], arms)).not.toBeNull();
  });
});
