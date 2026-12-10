import { describe, it, expect } from 'vitest';
import { makeGroundCtx, gFailure } from '../src/lib/grounded-text.ts';
import { groundedFailure, exclusionFailure, groundCardBrief, emptyNotForText, type CardBrief } from '../src/lib/card-brief.ts';
import { groundDesignBrief } from '../src/lib/design-brief.ts';
import { checkMethodology } from '../src/lib/evidence-caps.ts';
import { sourceStatesPrimary } from '../src/lib/primary-claim.ts';
import { attributionCheck, gateStudyProse } from '../src/lib/prose-gate.ts';
import { labelFailure } from '../src/lib/meaning-gate.ts';

// v0.66: Codex's method-review reproductions (2026-12-10), each checked both
// ways: the bad case refused, the true case kept.
const opts = (src: string, arms: Array<{ name: string }> = []) =>
  ({ ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: arms.length ? { arms } : null }) as never;

describe('Codex method review v0.66', () => {
  it('1: a TL;DR is withheld when neither it nor the Result line passed', () => {
    const study = { name: 'X trial', tldr: 'OS 40% with SBRT vs 60% with observation.', card_brief: { share_line: null, result_from_tldr: false } };
    gateStudyProse(study, () => null);
    expect(study.tldr).toMatch(/result withheld/);
  });
  it('2: bare number quotes cannot bind arms', () => {
    const src = 'Overall survival was 60% with SBRT and 40% with observation.';
    const o = opts(src, [{ name: 'SBRT' }, { name: 'observation' }]);
    expect(groundedFailure({ text: 'OS 40% with SBRT vs 60% with observation', quotes: ['60%', '40%'] }, o)).toMatch(/no quote ties it|gives it to/);
    expect(groundedFailure({ text: 'OS 60% with SBRT vs 40% with observation', quotes: ['60% with SBRT and 40% with observation'] }, o)).toBeNull();
  });
  it('2b: a PFS quote does not vouch for OS', () => {
    const o = opts('Progression-free survival HR 0.62 (95% CI 0.48-0.80).');
    expect(groundedFailure({ text: 'Overall survival HR 0.62', quotes: ['Progression-free survival HR 0.62 (95% CI 0.48-0.80)'] }, o)).toMatch(/names/);
  });
  it('3: units, bounds and timepoints keep their meaning', () => {
    const src = 'Tumours up to 5 mm were treated. Toxicity was less than 5%. 12-month OS was 24%.';
    const o = opts(src);
    expect(groundedFailure({ text: 'Tumours up to 5 cm', quotes: ['Tumours up to 5 mm'] }, o)).not.toBeNull();
    expect(groundedFailure({ text: 'Toxicity 5%', quotes: ['Toxicity was less than 5%'] }, o)).toMatch(/bound/);
    expect(labelFailure('24-month OS', ['12-month OS was 24%'], makeGroundCtx(src))).toMatch(/24-month/);
    expect(labelFailure('12-month OS', ['12-month OS was 24%'], makeGroundCtx(src))).toBeNull();
  });
  it('4: design size keeps its nouns; v1 arms use source words', () => {
    const src = 'We treated 60 lesions over 24 months with photons.';
    const ctx = makeGroundCtx(src);
    const n = (t: string) => (/\d/.test(t) && !(t.match(/\d+/g) ?? []).every((x) => src.includes(x)) ? 'x' : null);
    expect(groundDesignBrief({ size: '60 patients, 24 hospitals', arms: [] }, n, src, ctx).brief).toBeNull();
    expect(groundDesignBrief({ size: null, arms: ['Protons', 'Carbon ions'] }, n, src, ctx).brief).toBeNull();
  });
  it('5: a design word must describe THIS report', () => {
    const t = 'Unlike the prior randomized phase 3 trial, this study was a retrospective case series.';
    expect(checkMethodology('phase-3-rct', t, '').methodology).toBeNull();
    expect(checkMethodology('retrospective', 'A prospective cohort of 80 patients.', '').methodology).toBeNull();
    expect(checkMethodology('meta-analysis', 'A systematic review without meta-analysis.', '').methodology).toBeNull();
    expect(checkMethodology('phase-3-rct', 'This randomized phase 3 trial enrolled 600 patients.', '').methodology).toBe('phase-3-rct');
  });
  it('6: "No primary endpoint was specified" states none', () => {
    expect(sourceStatesPrimary('No primary endpoint was specified.')).toBe(false);
    expect(sourceStatesPrimary('The primary endpoint was overall survival.')).toBe(true);
  });
  it('7: "met" must be the source\'s word', () => {
    const src = 'The primary endpoint was overall survival. The primary endpoint was not met (p=0.20).';
    const brief = (text: string, quotes: string[]) =>
      ({ card_kind: 'trial', question: null, who: null, primary: { text, quotes }, fits: [], not_for: [], not_yet: [], chart: { kind: 'abstain', reason: 'x' }, share_line: null, folds: { more: [], sure: [], compare: [], methods: [] } }) as unknown as CardBrief;
    // Fable r2 C1.10: the unsupported word is removed and the line kept.
    const met = groundCardBrief(brief('Primary: overall survival, met (p=0.20)', ['The primary endpoint was overall survival', 'p=0.20']), opts(src));
    expect(met.brief?.primary?.text ?? '').not.toMatch(/\bmet\b/);
    expect(met.notes.join('\n')).toMatch(/"met" removed/);
    expect(groundCardBrief(brief('Primary: overall survival, not met (p=0.20)', ['The primary endpoint was overall survival', 'The primary endpoint was not met (p=0.20)']), opts(src)).brief?.primary?.text).toMatch(/not met/);
  });
  it('8: Applies to cannot contradict its anchor; Not yet binds to its own clause', () => {
    const src = 'Patients with localized breast cancer were eligible. Progression-free survival was not reported; overall survival was mature.';
    const o = opts(src);
    expect(exclusionFailure('fits', { text: 'Metastatic breast cancer', anchor: { kind: 'quote', span: 'Patients with localized breast cancer were eligible' } }, o)).toMatch(/contradicts/);
    expect(exclusionFailure('not_yet', { text: 'Overall survival', anchor: { kind: 'quote', span: 'Progression-free survival was not reported; overall survival was mature' } }, o)).not.toBeNull();
    expect(exclusionFailure('not_yet', { text: 'Progression-free survival', anchor: { kind: 'quote', span: 'Progression-free survival was not reported' } }, o)).toBeNull();
  });
  it('9: an inverted eligibility line shows the stated criterion, never a derived number', () => {
    const src = 'Key eligibility\nECOG 0-1\nPatients with prior radiotherapy were excluded.';
    const brief = { card_kind: 'trial', question: null, who: null, fits: [], not_for: [{ text: 'ECOG 2 or higher', anchor: { kind: 'scope', span: 'ECOG 0-1' } }], not_yet: [], chart: { kind: 'abstain', reason: 'x' }, share_line: null, folds: { more: [], sure: [], compare: [], methods: [] } } as unknown as CardBrief;
    const out = groundCardBrief(brief, opts(src)).brief!;
    expect(out.not_for.map((x) => x.text)).toEqual(['Outside “ECOG 0-1”']);
  });
  it('12: an empty Not for list says what was extracted', () => {
    expect(emptyNotForText('none', false, 'full_text')).toBe('None extracted from the paper.');
  });
  it('13: a trial named in prose is sourced, and its number is its own', () => {
    const c = attributionCheck('Our study reports HR 0.62. SABR-COMET reported HR 0.57.', ['X trial']);
    expect(c('SABR-COMET reported HR 0.62.')).toMatch(/SABR-COMET/);
    expect(c('ORIOLE-II showed a benefit.')).toMatch(/ORIOLE-II/);
    expect(c('SABR-COMET reported HR 0.57.')).toBeNull();
  });
  it('17: patient-history exclusions are kept', () => {
    const src = 'Patients with prior radiotherapy were excluded. Patients with prior pneumonitis were excluded.';
    const o = opts(src);
    expect(exclusionFailure('not_for', { text: 'Prior radiotherapy', anchor: { kind: 'quote', span: 'Patients with prior radiotherapy were excluded' } }, o)).toBeNull();
    expect(exclusionFailure('not_for', { text: 'Prior pneumonitis', anchor: { kind: 'quote', span: 'Patients with prior pneumonitis were excluded' } }, o)).toBeNull();
  });
  it('18: a table header unit and a spelled number are kept', () => {
    const src = 'Local control (%)\nSBRT 91\nTreatment was given in five fractions.\nPatients (n) Local control (%)\n91 80';
    expect(gFailure({ text: 'Local control 91%', quotes: ['Local control (%) SBRT 91'] }, makeGroundCtx(src))).toBeNull();
    // Codex r3: a count column cannot become a percentage.
    expect(gFailure({ text: 'Local control 91%', quotes: ['Local control (%)', '91'] }, makeGroundCtx(src))).not.toBeNull();
    expect(gFailure({ text: 'Local control 91%', quotes: ['Patients (n) Local control (%) 91'] }, makeGroundCtx(src))).not.toBeNull();
  });
  it('Codex r3: soft line breaks, confidence levels, treatment terms', () => {
    expect(checkMethodology('phase-3-rct', 'This prospective multicenter, randomized,\nphase 3 trial enrolled 1002 patients.', '').methodology).toBe('phase-3-rct');
    const o = opts('SBRT vs observation: OS HR 0.62 (95% CI 0.48-0.80).', [{ name: 'SBRT' }, { name: 'observation' }]);
    expect(groundedFailure({ text: 'SBRT vs observation: OS HR 0.62 (95% CI 0.48-0.80)', quotes: ['SBRT vs observation', 'OS HR 0.62 (95% CI 0.48-0.80)'] }, o)).toBeNull();
    const c = attributionCheck('Iridium-192 was used. The prescribed dose was 52 Gy in 13 fractions. QLQ-C30 was 70.', ['X']);
    expect(c('Iridium-192 delivered 52 Gy in 13 fractions.')).toBeNull();
    expect(c('QLQ-C30 global health was 70.')).toBeNull();
  });
});
