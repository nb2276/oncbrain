// Full corpus run 2026-12-11 (dates 06-18, 07-14, 07-19, 08-01 held on a lost
// Result line) and Opus review r11. Each case is a real quote shape: the true
// reading binds, the swapped card is still refused.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { armFailure, valueHasArm, labelFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx, normText } from '../src/lib/grounded-text.ts';
import { authEnvToken } from '../src/lib/llm-client.ts';

const arm = (text: string, quotes: string[], arms: Array<{ name: string; aliases?: string[] }>, src = quotes.join('\n')) =>
  armFailure(text, quotes, arms, true, makeGroundCtx(src), true);

describe('full run 2026-12-11: a bare "(x vs y)" after the arms that own it', () => {
  const raves = [{ name: 'Adjuvant RT', aliases: ['aRT'] }, { name: 'Salvage RT', aliases: ['sRT'] }];
  it('"A compared to B (x vs y)": x is A\'s, y is B\'s (RAVES), across a PDF line break', () => {
    const src = 'In the initial RAVES publication, grade 2 or worse genitourinary toxicity was higher in the aRT group compared to the\nsRT group (70% vs 54%).';
    const q = ['the initial RAVES publication, grade 2 or worse genitourinary toxicity was higher in the aRT group compared to the', 'sRT group (70% vs 54%)'];
    expect(arm('GU toxicity was 70% with adjuvant RT vs 54% with salvage RT.', q, raves, src)).toBeNull();
    expect(arm('GU toxicity was 54% with adjuvant RT vs 70% with salvage RT.', q, raves, src)).not.toBeNull();
  });
  it('"B ... than in A (x vs y)" reads in the written order', () => {
    const q = ['toxicity was lower in the sRT group than in the aRT group (54% vs 70%)'];
    expect(arm('It was 70% with adjuvant RT vs 54% with salvage RT.', q, raves)).toBeNull();
    expect(arm('It was 54% with adjuvant RT vs 70% with salvage RT.', q, raves)).not.toBeNull();
  });
  it('the one arm named as subject owns x; the other arm of two owns y (SIB-CRT, RAVES MCIC)', () => {
    const arms = [{ name: 'SIB-CRT' }, { name: 'CRT', aliases: ['standard chemoradiotherapy'] }];
    const src = 'After a median follow-up of 116.6 months, the SIB-CRT group showed superior 9-year outcomes in the ITT population: DFS (70.8% vs 47.4%; HR 0.46, P=0.013), OS (74.3% vs 48.9%; HR 0.43, P=0.008).';
    const q = ['the SIB-CRT group showed superior 9-year outcomes', 'OS (74.3% vs 48.9%; HR 0.43, P=0.008)'];
    expect(arm('9-year OS was 74.3% with SIB-CRT vs 48.9% with CRT.', q, arms, src)).toBeNull();
    expect(arm('9-year OS was 48.9% with SIB-CRT vs 74.3% with CRT.', q, arms, src)).not.toBeNull();
    const mq = ['Patients in the aRT group reported a higher proportion of', 'MCIC for bowel symptoms at 5 yr (37% vs 20%; p = 0.009)'];
    const msrc = 'Patients in the aRT group reported a higher proportion of\nMCIC for bowel symptoms at 5 yr (37% vs 20%; p = 0.009).';
    expect(arm('Bowel MCIC at 5 yr was 37% with adjuvant RT vs 20% with salvage RT (p=0.009).', mq, raves, msrc)).toBeNull();
    expect(arm('Bowel MCIC at 5 yr was 20% with adjuvant RT vs 37% with salvage RT (p=0.009).', mq, raves, msrc)).not.toBeNull();
  });
  it('a sentence that names no arm still binds nothing (SIB-CRT pCR)', () => {
    const arms = [{ name: 'SIB-CRT' }, { name: 'CRT' }];
    expect(arm('pCR was 15.2% with SIB-CRT vs 18.4% with CRT.', ['The pCR rates were comparable (15.2% vs 18.4%; P=0.695)'], arms)).not.toBeNull();
  });
  it('a comparison word before the one named arm refuses the reading', () => {
    const arms = [{ name: 'SBRT' }, { name: 'Observation' }];
    expect(arm('PFS was 60% with SBRT vs 40% with observation.', ['Compared with SBRT, PFS was lower (40% vs 60%)'], arms)).not.toBeNull();
    expect(arm('PFS was 40% with SBRT vs 60% with observation.', ['Compared with SBRT, PFS was lower (40% vs 60%)'], arms)).not.toBeNull();
  });
  it('one named arm of a three-arm trial binds nothing', () => {
    const arms = [{ name: 'SBRT' }, { name: 'Observation' }, { name: 'Chemotherapy' }];
    expect(arm('PFS was 60% with SBRT vs 40% with observation.', ['the SBRT arm had longer PFS (60% vs 40%)'], arms)).not.toBeNull();
  });
  it('a bracket with another word in it ("control 40%") is not read in order', () => {
    const arms = [{ name: 'SBRT' }, { name: 'Observation' }];
    expect(arm('PFS was 40% with SBRT vs 60% with observation.', ['the SBRT arm had different PFS (control 40% vs 60%)'], arms)).not.toBeNull();
  });
  it('the combination arm compared to the other, values with bracketed CIs (atezolizumab + TRT)', () => {
    const arms = [{ name: 'Atezolizumab + TRT', aliases: ['combination arm', 'arm A', 'TRT plus atezolizumab'] }, { name: 'Atezolizumab only', aliases: ['arm B'] }];
    const q = ['Median OS in the combination arm was numerically shorter compared to atezolizumab only (6.7 months [95% CI, 5.1-9.0] vs 13.4 months [95% CI, 10.7-17.5]; HR, 1.55 [95% CI, 0.90-2.69]; P = .34)'];
    expect(arm('Median OS was 6.7 months with Atezolizumab + TRT vs 13.4 months with Atezolizumab only.', q, arms)).toBeNull();
    expect(arm('Median OS was 13.4 months with Atezolizumab + TRT vs 6.7 months with Atezolizumab only.', q, arms)).not.toBeNull();
    // A quote cut before its bracket closes is still read.
    const s = ['TRT plus atezolizumab was accompanied by higher frequency of severe adverse events (SAEs) (19 patients [61.3%] vs 6 patients [18.2%]'];
    expect(arm('SAEs: 61.3% with Atezolizumab + TRT vs 18.2% with Atezolizumab only.', s, arms)).toBeNull();
    expect(arm('SAEs: 18.2% with Atezolizumab + TRT vs 61.3% with Atezolizumab only.', s, arms)).not.toBeNull();
  });
});

