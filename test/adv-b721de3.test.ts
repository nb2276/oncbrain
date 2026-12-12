// Adversarial review of b721de3 (Codex v0.66 branch fixes): each finding as a
// test, checked both ways (the bad case refused, the true case kept).
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { primaryStatMismatch } from '../src/lib/primary-claim.ts';
import { groundCardBrief, notYetLabelText, type CardBrief } from '../src/lib/card-brief.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
import { buildDigest, detailTexts, restorePassingItems, type DigestInputTweet } from '../src/lib/llm-pipeline.ts';

const opts = (src: string, arms: Array<{ name: string }> = []) =>
  ({ ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: arms.length ? { arms } : null }) as never;
const shell = {
  card_kind: 'trial', label_reason: null, question: null, who: null, primary: null, follow_up: null, safety: null,
  fits: [], not_for: [], not_yet: [], not_yet_label: null, chart: { kind: 'abstain', reason: 'x' }, share_line: null,
  folds: { more: [], sure: [], compare: [], methods: [] },
};

describe('adv-b721de3 F1: "respectively" pairing never lets another endpoint\'s value pass', () => {
  const wrong: Array<[string, string, string]> = [
    // An arms list under ONE endpoint is no endpoint list.
    ['OS', '60%', 'The primary endpoint was OS. PFS was 60% and 40% in arms A and B, respectively.'],
    // OS outside the coordinated list does not take the list's first value.
    ['OS', '88%', 'With OS as the primary endpoint, PFS was 88% and 80% in arms A and B, respectively.'],
    // A slide: "respectively" on a later line does not make the block a list.
    ['OS', '60%', 'Primary endpoint: OS\nOS HR 0.80\nPFS 60% vs 40%\nGrade 3 toxicity 12% and 15% in arms A and B, respectively'],
    ['OS', '88%', 'PFS and OS were 88% vs 80% and 93% vs 85%, respectively.'],
    ['PFS', '94.1%', 'The 10-year PFS and OS rates for the low-, intermediate-, and high-risk cohorts were 85.2% and 94.1%, 72.2% and 84.7%, and 42.5% and 51.1%, respectively.'],
    ['OS', '88%', 'Rates were 88% and 93% for PFS and OS, respectively.'],
    ['OS', '12.1 months', 'Median PFS and OS were 12.1 and 30.2 months, respectively.'],
    ['OS', '80%', 'PFS, MFS and OS were 70%, 80% and 90%, respectively.'],
  ];
  for (const [name, v, src] of wrong) it(`refuses ${name} ${v} in "${src.slice(0, 60)}"`, () => expect(primaryStatMismatch({ name, stat_value: v }, src)).not.toBeNull());
  const right: Array<[string, string, string]> = [
    ['PFS', '88%', 'At 5 years, PFS and OS were 88% and 93%, respectively.'],
    ['OS', '93%', 'At 5 years, PFS and OS were 88% and 93%, respectively.'],
    ['PFS', '85.2%', 'The 10-year PFS and OS rates for the low-, intermediate-, and high-risk cohorts were 85.2% and 94.1%, 72.2% and 84.7%, and 42.5% and 51.1%, respectively.'],
    ['OS', '94.1%', 'The 10-year PFS and OS rates for the low-, intermediate-, and high-risk cohorts were 85.2% and 94.1%, 72.2% and 84.7%, and 42.5% and 51.1%, respectively.'],
    ['PFS', '60%', 'PFS was 60% and 40% in arms A and B, respectively.'],
    ['PFS', '88%', 'Rates were 88% and 93% for PFS and OS, respectively.'],
    ['PFS', '12.1 months', 'Median PFS and OS were 12.1 and 30.2 months, respectively.'],
    ['OS', '30.2 months', 'Median PFS and OS were 12.1 and 30.2 months, respectively.'],
    ['OS', '93%', 'PFS and OS at 5 years were 88% and 93%, respectively.'],
    ['OS', '93%', 'The 5-year PFS and OS were 88% (95% CI 80-92) and 93% (95% CI 88-96), respectively.'],
    ['MFS', '80%', 'PFS, MFS and OS were 70%, 80% and 90%, respectively.'],
    ['PFS', 'HR 0.62', 'HRs for PFS and OS were 0.62 and 0.80, respectively.'],
    ['PFS', '80%', 'PFS and OS were 88% vs 80% and 93% vs 85%, respectively.'],
  ];
  for (const [name, v, src] of right) it(`keeps ${name} ${v} in "${src.slice(0, 60)}"`, () => expect(primaryStatMismatch({ name, stat_value: v }, src)).toBeNull());

  it('the Primary row loses a PFS statistic printed in an arms list', () => {
    const brief = (text: string, quotes: string[]) => ({ ...shell, primary: { text, quotes } }) as unknown as CardBrief;
    const src = 'The primary endpoint was overall survival. Progression-free survival was 60% and 40% with SBRT and observation, respectively. Overall survival did not differ.';
    const r = groundCardBrief(brief('Primary: overall survival, 60% vs 40%', ['The primary endpoint was overall survival', '60% and 40% with SBRT and observation, respectively']), opts(src, [{ name: 'SBRT' }, { name: 'observation' }]));
    expect(r.brief?.primary?.text ?? '').not.toMatch(/60|40/);
    const slide = 'Primary endpoint: OS\nOS HR 0.80 (p=0.21)\nPFS 60% vs 40%\nGrade 3 toxicity 12% and 15% with SBRT and observation, respectively';
    const r2 = groundCardBrief(brief('Primary: OS, 60% vs 40%', ['Primary endpoint: OS', 'PFS 60% vs 40%']), opts(slide, [{ name: 'SBRT' }, { name: 'observation' }]));
    expect(r2.brief?.primary?.text ?? '').not.toMatch(/60|40/);
  });
});

