import { describe, it, expect } from 'vitest';
import {
  artifactFindings,
  canaryFindings,
  enrichmentFindings,
  formatReport,
  lastRunSection,
  logFindings,
  orphanFindings,
  paperFindings,
  postOcrFindings,
  summarize,
} from '../src/lib/nightly-audit.ts';

describe('nightly audit', () => {
  it('fails a post whose images were all unread (the 2026-11-02..12-09 OCR outage)', () => {
    const f = postOcrFindings([
      { id: 98, date: '2026-12-09', images: 4, recognized: 0 },
      { id: 99, date: '2026-12-09', images: 4, recognized: 3 },
      { id: 100, date: '2026-12-09', images: 0, recognized: 0 },
    ]);
    expect(f.map((x) => x.level)).toEqual(['fail', 'warn']);
    expect(postOcrFindings([{ id: 1, date: 'd', images: 2, recognized: 2 }])[0].level).toBe('ok');
  });

  it('fails the canary on no text, a misread, and warns when slow', () => {
    expect(canaryFindings({ text: null, ms: 10, error: 'timed out' }, ['canary'])[0].level).toBe('fail');
    expect(canaryFindings({ text: 'oncbrain OCR', ms: 10 }, ['canary'])[0].level).toBe('fail');
    expect(canaryFindings({ text: 'oncbrain OCR canary', ms: 90_000 }, ['canary'])[0].level).toBe('warn');
    expect(canaryFindings({ text: 'oncbrain OCR canary HR 0.62', ms: 300 }, ['canary', '0.62'])[0].level).toBe('ok');
  });

  it('reports failed and stuck inbox items', () => {
    const now = 10_000_000;
    const f = enrichmentFindings(
      [
        { id: 1, type: 'paper', target: 'https://x', status: 'failed_permanent', error: 'HTTP 403', attemptedAt: now, receivedAt: now },
        { id: 2, type: 'tweet', target: 'https://y', status: 'pending', error: null, attemptedAt: null, receivedAt: now - 7200_000 },
        { id: 3, type: 'tweet', target: 'https://z', status: 'pending', error: null, attemptedAt: null, receivedAt: now - 60_000 },
        { id: 4, type: 'tweet', target: 'https://w', status: 'enriched', error: null, attemptedAt: now, receivedAt: now },
      ],
      now,
    );
    expect(f.map((x) => [x.level, x.detail.slice(0, 8)])).toEqual([
      ['fail', 'inbox #1'],
      ['fail', 'inbox #2'],
    ]);
  });

  it('fails a filed PDF with no text; warns on title-only', () => {
    const f = paperFindings([
      { id: 1, title: 'A', hasPdf: true, fulltextChars: 0, abstractChars: 900, figureOcrChars: 0 },
      { id: 2, title: 'B', hasPdf: false, fulltextChars: 0, abstractChars: 0, figureOcrChars: 0 },
      { id: 3, title: 'C', hasPdf: true, fulltextChars: 40_000, abstractChars: 0, figureOcrChars: 0 },
    ]);
    expect(f.map((x) => x.level)).toEqual(['fail', 'warn']);
  });

  it('warns on a new source that is on no published card', () => {
    const f = orphanFindings([{ type: 'paper', id: 7, label: 'Organs at risk', date: '2026-11-20' }, { type: 'tweet', id: 8, label: 'post', date: 'd' }], new Set(['tweet:8']));
    expect(f).toHaveLength(1);
    expect(f[0].detail).toMatch(/paper #7/);
  });

  it('checks a published artifact for leaks, drops and withheld results', () => {
    const art = (studies: object[], extra = '') => JSON.stringify({ digest: { sites: [{ studies }] } }) + extra;
    expect(artifactFindings('d', null, null)[0].level).toBe('fail');
    expect(artifactFindings('d', '{', null)[0].level).toBe('fail');
    expect(artifactFindings('d', art([{ slug: 'a', tldr: 'x', quotes: ['q'] }]), null)[0].detail).toMatch(/quote key/);
    expect(artifactFindings('d', art([{ slug: 'a', tldr: 'x' }], '').replace('"x"', '"Contact: icro.meattini@unifi.it"'), null)[0].detail).toMatch(/email/);
    expect(artifactFindings('d', art([{ slug: 'a', tldr: 'x' }]), 2)[0].detail).toMatch(/2 -> 1/);
    expect(artifactFindings('d', art([{ slug: 'a', tldr: 'A: result withheld, it could not be checked.' }]), 1)[0].level).toBe('warn');
    expect(artifactFindings('d', art([{ slug: 'a', tldr: 'x' }]), 1)[0].level).toBe('ok');
  });

  it('reads the run log: OCR read nothing, time-outs, missing Result, sign-in, limits, ✗', () => {
    const log = [
      'old run',
      '2026-12-09 01:00:00 PST — oncbrain daily build',
      '  [ocr] skip https://pbs.twimg.com/a.jpg: vision-ocr timed out after 10000ms',
      '    [ocr] #98 0/4 image(s) recognized',
      '  [phase2:florence-apbi-ibtr] card_brief no Result line: share line withheld and the TL;DR failed',
      '  [phase2:florence-apbi-ibtr] card_brief share_line withheld: x',
      'Your sign-in will expire on 2026-12-13. Run claude setup-token.',
      "You've hit your 5-hour limit · resets 11:30am",
      '✗ enrich:inbox failed',
    ].join('\n');
    const f = logFindings(lastRunSection(log));
    const s = f.map((x) => `${x.level}:${x.detail.slice(0, 18)}`);
    expect(s).toContain('fail:✗ enrich:inbox fai');
    expect(s).toContain('fail:OCR read nothing: ');
    expect(s.some((x) => x.startsWith('warn:1 time-out'))).toBe(true);
    expect(s.some((x) => x.startsWith('warn:florence-apbi-ibtr'))).toBe(true);
    expect(s.some((x) => x.startsWith('warn:Claude sign-in'))).toBe(true);
    expect(s.some((x) => x.startsWith('warn:1 usage-limit'))).toBe(true);
    expect(lastRunSection(log)).not.toMatch(/old run/);
  });

  it('formats a short DM: problems first, or a pass line', () => {
    const bad = [
      { check: 'post OCR', level: 'fail' as const, detail: 'post #98: 0/4 images read' },
      { check: 'papers', level: 'ok' as const, detail: '1 new paper' },
    ];
    expect(summarize(bad)).toEqual({ fails: 1, warns: 0, checks: 2 });
    expect(formatReport('2026-12-10', bad)).toMatch(/^❌ Nightly audit 2026-12-10: 1 failed[\s\S]*✗ post OCR: post #98/);
    expect(formatReport('2026-12-10', [bad[1]])).toMatch(/^✅ Nightly audit 2026-12-10: 1 checks passed\n✓ papers/);
  });
});
