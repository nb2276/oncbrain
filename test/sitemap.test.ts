// Search basics (2026-12-20): /sitemap.xml, /robots.txt and a real 404 page.
// Before this the site had none of them, and DigitalOcean's catchall answered
// every unknown URL, /robots.txt and /sitemap.xml included, with the home page.
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sitemapUrls, sitemapXml } from '../src/integrations/sitemap.ts';

const SITE = 'https://oncbrain.oncologytoolkit.com';
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function page(dist: string, rel: string, head = ''): void {
  mkdirSync(join(dist, rel), { recursive: true });
  writeFileSync(join(dist, rel, 'index.html'), `<html><head>${head}</head><body>x</body></html>`);
}

describe('sitemapUrls', () => {
  it('lists content pages and leaves out 404, offline, noindex aliases, tag intersections and assets', () => {
    const dist = mkdtempSync(join(tmpdir(), 'sitemap-'));
    dirs.push(dist);
    page(dist, '');
    page(dist, '2026-05-17');
    page(dist, 'study/2026-05-17-a');
    page(dist, 'study/2026-05-17-alias', '<meta name="robots" content="noindex, follow">');
    page(dist, 'sites/breast');
    page(dist, 'tags/asco-2026');
    page(dist, 'tags/asco-2026+combined');
    page(dist, 'offline');
    page(dist, 'og/study');
    writeFileSync(join(dist, '404.html'), '<html></html>');
    writeFileSync(join(dist, 'feed.xml'), '<rss/>');
    expect(sitemapUrls(dist, `${SITE}/`)).toEqual([
      `${SITE}/`,
      `${SITE}/2026-05-17/`,
      `${SITE}/sites/breast/`,
      `${SITE}/study/2026-05-17-a/`,
      `${SITE}/tags/asco-2026/`,
    ]);
  });

  it('writes a valid urlset with escaped locations', () => {
    const xml = sitemapXml([`${SITE}/`, `${SITE}/tags/a&b/`]);
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
    expect(xml).toContain('<loc>https://oncbrain.oncologytoolkit.com/tags/a&amp;b/</loc>');
    expect(xml.trim().endsWith('</urlset>')).toBe(true);
  });
});

// The built site (test/global-setup.ts builds dist/ before collection).
describe('built search files', () => {
  const dist = resolve(process.cwd(), 'dist');

  it('dist/sitemap.xml lists the home page, every date and study page, and no alias', () => {
    const xml = readFileSync(join(dist, 'sitemap.xml'), 'utf8');
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toContain(`${SITE}/`);
    const digests = readFileSync(join(dist, 'search-index.json'), 'utf8');
    const entries = JSON.parse(digests) as { date: string }[];
    for (const date of new Set(entries.map((e) => e.date))) expect(locs).toContain(`${SITE}/${date}/`);
    for (const loc of locs) {
      expect(loc.startsWith(`${SITE}/`)).toBe(true);
      expect(loc).not.toMatch(/\/(offline|404|og)\/|\+/);
      const html = readFileSync(join(dist, loc.slice(SITE.length), 'index.html'), 'utf8');
      expect(html).not.toMatch(/name="robots" content="[^"]*noindex/);
    }
    expect(locs.filter((l) => l.includes('/study/')).length).toBeGreaterThan(100);
  });

  it('dist/robots.txt names the sitemap', () => {
    expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });

  it('dist/404.html exists and the DO spec serves it as the error page, with no catchall', () => {
    expect(existsSync(join(dist, '404.html'))).toBe(true);
    const notFound = readFileSync(join(dist, '404.html'), 'utf8');
    expect(notFound).toContain('Page not found');
    // its own URL does not exist: noindex, no canonical
    expect(notFound).toMatch(/<meta name="robots" content="noindex">/);
    expect(notFound).not.toMatch(/rel="canonical"/);
    // never precached: Workbox fails the whole install on a >= 400 response
    expect(readFileSync(join(dist, 'pwa-sw.js'), 'utf8')).not.toMatch(/"url":"404(\.html)?"/);
    const spec = readFileSync(resolve(process.cwd(), '.do/app.yaml'), 'utf8');
    expect(spec).toMatch(/^\s+error_document: 404\.html$/m);
    expect(spec).not.toMatch(/catchall_document/);
  });

  it('the home page has a descriptive title and description', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    expect(html).toMatch(/<title>[^<]+: oncology trials and meeting abstracts by disease site<\/title>/);
    expect(html).toMatch(/<meta name="description" content="Curated summaries of new oncology trials/);
  });
});