describe('adv-b721de3 F2: a table header number vouches for nothing', () => {
  const src = 'Local control at 2 years was 85% with SBRT and 70% with conventional RT (n=120).';
  const tweets = [{ id: 1, author: '@x', text: src, image_urls: [] as string[] }] as DigestInputTweet[];
  const table = { text: 'Local control', table: { columns: ['Endpoint', 'SBRT (HR 0.48)', 'Conventional RT'], rows: [['2-yr local control', '85%', '70%']] } };
  it('detailTexts reads row cells, not the header', () => {
    expect(detailTexts(table).join(' ')).not.toMatch(/0\.48/);
    expect(detailTexts(table).join(' ')).toMatch(/85%.*70%/);
  });
  it('the day lede cannot cite a number that is only in a header', async () => {
    const phase1 = JSON.stringify({ studies: [{ slug: 'x-trial', name: 'X trial', disease_site: 'lung', tweet_ids: [1] }] });
    const study = JSON.stringify({ name: 'X trial', tldr: 'Local control 85% with SBRT vs 70% with conventional RT.', details: [table] });
    const phase3 = JSON.stringify({ top_line: 'SBRT cut local failure, HR 0.48.', tldr: 'X trial: SBRT HR 0.48 for local control.', site_meta: [{ disease_site: 'lung', intro: 'SBRT gave HR 0.48 for local control.', open_questions: null }] });
    const responses = [phase1, study, phase3];
    const out = await buildDigest(tweets, { conferenceName: '', conferenceDay: '', client: { complete: async () => responses.shift()! } } as never);
    expect(`${out.top_line} ${out.tldr} ${out.sites[0]!.intro ?? ''}`).not.toMatch(/0\.48/);
  });
});

