// Search: /sitemap.xml lists every page a search engine should index, written
// after the build from the HTML that was actually emitted (2026-12-20: the site
// had no sitemap, and /sitemap.xml served the home page).
//
// Read from dist/, not from the route list: a page is in the sitemap only when
// its index.html exists and does not carry a robots noindex (study alias pages
// do: /study/[slug].astro). Left out on purpose:
//   - 404 and offline (not content),
//   - tag intersections (/tags/a+b/): filtered views of the single-tag pages,
//     211 of the 212 tag pages on 2026-12-20; search engines rank the
//     single-tag page and the study pages instead.

import type { AstroIntegration } from 'astro';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_TOP = new Set(['_astro', 'og', 'slides', 'offline', '404']);
const NOINDEX = /<meta\s+name="robots"\s+content="[^"]*noindex/i;

/** Absolute URLs of the indexable pages under a built dist directory, sorted. */
export function sitemapUrls(dist: string, site: string): string[] {
  const base = site.replace(/\/+$/, '');
  const urls: string[] = [];
  const walk = (rel: string): void => {
    const abs = join(dist, rel);
    for (const name of readdirSync(abs)) {
      const childRel = rel ? `${rel}/${name}` : name;
      if (!rel && SKIP_TOP.has(name)) continue;
      let st;
      try { st = statSync(join(abs, name)); } catch { continue; }
      if (st.isDirectory()) {
        if (rel === 'tags' && name.includes('+')) continue;
        walk(childRel);
      } else if (name === 'index.html') {
        const html = readFileSync(join(abs, name), 'utf8');
        if (NOINDEX.test(html)) continue;
        urls.push(`${base}/${rel ? `${rel}/` : ''}`);
      }
    }
  };
  walk('');
  return urls.sort();
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function sitemapXml(urls: string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
}

export default function sitemapIntegration(): AstroIntegration {
  let site = '';
  return {
    name: 'oncbrain-sitemap',
    hooks: {
      'astro:config:done': ({ config }) => {
        site = config.site ?? '';
      },
      'astro:build:done': ({ dir, logger }) => {
        if (!site) throw new Error('sitemap: astro.config site is not set');
        const dist = fileURLToPath(dir);
        const urls = sitemapUrls(dist, site);
        writeFileSync(join(dist, 'sitemap.xml'), sitemapXml(urls));
        logger.info(`sitemap.xml: ${urls.length} pages`);
      },
    },
  };
}
