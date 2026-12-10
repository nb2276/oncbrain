import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// The load-bearing IP constraint (v0.8 PR2): filed full-text PDFs are
// LOCAL-ONLY. Three locks guarantee they never reach git or DigitalOcean:
//   1. data/obsidian/papers/ is gitignored.
//   2. There is NO public/ symlink into the papers vault (so they never enter
//      the Astro build — unlike public/slides, which exists for slide preview).
//   3. The renderer only links the PDF inside the local Obsidian note, never
//      on the public site (covered by obsidian-export tests).
// This file asserts locks 1 and 2 structurally so a future change can't
// silently start publishing copyrighted PDFs.
describe('PDF publish boundary', () => {
  const root = resolve(process.cwd());

  it('gitignores data/obsidian/papers/', () => {
    const gitignore = readFileSync(resolve(root, '.gitignore'), 'utf-8');
    expect(gitignore).toMatch(/^data\/obsidian\/papers\/?$/m);
  });

  it('gitignores data/obsidian/media/ (v0.59 post-image archive)', () => {
    const gitignore = readFileSync(resolve(root, '.gitignore'), 'utf-8');
    expect(gitignore).toMatch(/^data\/obsidian\/media\/?$/m);
  });

  it('keeps the daily .md notes committable (only the papers/ subtree is ignored)', () => {
    const gitignore = readFileSync(resolve(root, '.gitignore'), 'utf-8');
    // A blanket data/obsidian/ ignore would also hide the public-safe daily
    // notes. Guard against that regression.
    expect(gitignore).not.toMatch(/^data\/obsidian\/?$/m);
  });

  it('has no public/ path that exposes the papers vault to the Astro build', () => {
    for (const candidate of ['public/papers', 'public/obsidian']) {
      expect(existsSync(resolve(root, candidate))).toBe(false);
    }
  });
});

// v0.15 — the committed digest artifacts (data/digests/<date>.json) are
// published verbatim (consumed by Astro getStaticPaths + the JSON API). They
// must NEVER carry copyrighted full text: fulltext_excerpt_md (PDF body),
// figure_ocr_md (OCR of figure pages), or figure_structured_md (v0.20 grounded
// per-panel figure extraction — near-verbatim figure content). buildArtifact
// keeps all out via an explicit field allowlist, but that's hand-maintained — a
// future `...p` spread would silently start publishing. This guards the real
// deploy surface so the boundary can't regress without a red test.
// PDF-derived abstracts: the LLM-from-PDF abstract is dropped at the SOURCE
// (inbox-enrichment nulls meta.abstract before savePaper) so it never reaches
// papers.abstract, which is published. Only an authoritative Crossref abstract
// repopulates it on a PDF-with-DOI row. The gate is at ingestion (not build)
// because fetched_via can't distinguish a publishable Crossref abstract from a
// leaked LLM one on the same fetched_via='pdf' row — codex /ship review caught
// that a build-time fetched_via gate would wrongly drop legit Crossref abstracts.

