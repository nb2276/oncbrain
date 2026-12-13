// r19 guards (review of 55f5f62..36fc781). Each: wrong card refused, true card kept.
import { describe, it, expect } from 'vitest';
import { armFailure, nonSigFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
import { statedPrimaryPhrases, primaryEndpointMismatch } from '../src/lib/primary-claim.ts';
import { groundCardBrief, type CardBrief } from '../src/lib/card-brief.ts';
type Arm = { name: string; aliases?: string[] };
const run = (card: string, quotes: string[], arms: Arm[], src?: string) => armFailure(card, quotes, arms, true, makeGroundCtx(src ?? quotes.join('\n')), true);
const SO: Arm[] = [{ name: 'SBRT' }, { name: 'Observation' }];
const Q18 = ['Median OS was 18 months with SBRT and 12 months with observation'];

describe('r19 F1: "from N months" is a timepoint only where something starts', () => {
  it('refuses a value hidden behind "from"', () => {
    expect(run('With SBRT, median OS fell to 12 months, from 18 months with observation.', Q18, SO)).not.toBeNull();
    expect(run('Median OS was 18 months with SBRT, up from 9 months with observation.', Q18, SO)).not.toBeNull();
  });
  it('keeps the true card and the IMPT timepoint', () => {
    expect(run('Median OS was 18 months with SBRT, up from 12 months with observation.', Q18, SO)).toBeNull();
    expect(run('With IMPT and IMRT, HR-QoL mostly stabilised from 12 months.', ['HR-QoL scores ... most stabilise from 12 months'], [{ name: 'IMPT' }, { name: 'IMRT' }])).toBeNull();
  });
});
describe('r19 F2: an absolute-difference noun vouches only for the value that closes it', () => {
  it('refuses an arm rate read as a difference', () => {
    expect(run('SBRT improved 2-year PFS by 60%.', ['The absolute difference in 2-year PFS favoured SBRT (60% with SBRT vs 40% with observation)'], SO)).not.toBeNull();
    expect(run('SBRT improved 2-year PFS by 60%.', ['The absolute improvement in 2-year PFS with SBRT was large: 60% with SBRT'], SO)).not.toBeNull();
  });
  it('keeps', () => expect(run('SBRT improved 2-year PFS by 20%.', ['The absolute benefit of SBRT in 2-year PFS was 20%'], SO)).toBeNull());
});
describe('r19 F3: the "A vs B" one-value yield', () => {
  it('refuses a collective pair and a difference', () => {
    expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS was 60% in the SBRT vs observation arms'], SO)).not.toBeNull();
    expect(run('2-year PFS was 20% with SBRT.', ['The 2-year PFS difference was 20% with SBRT compared with observation'], SO)).not.toBeNull();
  });
  it('keeps', () => expect(run('2-year PFS was 60% with SBRT.', ['2-year PFS improved to 60% with SBRT compared with observation (HR 0.52; P = .01)'], SO)).toBeNull());
});
describe('r19 F4: EACH needs the same unit and no pooled tail', () => {
  it('refuses', () => {
    expect(run('Grade 3 toxicity was 21% with SBRT and observation.', ['We randomised 21 each to SBRT and observation; grade 3 toxicity was 30%'], SO)).not.toBeNull();
    expect(run('Grade 3 toxicity was 21% with SBRT and observation.', ['Grade 3 toxicity was 21% in both arms combined'], SO)).not.toBeNull();
  });
  it('keeps', () => expect(run('Grade 3 toxicity was 21% with SBRT and observation.', ['Grade 3 toxicity was 21% in each arm'], SO)).toBeNull());
});
describe('r19 F5: generic PFS Result line over a stated icPFS / a qualified PFS', () => {
  const o = (src: string, arms: string[]) => ({ ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: { size: null, arms: arms.map((name) => ({ name, aliases: [], regimen: null, n: null, n_label: null })) } }) as never;
  const b = (text: string, quotes: string[]) => ({ card_kind: 'trial', question: null, who: null, fits: [], not_for: [], not_yet: [], chart: { kind: 'abstain', reason: 'x' }, share_line: { text, quotes }, folds: { more: [], sure: [], compare: [], methods: [] } }) as unknown as CardBrief;
  it('refuses', () => {
    const ic = 'The primary endpoint was intracranial progression-free survival. Median PFS was 8.1 months with SRS and 6.2 months with WBRT.';
    expect(groundCardBrief(b('Median PFS was 8.1 months with SRS vs 6.2 months with WBRT.', ['Median PFS was 8.1 months with SRS and 6.2 months with WBRT']), o(ic, ['SRS', 'WBRT'])).brief?.share_line ?? null).toBeNull();
    const psa = 'The primary endpoint was radiographic progression-free survival. PSA PFS was 60% with SBRT and 40% with observation.';
    expect(groundCardBrief(b('PFS was 60% with SBRT vs 40% with observation.', ['PFS was 60% with SBRT and 40% with observation']), o(psa, ['SBRT', 'observation'])).brief?.share_line ?? null).toBeNull();
  });
});
describe('r19 F6: "Primary endpoint: X, key secondary endpoint Y"', () => {
  const src = 'Primary endpoint: OS, key secondary endpoint PFS.';
  it('reads only the primary', () => {
    expect(statedPrimaryPhrases(src)).toEqual(['OS']);
    expect(primaryEndpointMismatch('PFS', src)).not.toBeNull();
    expect(primaryEndpointMismatch('OS', src)).toBeNull();
  });
});
describe('r19 F7: false rejects of the batch', () => {
  it('an arm the sentence names after the values does not cancel the order header', () =>
    expect(run('2-year PFS was 60% with SBRT vs 40% with observation.', ['2-year PFS (SBRT vs observation) was 60% vs 40%, and toxicity was low with SBRT'], SO)).toBeNull());
  it('composite AE terms and "overall survival" after the list', () => {
    expect(run('Pneumonitis or radiation pneumonitis occurred in 33.9% with durvalumab and 24.8% with placebo.', ['In the durvalumab and placebo groups, pneumonitis or radiation pneumonitis occurred in 33.9% and 24.8%'], [{ name: 'Durvalumab' }, { name: 'Placebo' }])).toBeNull();
    expect(run('Nausea and vomiting occurred in 30% with SBRT and 20% with observation.', ['In the SBRT and observation arms, nausea and vomiting occurred in 30% and 20%'], SO)).toBeNull();
    expect(run('Overall survival was 60% with SBRT and 40% with observation.', ['In the SBRT and observation arms overall survival was 60% and 40%'], SO)).toBeNull();
    expect(run('Overall survival was 40% with SBRT and 60% with observation.', ['In the SBRT and observation arms overall survival was 60% and 40%'], SO)).not.toBeNull();
  });
  it('"never been lower" is a benefit claim', () =>
    expect(nonSigFailure('Local failure has never been lower than with SBRT (HR 0.85).', ['Local failure HR 0.85 (95% CI 0.70-1.03), p=0.09'])).not.toBeNull());
});
