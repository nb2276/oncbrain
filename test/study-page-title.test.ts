// Search (2026-12-22): a trial on two dates had two study pages with the same
// <title>; Search Console showed Google keeping one of the pair.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { studyPageTitles } from '../src/lib/study-page-title.ts';

const p = (param: string, date: string, name: string) => ({ param, date, study: { name } });

describe('studyPageTitles', () => {
  it('keeps the plain title for a name on one page', () => {
    const t = studyPageTitles([p('2026-05-30-roads', '2026-05-30', 'ROADS'), p('2026-05-30-x', '2026-05-30', 'X')]);
    expect(t.get('2026-05-30-roads')).toBe('ROADS — oncbrain');
  });

  it('adds the date to every page of a repeated name, ignoring case and spacing', () => {
    const t = studyPageTitles([
      p('2026-05-30-roads', '2026-05-30', 'ROADS'),
      p('2026-09-28-roads', '2026-09-28', ' roads '),
      p('2026-09-28-saron', '2026-09-28', 'SARON'),
    ]);
    expect(t.get('2026-05-30-roads')).toBe('ROADS (2026-05-30) — oncbrain');
    expect(t.get('2026-09-28-roads')).toBe(' roads  (2026-09-28) — oncbrain');
    expect(t.get('2026-09-28-saron')).toBe('SARON — oncbrain');
  });

  it('uses the page param when the name repeats on the same date', () => {
    const t = studyPageTitles([
      p('2026-10-01-a', '2026-10-01', 'Same'),
      p('2026-10-01-a-2', '2026-10-01', 'Same'),
      p('2026-11-01-a', '2026-11-01', 'Same'),
    ]);
    expect(new Set(t.values()).size).toBe(3);
    expect(t.get('2026-10-01-a-2')).toBe('Same (2026-10-01-a-2) — oncbrain');
    expect(t.get('2026-11-01-a')).toBe('Same (2026-11-01) — oncbrain');
  });

  it('a name that already ends in "(date)" never meets a suffixed title', () => {
    const t = studyPageTitles([
      p('2026-05-30-x', '2026-05-30', 'X'),
      p('2026-09-28-x', '2026-09-28', 'X'),
      p('2026-10-01-x-2026-05-30', '2026-10-01', 'X (2026-05-30)'),
    ]);
    expect(new Set(t.values()).size).toBe(3);
    expect(t.get('2026-09-28-x')).toBe('X (2026-09-28) — oncbrain');
  });

  it('the fallback title never meets a name that already ends in "(param)" (Codex)', () => {
    const pages = [
      p('2026-05-30-x', '2026-05-30', 'X'),
      p('2026-09-28-x', '2026-09-28', 'X'),
      p('2026-10-01-x-2026-05-30', '2026-10-01', 'X (2026-05-30)'),
      p('2026-11-01-x-2026-05-30-x', '2026-11-01', 'X (2026-05-30-x)'),
    ];
    const t = studyPageTitles(pages);
    expect(new Set(t.values()).size).toBe(4);
    expect(t.get('2026-11-01-x-2026-05-30-x')).toBe('X (2026-05-30-x) — oncbrain');
    expect(t.get('2026-05-30-x')).toBe('X (2026-05-30-x, 2) — oncbrain');
  });

  it('every title is unique for many colliding names', () => {
    const pages = [];
    for (let i = 0; i < 6; i++) {
      pages.push(p(`d${i}-x`, `d${i}`, 'X'));
      pages.push(p(`e${i}`, `e${i}`, `X (d${i})`));
      pages.push(p(`f${i}`, `f${i}`, `X (d${i}-x)`));
      pages.push(p(`g${i}`, `g${i}`, `X (d${i}-x, 2)`));
    }
    expect(new Set(studyPageTitles(pages).values()).size).toBe(pages.length);
  });
});

// The built site (test/global-setup.ts builds dist/ before collection).
describe('built pages', () => {
  it('no two sitemap pages share a <title>', () => {
    const dist = resolve(process.cwd(), 'dist');
    const xml = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
    const seen = new Map<string, string>();
    const dups: string[] = [];
    for (const m of xml.matchAll(/<loc>https:\/\/[^/]+([^<]*)<\/loc>/g)) {
      const file = join(dist, m[1], 'index.html');
      expect(existsSync(file)).toBe(true);
      const title = readFileSync(file, 'utf8').match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
      expect(title).not.toBe('');
      if (seen.has(title)) dups.push(`${title}: ${seen.get(title)} + ${m[1]}`);
      else seen.set(title, m[1]);
    }
    expect(dups).toEqual([]);
  });
});