describe('digest artifact publish boundary (v0.15)', () => {
  const root = resolve(process.cwd());
  const FORBIDDEN_KEYS = ['fulltext_excerpt_md', 'figure_ocr_md', 'figure_structured_md'];

  function digestFiles(): string[] {
    const { readdirSync } = require('node:fs') as typeof import('node:fs');
    const dir = resolve(root, 'data/digests');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .map((n) => resolve(dir, n));
  }

  it('no committed digest paper object carries copyrighted full-text fields', () => {
    for (const f of digestFiles()) {
      const artifact = JSON.parse(readFileSync(f, 'utf-8'));
      for (const paper of artifact.papers ?? []) {
        for (const key of FORBIDDEN_KEYS) {
          expect(paper, `${f}: paper ${paper.id} leaks ${key}`).not.toHaveProperty(key);
        }
      }
    }
  });

  it('covers at least the days that have papers (guard is actually exercised)', () => {
    // Sanity: at least one committed digest has a papers array, so the loop above
    // isn't vacuously passing on an empty corpus.
    const withPapers = digestFiles().filter((f) => {
      const a = JSON.parse(readFileSync(f, 'utf-8'));
      return Array.isArray(a.papers) && a.papers.length > 0;
    });
    expect(withPapers.length).toBeGreaterThan(0);
  });

  // v0.30 — the paper-level check above only walks artifact.papers. But
  // sanitizeArtifactForApi spreads the whole artifact (api-output.ts) and per-study
  // API carries the whole study object, so a forbidden field added to a STUDY (or
  // any nested object) would auto-publish and slip past the papers-only loop. This
  // walks the ENTIRE artifact so a local-only field can't leak from anywhere —
  // papers, studies, figures, sources, or a future nested shape.
  function deepKeys(obj: unknown, acc: Set<string> = new Set()): Set<string> {
    if (Array.isArray(obj)) {
      for (const v of obj) deepKeys(v, acc);
    } else if (obj && typeof obj === 'object') {
      for (const k of Object.keys(obj as Record<string, unknown>)) {
        acc.add(k);
        deepKeys((obj as Record<string, unknown>)[k], acc);
      }
    }
    return acc;
  }

  it('no forbidden key appears ANYWHERE in a committed artifact (studies + nested, not just papers)', () => {
    for (const f of digestFiles()) {
      const artifact = JSON.parse(readFileSync(f, 'utf-8'));
      const keys = deepKeys(artifact);
      for (const key of FORBIDDEN_KEYS) {
        expect(keys.has(key), `${f}: artifact leaks ${key} somewhere in the tree`).toBe(false);
      }
    }
  });

  it('walks study objects specifically (guard is exercised on the study surface)', () => {
    // Make sure the deep walk actually reaches studies, so the assertion above
    // isn't vacuously green on a corpus that never nested a study.
    const withStudies = digestFiles().filter((f) => {
      const a = JSON.parse(readFileSync(f, 'utf-8'));
      return (a.digest?.sites ?? []).some((s: { studies?: unknown[] }) => (s.studies ?? []).length > 0);
    });
    expect(withStudies.length).toBeGreaterThan(0);
  });
});

// v0.10 surface — extends the boundary to the new tag pages. A future
// rendering bug or schema drift could conceivably inject a vault PDF link
// (data/obsidian/papers/<site>/<slug>.pdf) into /tags/<slug>/ output;
// these assertions catch that pre-deploy.
describe('PDF publish boundary — /tags/ surfaces (v0.10)', () => {
  const root = resolve(process.cwd());
  const distRoot = resolve(root, 'dist');

  function* walkHtmlFiles(dir: string): IterableIterator<string> {
    if (!existsSync(dir)) return;
    const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
    for (const name of readdirSync(dir)) {
      const full = resolve(dir, name);
      if (statSync(full).isDirectory()) {
        yield* walkHtmlFiles(full);
      } else if (name.endsWith('.html')) {
        yield full;
      }
    }
  }

  function* walkFeedFiles(dir: string): IterableIterator<string> {
    if (!existsSync(dir)) return;
    const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
    for (const name of readdirSync(dir)) {
      const full = resolve(dir, name);
      if (statSync(full).isDirectory()) {
        yield* walkFeedFiles(full);
      } else if (name === 'feed.xml') {
        yield full;
      }
    }
  }

  it('no /tags/ HTML page contains a data/obsidian/papers/ reference', () => {
    const tagsDir = resolve(distRoot, 'tags');
    if (!existsSync(tagsDir)) return; // build not yet run in this test session
    for (const f of walkHtmlFiles(tagsDir)) {
      const content = readFileSync(f, 'utf-8');
      expect(content, `${f}: contains vault PDF reference`).not.toMatch(/data\/obsidian\/papers/);
      // Also catch raw .pdf hrefs that aren't via the vault path.
      expect(content, `${f}: contains a .pdf href`).not.toMatch(/href="[^"]*\.pdf"/);
    }
  });

  it('no /tags/ RSS feed contains a vault PDF reference', () => {
    const tagsDir = resolve(distRoot, 'tags');
    if (!existsSync(tagsDir)) return;
    for (const f of walkFeedFiles(tagsDir)) {
      const content = readFileSync(f, 'utf-8');
      expect(content, `${f}: contains vault PDF reference`).not.toMatch(/data\/obsidian\/papers/);
      expect(content, `${f}: contains a .pdf URL`).not.toMatch(/\.pdf</);
    }
  });

  it('no /api/v1/tag/ JSON response contains a vault PDF reference', () => {
    const tagApiDir = resolve(distRoot, 'api/v1/tag');
    if (!existsSync(tagApiDir)) return;
    const { readdirSync } = require('node:fs') as typeof import('node:fs');
    for (const name of readdirSync(tagApiDir)) {
      if (!name.endsWith('.json')) continue;
      const full = resolve(tagApiDir, name);
      const content = readFileSync(full, 'utf-8');
      expect(content, `${full}: contains vault PDF reference`).not.toMatch(/data\/obsidian\/papers/);
      expect(content, `${full}: contains pdf_path field`).not.toMatch(/"pdf_path"/);
    }
  });
});