describe('adv-b721de3 F3/F4: restored first-answer items', () => {
  afterEach(() => { delete process.env.DIGEST_REPAIR; });
  it('the gate passes its own "Outside “…”" rewrite a second time', () => {
    const src = 'Key eligibility\nECOG 0-1\nPatients with prior radiotherapy were excluded.';
    const first = groundCardBrief({ ...shell, not_for: [{ text: 'ECOG 2 or higher', anchor: { kind: 'scope', span: 'ECOG 0-1' } }] } as unknown as CardBrief, opts(src)).brief!;
    expect(first.not_for.map((x) => x.text)).toEqual(['Outside “ECOG 0-1”']);
    const second = groundCardBrief(first, opts(src));
    expect(second.notes).toEqual([]);
    expect(second.brief!.not_for.map((x) => x.text)).toEqual(['Outside “ECOG 0-1”']);
    // Only the anchor's own words: another span in the wrapper is refused.
    const other = groundCardBrief({ ...shell, not_for: [{ text: 'Outside “ECOG 0-2”', anchor: { kind: 'scope', span: 'ECOG 0-1' } }] } as unknown as CardBrief, opts(src));
    expect(other.brief!.not_for).toEqual([]);
  });
  it('a repair that fixes Who is not thrown away for a restored Not for item', async () => {
    process.env.DIGEST_REPAIR = 'on';
    const src = 'Key eligibility\nECOG 0-1\nAdults with stage III non-small cell lung cancer were enrolled.\nResults\nLocal control at 2 years was 85% with SBRT and 70% with conventional RT.';
    const tweets = [{ id: 1, author: '@x', text: src, image_urls: [] as string[] }] as DigestInputTweet[];
    const phase1 = JSON.stringify({ studies: [{ slug: 'x-trial', name: 'X trial', disease_site: 'lung', tweet_ids: [1] }] });
    const phase3 = JSON.stringify({ top_line: 'X trial', tldr: 'x', site_meta: [{ disease_site: 'lung', intro: null, open_questions: null }] });
    const share = { text: 'Local control 85% with SBRT vs 70% with conventional RT', quotes: ['85% with SBRT and 70% with conventional RT'] };
    const brief = (who: unknown, notFor: unknown[]) => ({ ...shell, question: 'Does SBRT improve local control?', who, share_line: share, not_for: notFor });
    const study = (b: unknown) => JSON.stringify({ name: 'X trial', tldr: 'Local control 85% with SBRT vs 70% with conventional RT.', details: [], card_brief: b });
    const nf = [{ text: 'ECOG 2 or higher', anchor: { kind: 'scope', span: 'ECOG 0-1' } }];
    const responses = [
      phase1,
      study(brief({ text: 'Adults with stage III NSCLC', quotes: ['Adults with stage III NSCLC were enrolled'] }, nf)),
      JSON.stringify({ card_brief: brief({ text: 'Adults with stage III non-small cell lung cancer', quotes: ['Adults with stage III non-small cell lung cancer were enrolled'] }, []), design_brief: null }),
      phase3,
    ];
    const out = await buildDigest(tweets, { conferenceName: '', conferenceDay: '', client: { complete: async () => responses.shift()! } } as never);
    const cb = out.sites[0]!.studies[0]!.card_brief!;
    expect(cb.who?.text).toBe('Adults with stage III non-small cell lung cancer');
    expect(cb.not_for.map((x) => x.text)).toEqual(['Outside “ECOG 0-1”']);
  });
  it('the Not yet label comes back only with its own items; another card kind restores nothing', () => {
    const g = (text: string) => ({ text, quotes: [text] });
    const kept = { ...shell, not_yet_label: 'not_yet', who: g('Adults with stage III NSCLC'), not_yet: [] } as unknown as CardBrief;
    const repaired = { ...shell, not_yet: [{ text: 'Late toxicity', anchor: { kind: 'quote', span: 'Late toxicity was not reported' } }] } as unknown as CardBrief;
    const out = restorePassingItems(repaired, kept);
    expect(notYetLabelText(out.not_yet_label, false, 'full_text')).toBe('Not reported');
    expect(out.who?.text).toBe('Adults with stage III NSCLC');
    const keptItems = { ...kept, not_yet: [{ text: 'OS', anchor: { kind: 'quote', span: 'OS is immature' } }] } as unknown as CardBrief;
    expect(restorePassingItems({ ...shell } as unknown as CardBrief, keptItems).not_yet_label).toBe('not_yet');
    expect(restorePassingItems({ ...shell, card_kind: 'cohort' } as unknown as CardBrief, kept).who).toBeNull();
  });
});

describe('adv-b721de3 F5: a held date leaves no renamed note behind', () => {
  it('reset_date restores the old note and removes the new one', () => {
    const d = mkdtempSync(join(tmpdir(), 'rerun-held-'));
    try {
      const git = (...a: string[]) => execFileSync('git', a, { cwd: d, encoding: 'utf8' });
      git('init', '-q');
      git('config', 'user.email', 't@example.com');
      git('config', 'user.name', 't');
      mkdirSync(join(d, 'data/obsidian'), { recursive: true });
      mkdirSync(join(d, 'data/digests'), { recursive: true });
      writeFileSync(join(d, 'data/obsidian/2026-05-18.md'), 'old');
      writeFileSync(join(d, 'data/digests/2026-05-18.json'), '{}');
      git('add', 'data');
      git('commit', '-qm', 'init');
      rmSync(join(d, 'data/obsidian/2026-05-18.md'));
      writeFileSync(join(d, 'data/obsidian/2026-05-18-esmo.md'), 'new');
      writeFileSync(join(d, 'data/digests/2026-05-18.json'), '{"x":1}');
      const script = readFileSync(resolve(process.cwd(), 'scripts/rerun-corpus.sh'), 'utf8');
      const fn = /^reset_date\(\) \{[\s\S]*?^\}/m.exec(script)![0];
      execFileSync('/bin/bash', ['-c', `d=2026-05-18\n${fn}\nreset_date`], { cwd: d });
      expect(git('status', '--porcelain').trim()).toBe('');
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