describe('full run 2026-12-11: PRIMARY2 (PSMA-PET vs systematic biopsy)', () => {
  const arms = [{ name: 'PSMA-PET', aliases: ['experimental group'] }, { name: 'Systematic biopsy', aliases: ['control group'] }];
  it('"15 (10%) of 155 in the experimental group" binds to the arm after its denominator', () => {
    const src = 'In participants with PI-RADS 2 on MRI, clinically\nsignificant prostate cancer was diagnosed in 22 (12%) of\n180 participants in the control group and 15 (10%) of\n155 in the experimental group.';
    const q = ['In participants with PI-RADS 2 on MRI, clinically', 'significant prostate cancer was diagnosed in 22 (12%) of', '180 participants in the control group and 15 (10%) of', '155 in the experimental group'];
    expect(arm('PI-RADS 2: cancer in 10% with PSMA-PET vs 12% with systematic biopsy.', q, arms, src)).toBeNull();
    expect(arm('PI-RADS 2: cancer in 12% with PSMA-PET vs 10% with systematic biopsy.', q, arms, src)).not.toBeNull();
  });
  it('"the control (51 [16%]" names the control group; "local control" does not', () => {
    const q = ['clinically significant prostate cancer in the experimental group (39 [12%] of 331) was non-inferior to the control (51 [16%]'];
    expect(arm('Cancer in 12% with PSMA-PET vs 16% with systematic biopsy.', q, arms)).toBeNull();
    expect(arm('Cancer in 16% with PSMA-PET vs 12% with systematic biopsy.', q, arms)).not.toBeNull();
    expect(arm('Local control was 90% with systematic biopsy.', ['local control (90%) in the experimental group'], arms)).not.toBeNull();
  });
  it('a bare pair after a list whose first item set the arm order keeps that order (haematuria)', () => {
    const src = 'After prostate biopsy, participants reported similar\nproportions of pain (33 [21%] in the experimental group vs 62 [21%] in the control group), haematuria (60 [38%] vs\n126 [43%]), and haematospermia (77 [48%] vs 133 [45%]).';
    const q = ['pain (33 [21%] in the experimental group vs 62 [21%] in the control group), haematuria (60 [38%] vs', '126 [43%])'];
    expect(arm('Haematuria: 38% with PSMA-PET vs 43% with systematic biopsy.', q, arms, src)).toBeNull();
    expect(arm('Haematuria: 43% with PSMA-PET vs 38% with systematic biopsy.', q, arms, src)).not.toBeNull();
    const rev = ['pain (62 [21%] in the control group vs 33 [21%] in the experimental group), haematuria (126 [43%] vs 60 [38%])'];
    expect(arm('Haematuria: 38% with PSMA-PET vs 43% with systematic biopsy.', rev, arms)).toBeNull();
    expect(arm('Haematuria: 43% with PSMA-PET vs 38% with systematic biopsy.', rev, arms)).not.toBeNull();
  });
  it('a non-inferiority margin is no arm\'s result', () => {
    const q = ['clinically significant prostate cancer in the experimental group (39 [12%] of 331) was non-inferior to the control (51 [16%]', 'cancer (non-inferiority margin 10%)'];
    expect(arm('Cancer in 12% with PSMA-PET vs 16% with systematic biopsy, noninferior at a 10% margin.', q, arms)).toBeNull();
  });
});

