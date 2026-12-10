import { describe, it, expect, beforeAll, afterAll } from 'vitest';

// v0.66: the repair pass keeps a corrected card head only when it withholds
// less than the original, and never trusts the model's own result flag.
describe('card head repair pass', () => {
  beforeAll(() => { process.env.DIGEST_REPAIR = 'on'; });
  afterAll(() => { delete process.env.DIGEST_REPAIR; });
  const src = 'Local control at 2 years was 85% with SBRT and 70% with conventional RT. Patients with prior thoracic radiotherapy were excluded.';
  const tweets = [{ id: 1, author: '@x', text: src, image_urls: [] as string[] }];
  const phase1 = JSON.stringify({ studies: [{ slug: 'x-trial', name: 'X trial', disease_site: 'lung', tweet_ids: [1] }] });
  const phase3 = JSON.stringify({ top_line: 'X trial', tldr: 'x', site_meta: [{ disease_site: 'lung', intro: null, open_questions: null }] });
  const study = (share: unknown) =>
    JSON.stringify({
      name: 'X trial', tldr: 'Local control 85% vs 70%.', details: [],
      card_brief: { card_kind: 'trial', question: { text: 'Does SBRT improve local control?' }, share_line: share, fits: [], not_for: [], not_yet: [], chart: { kind: 'abstain', reason: 'none' }, folds: { more: [], sure: [], compare: [], methods: [] } },
    });
  it('uses the repaired head when it withholds less', async () => {
    const { buildDigest } = await import('../src/lib/llm-pipeline.ts');
    const bad = { text: 'Local control 85% with SBRT vs 70% with conventional RT', quotes: ['85% with SBRT at 2 years'] };
    const good = { text: 'Local control 85% with SBRT vs 70% with conventional RT', quotes: ['85% with SBRT and 70% with conventional RT'] };
    const repairAnswer = JSON.stringify({ card_brief: JSON.parse(study(good)).card_brief, design_brief: null });
    const responses = [phase1, study(bad), repairAnswer, phase3];
    const out = await buildDigest(tweets, { conferenceName: '', conferenceDay: '', client: { complete: async () => responses.shift()! } });
    expect(out.sites[0]!.studies[0]!.card_brief?.share_line?.text).toBe(good.text);
  });
  it('keeps the original when the repair is no better', async () => {
    const { buildDigest } = await import('../src/lib/llm-pipeline.ts');
    const bad = { text: 'Local control 85% with SBRT vs 70% with conventional RT', quotes: ['85% with SBRT at 2 years'] };
    const worse = { text: 'Local control 99% with SBRT', quotes: ['99% with SBRT'] };
    const repairAnswer = JSON.stringify({ card_brief: JSON.parse(study(worse)).card_brief, design_brief: null });
    const responses = [phase1, study(bad), repairAnswer, phase3];
    const out = await buildDigest(tweets, { conferenceName: '', conferenceDay: '', client: { complete: async () => responses.shift()! } });
    expect(out.sites[0]!.studies[0]!.card_brief?.share_line ?? null).toBeNull();
  });
});