// v0.14 T4 — the OG share-image generator. The card is synthesized TEXT only
// (wordmark, date, top-line, verdict label, handle). It must NEVER reach for a
// study's figure or slide pixels, or a copyrighted/curator-private image could
// be baked into a publicly-served PNG. Structural lock on the generator source.
describe('OG share image publish boundary (v0.14 T4)', () => {
  const root = resolve(process.cwd());

  it('share-image.ts never references a figure / slide / image source', () => {
    const src = readFileSync(resolve(root, 'src/lib/share-image.ts'), 'utf-8');
    // No CODE reference to a figure/slide source (bare words in a comment are
    // fine; these are the real code-shaped accessors + image hosts).
    expect(src).not.toMatch(/studyFigures|\.figures\b|\/slides\/|slide-photos|slide_uploads|pbs\.twimg/i);
    // The only file it reads is the vendored Newsreader font; it reads no image.
    expect(src).toMatch(/og-fonts/);
    expect(src).not.toMatch(/\.(png|jpg|jpeg|webp|svg)['"]/i);
  });

  it('EVERY /og/ endpoint passes only text fields to the renderer', () => {
    // Glob, not a hardcoded list: a future OG endpoint (e.g. a per-study card)
    // that fed a figure URL into the card must be auto-covered by this guard.
    const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
    const ogDir = resolve(root, 'src/pages/og');
    function* walk(dir: string): IterableIterator<string> {
      for (const name of readdirSync(dir)) {
        const full = resolve(dir, name);
        if (statSync(full).isDirectory()) yield* walk(full);
        else if (name.endsWith('.png.ts')) yield full;
      }
    }
    const endpoints = [...walk(ogDir)];
    expect(endpoints.length).toBeGreaterThanOrEqual(3); // default + date + site
    for (const ep of endpoints) {
      const src = readFileSync(ep, 'utf-8');
      expect(src, `${ep}: references a figure/slide source`).not.toMatch(/studyFigures|\.figures\b|\/slides\/|slide-photos|pbs\.twimg/i);
    }
  });
});

// v0.33: the effect-size mark's input surface.
//
// The mark draws numbers onto a public page. Its ONLY legitimate inputs are
// primary_endpoint (already validated grounded at build) and, from slice 2,
// details[].table. It must never read the local-only figure fields — those are
// OCR of copyrighted figures, and redrawing them into a published SVG would move
// that content across the publish boundary while still passing the field-grep
// guards above, because the pixels are derived rather than copied.
//
// Structurally safe today (those fields never enter the artifact at all), so
// this pins the SHAPE: the module must not reference them, and the component
// must receive a narrow typed datum rather than the whole study object.
describe('effect-size mark input surface (v0.33)', () => {
  const root = resolve(process.cwd());
  const FORBIDDEN = ['figure_ocr_md', 'figure_structured_md', 'fulltext_excerpt_md'];

  it('the parser never references a local-only field', () => {
    const src = readFileSync(resolve(root, 'src/lib/effect-size.ts'), 'utf-8');
    for (const field of FORBIDDEN) {
      expect(src).not.toContain(field);
    }
  });

  it('the renderer never references a local-only field', () => {
    const src = readFileSync(resolve(root, 'src/components/EffectMark.astro'), 'utf-8');
    for (const field of FORBIDDEN) {
      expect(src).not.toContain(field);
    }
  });

  it('the renderer takes a narrow datum, never the whole study object', () => {
    // A component handed `study` could reach anything a future artifact carries.
    // Its props must stay {datum, domain}.
    const src = readFileSync(resolve(root, 'src/components/EffectMark.astro'), 'utf-8');
    const props = src.match(/interface Props \{[\s\S]*?\}/);
    expect(props).not.toBeNull();
    expect(props![0]).toContain('datum');
    expect(props![0]).toContain('domain');
    expect(props![0]).not.toMatch(/\bstudy\b/);
    expect(props![0]).not.toMatch(/DigestStudy/);
  });

  it('the parser reads only the primary endpoint, not arbitrary study fields', () => {
    const src = readFileSync(resolve(root, 'src/lib/effect-size.ts'), 'utf-8');
    // PrimaryEndpointLike is the whole input contract; nothing wider.
    expect(src).toContain('PrimaryEndpointLike');
    expect(src).not.toMatch(/import .*DigestStudy/);
  });
});

// v0.65: card-head quotes. A card_brief / design_brief `quotes` list and the
// exclusion anchors are verbatim source spans, full text included, so they
// are the same IP boundary as fulltext_excerpt_md. They exist only inside the
// build: buildDigest strips them before returning, and writeArtifact strips
// again before disk, so no artifact, API file, search index, feed or Obsidian
// note can carry one.
describe('card-head quote publish boundary (v0.65)', () => {
  const root = resolve(process.cwd());
  const QUOTE_KEYS = new Set(['quotes', 'quote', 'anchor', 'span', 'terms']);

  function briefKeys(obj: unknown, acc: string[] = [], inBrief = false): string[] {
    if (Array.isArray(obj)) {
      for (const v of obj) briefKeys(v, acc, inBrief);
    } else if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (inBrief && QUOTE_KEYS.has(k)) acc.push(k);
        briefKeys(v, acc, inBrief || k === 'card_brief' || k === 'design_brief');
      }
    }
    return acc;
  }

  it('no committed artifact carries a quote or anchor inside card_brief / design_brief', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs');
    const dir = resolve(root, 'data/digests');
    for (const n of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const leaks = briefKeys(JSON.parse(readFileSync(resolve(dir, n), 'utf-8')));
      expect(leaks, `${n} leaks card-head quotes`).toEqual([]);
    }
  });

  it('the deep walk catches a quote when one is present (guard is exercised)', () => {
    expect(briefKeys({ digest: { sites: [{ studies: [{ card_brief: { share_line: { text: 'x', quotes: ['y'] } } }] }] } })).toEqual(['quotes']);
    expect(briefKeys({ design_brief: { arms: [{ n: { text: '5', quotes: ['five'] } }] } })).toEqual(['quotes']);
  });

  it('buildDigest strips quotes before returning, and writeArtifact before disk', () => {
    const pipeline = readFileSync(resolve(root, 'src/lib/llm-pipeline.ts'), 'utf-8');
    const ret = pipeline.indexOf('top_line: synthesis.top_line,');
    expect(pipeline.lastIndexOf('stripPublishedQuotes({ sites: sitesWithSourceIds });', ret)).toBeGreaterThan(0);
    const builder = readFileSync(resolve(root, 'build/digest-builder.ts'), 'utf-8');
    const w = builder.indexOf('function writeArtifact');
    const strip = builder.indexOf('stripPublishedQuotes(artifact.digest);', w);
    const write = builder.indexOf('writeFileAtomic(jsonPath', w);
    expect(strip).toBeGreaterThan(w);
    expect(strip).toBeLessThan(write);
  });

  it('a grounded loop card with quotes comes out of stripPublishedQuotes with none', async () => {
    const { LOOP, groundFixture } = await import('./helpers/card-brief-fixtures.ts');
    const { stripPublishedQuotes } = await import('../src/lib/llm-pipeline.ts');
    for (const f of Object.values(LOOP)) {
      const { design, card } = groundFixture(f);
      const digest = { sites: [{ studies: [{ name: f.name, design_brief: design.brief, card_brief: card.brief }] }] };
      expect(briefKeys(digest).length, `${f.id} has quotes before the strip`).toBeGreaterThan(0);
      stripPublishedQuotes(digest as never);
      expect(briefKeys(digest), f.id).toEqual([]);
    }
  });
});