describe('Opus r11', () => {
  it('an OS label cannot take the local control value of an "LC and survival" list', () => {
    const q = 'At 5 years, local control and survival rates were 90% and 80%, respectively';
    const ctx = makeGroundCtx(q);
    expect(labelFailure('5-year OS 90%', [q], ctx)).not.toBeNull();
    expect(labelFailure('5-year OS 80%', [q], ctx)).toBeNull();
  });
  it('a value with no recognised arm beside it is reported as unbound', () => {
    const arms = [{ name: 'SRS plus osimertinib' }, { name: 'Osimertinib alone' }];
    expect(valueHasArm('24-month intracranial PFS was 30% with osimertinib and SRS.', 30, arms)).toBe(false);
    expect(valueHasArm('24-month intracranial PFS was 30% with SRS plus osimertinib.', 30, arms)).toBe(true);
  });
  it('"(45% and 30%, respectively)" after "with A than with B" binds in the sentence order', () => {
    const arms = [{ name: 'SBRT' }, { name: 'Observation' }];
    const q = ['PFS was higher with SBRT than with observation (45% and 30%, respectively)'];
    expect(arm('PFS was 45% with SBRT vs 30% with observation.', q, arms)).toBeNull();
    expect(arm('PFS was 30% with SBRT vs 45% with observation.', q, arms)).not.toBeNull();
  });
  it('an out-of-range numeric entity is left as it is, not thrown', () => {
    expect(() => normText('x &#x110000; y &#1114112; z')).not.toThrow();
  });
  it('auth.env: one line only, the last assignment wins, an empty value is no token', () => {
    const at = (body: string) => {
      const d = mkdtempSync(join(tmpdir(), 'authenv-'));
      writeFileSync(join(d, 'auth.env'), body);
      return authEnvToken([d]);
    };
    expect(at('CLAUDE_CODE_OAUTH_TOKEN=\nTELEGRAM_BOT_TOKEN=123:secret\n')).toBeNull();
    expect(at('CLAUDE_CODE_OAUTH_TOKEN=""\nOTHER=x\n')).toBeNull();
    expect(at('CLAUDE_CODE_OAUTH_TOKEN=tok-OLD\nCLAUDE_CODE_OAUTH_TOKEN=tok-NEW\n')).toBe('tok-NEW');
    expect(at('# CLAUDE_CODE_OAUTH_TOKEN=old\nexport CLAUDE_CODE_OAUTH_TOKEN="tok-AAA"  # note\r\n')).toBe('tok-AAA');
  });
});
