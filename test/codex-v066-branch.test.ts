// Codex review of the v0.66 branch (2026-12-11): each finding as a test.
import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { parseStudyAgentResponse, validateCardBrief, validateDesignBrief, restorePassingItems, detailTexts, type DigestInputTweet } from '../src/lib/llm-pipeline.ts';
import { primaryStatMismatch } from '../src/lib/primary-claim.ts';
import type { CardBrief } from '../src/lib/card-brief.ts';

describe('Codex v0.66 branch review', () => {
  it('P1: removing an unsupported "met" keeps the statistic removal', () => {
    const prompt = readFileSync(resolve(process.cwd(), 'prompts/digest-v5-study-agent.txt'), 'utf8');
    const B = /EXAMPLE B:[\s\S]*?```json\n([\s\S]*?)\n```\s*\n```json\n([\s\S]*?)\n```/.exec(prompt)!;
    const post = JSON.parse(B[1]!) as { author: string; text: string; note: string | null; images: Array<{ url: string; ocr_text: string }> };
    const tweets = [{ id: 1, author: post.author, text: post.text, note: post.note, image_urls: post.images.map((i) => i.url), image_ocr_texts: post.images.map((i) => i.ocr_text) }] as DigestInputTweet[];
    const raw = B[2]!.replace(
      '"primary": {"text": "Primary: intracranial PFS, not met (p=0.26)", "quotes": ["Primary endpoint: intracranial PFS", "p=0.26 (not significant)"]}',
      '"primary": {"text": "Primary: intracranial PFS, met (88% vs 86%)", "quotes": ["Primary endpoint: intracranial PFS", "12-month overall survival: 88% with SRS + osimertinib vs 86% with osimertinib alone"]}',
    );
    expect(raw).not.toBe(B[2]);
    const cluster = { slug: 'example', name: 'EXAMPLE', disease_site: 'other', tweet_ids: tweets.map((t) => t.id), content_type: 'study_report' as const };
    let study = parseStudyAgentResponse(raw, cluster as Parameters<typeof parseStudyAgentResponse>[1]);
    study.source_basis = 'post_slides';
    const notes: string[] = [];
    study = validateCardBrief(validateDesignBrief(study, tweets, undefined, notes), tweets, undefined, notes);
    expect(notes.join('\n')).toMatch(/primary: statistic removed/);
    const text = (study.card_brief?.primary as { text: string } | null)?.text ?? '';
    expect(text).not.toMatch(/88|86/);
  });

  it('P2: a repair that leaves out a passing item gets it back; a repaired item stays', () => {
    const g = (text: string) => ({ text, quotes: [text] });
    const kept = { who: g('Adults with stage III NSCLC'), follow_up: g('Median follow-up 24 months'), primary: null, safety: null, label_reason: null, fits: [], not_for: [], not_yet: [], not_yet_label: null, chart: { kind: 'abstain' }, share_line: null, folds: { more: [g('More 1')], sure: [], compare: [], methods: [] } } as unknown as CardBrief;
    const repaired = { ...kept, who: null, follow_up: null, safety: g('Grade 3 pneumonitis 5%'), folds: { more: [], sure: [], compare: [], methods: [] } } as unknown as CardBrief;
    const out = restorePassingItems(repaired, kept);
    expect(out.who?.text).toBe('Adults with stage III NSCLC');
    expect(out.follow_up?.text).toBe('Median follow-up 24 months');
    expect(out.safety?.text).toBe('Grade 3 pneumonitis 5%');
    expect(out.folds.more.map((x) => x.text)).toEqual(['More 1']);
  });

  it('P2: "PFS and OS were 88% and 93%, respectively" gives 88% to PFS, and a list it cannot pair abstains', () => {
    const s = 'At 5 years, PFS and OS were 88% and 93%, respectively.';
    expect(primaryStatMismatch({ name: 'PFS', stat_value: '88%' }, s)).toBeNull();
    expect(primaryStatMismatch({ name: 'OS', stat_value: '93%' }, s)).toBeNull();
    expect(primaryStatMismatch({ name: 'OS', stat_value: '88%' }, s)).not.toBeNull();
    const rtog = 'The 10-year PFS and OS rates for the low-, intermediate-, and high-risk cohorts were 85.2% and 94.1%, 72.2% and 84.7%, and 42.5% and 51.1%, respectively.';
    expect(primaryStatMismatch({ name: 'PFS', stat_value: '85.2%' }, rtog)).toBeNull();
    expect(primaryStatMismatch({ name: 'PFS', stat_value: '90%' }, 'The primary endpoint was PFS. PFS was 80%. Overall survival was 90%.')).not.toBeNull();
  });

  it('P2: synthesis grounding reads subdetails and table cells', () => {
    expect(detailTexts({ text: 'Follow-up', subdetails: ['Median follow-up was 17 months.'] })).toContain('Median follow-up was 17 months.');
    expect(detailTexts({ text: 'Table', table: { columns: ['Endpoint', 'A', 'B'], rows: [['OS', '61%', '48%']] } }).join(' ')).toMatch(/61%.*48%/);
  });

  it('P2: the runner stages a renamed note\'s deletion', () => {
    const d = mkdtempSync(join(tmpdir(), 'rerun-stage-'));
    try {
      const git = (...a: string[]) => execFileSync('git', a, { cwd: d, encoding: 'utf8' });
      git('init', '-q');
      git('config', 'user.email', 't@example.com');
      git('config', 'user.name', 't');
      execFileSync('mkdir', ['-p', join(d, 'data/obsidian')]);
      writeFileSync(join(d, 'data/obsidian/2026-05-17-astro.md'), 'old');
      git('add', '.');
      git('commit', '-qm', 'init');
      rmSync(join(d, 'data/obsidian/2026-05-17-astro.md'));
      writeFileSync(join(d, 'data/obsidian/2026-05-17.md'), 'new');
      const script = readFileSync(resolve(process.cwd(), 'scripts/rerun-corpus.sh'), 'utf8');
      const lines = script.split('\n').filter((l) => /for f in data\/obsidian\/"\$d"\*\.md|git ls-files --deleted -- "data\/obsidian\/\$d\*\.md"/.test(l));
      expect(lines).toHaveLength(2);
      execFileSync('bash', ['-c', `d=2026-05-17\n${lines.join('\n')}`], { cwd: d });
      expect(git('status', '--porcelain').trim().split('\n').sort()).toEqual(['A  data/obsidian/2026-05-17.md', 'D  data/obsidian/2026-05-17-astro.md']);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
