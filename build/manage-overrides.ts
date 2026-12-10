// CLI: manage a date's durable digest overrides (data/overrides/<date>.json).
//
// build:day regenerates data/digests/<date>.json from scratch via the LLM, so
// hand-edits there are lost on the next rebuild. This sidecar is applied at
// build time instead, so suppressions and text edits persist.
//
// Usage:
//   npm run override -- --date=2026-05-20 --list
//   npm run override -- --date=2026-05-20 --suppress=<slug>
//   npm run override -- --date=2026-05-20 --unsuppress=<slug>
//   npm run override -- --date=2026-05-20 --edit=<slug> --tldr="..." [--name="..."] [--nct=NCT...]
//   npm run override -- --date=2026-05-20 --edit=<slug> --curator-note="Your take on this study."
//   npm run override -- --date=2026-05-20 --edit=<slug> --interpretation="..."   # empty clears it
//   npm run override -- --date=2026-05-20 --edit=<slug> --size="N=1166, 47 hospitals" --arms="Arm A | Arm B"   # empty clears; the study type is --methodology
//   npm run override -- --date=2026-05-20 --edit=<slug> --curator-note=    # empty clears the note
//   npm run override -- --date=2026-05-20 --edit=<slug> --modality=radiation [--intent=palliative] [--methodology=phase-3-rct]
//   npm run override -- --date=2026-05-20 --edit=<slug> --modality=    # empty value clears the LLM emission
//   npm run override -- --date=2026-05-20 --top-line="..." [--digest-tldr="..."]
//   npm run override -- --date=2026-05-20 --clear
//
// v0.13 (trials to watch):
//   # hide all "trials watching" trials for a study
//   npm run override -- --date=2026-05-20 --related-trials-suppress=<slug>
//   # hide trials under one specific open question (text must be exact)
//   npm run override -- --date=2026-05-20 --related-trials-suppress=<slug> \
//     --question="Optimal sequencing vs cabazitaxel"
//   # pin a curator-vetted set; --json is the array of trial objects
//   npm run override -- --date=2026-05-20 --related-trials-set=<slug> \
//     --json='[{"nct":"NCT05123456","brief_title":"...","overall_status":"RECRUITING",
//              "phase":["PHASE3"],"enrollment_count":1200,"primary_completion_date":"2027-03",
//              "brief_summary":null,"conditions":[],"interventions":[],
//              "eligibility_brief":null,"answers_question":"Optimal sequencing vs cabazitaxel",
//              "relevance_phrase":"head-to-head darolutamide vs enzalutamide"}]'
//   # remove ALL related-trials overrides for one slug
//   npm run override -- --date=2026-05-20 --related-trials-clear=<slug>
//
// For complex edits (bullets, tables, verdict), hand-edit the JSON file: each
// key under "edits" is a study slug; provided fields replace the generated ones.
// After any change: npm run build:day -- --date=<date> && npm run build
import { readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { writeFileAtomic } from '../src/lib/atomic-write.ts';
import { resolve, dirname } from 'node:path';
import {
  overridesPath,
  parseTagFlag,
  type DigestOverrides,
  type RelatedTrialsOverride,
  type StudyEdit,
  type TagFlagField,
} from '../src/lib/digest-overrides.ts';
import type { RelatedTrial } from '../src/lib/llm-pipeline.ts';
import type { ModalityTag, IntentTag, MethodologyTag } from '../src/lib/tags.ts';

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const a of argv.slice(2)) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) out[m[1]!] = m[2] ?? true;
  }
  return out;
}

function readOverrides(path: string): DigestOverrides {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, 'utf8')) as DigestOverrides;
}

function writeOverrides(path: string, ov: DigestOverrides): void {
  if (!existsSync(dirname(path))) mkdirSync(dirname(path), { recursive: true });
  // Atomic, for the same reason saveOverrides is: a torn sidecar fails
  // JSON.parse, loadOverrides reads that as "no overrides", and every
  // suppression on the date silently stops applying. This CLI is the curator's
  // primary way to suppress a card, so it is the last writer that should have
  // been left on a plain write.
  writeFileAtomic(path, JSON.stringify(ov, null, 2) + '\n');
}

// v0.50: record WHAT the targeted study is, not just the slug it currently has.
//
// Every override key is a slug, and a slug comes from the name Phase 1 wrote, so
// a rebuild renames studies and the override silently stops matching. That cost
// three republished duplicates in v0.49.0. Capturing the NCT and name here gives
// applyOverrides something durable to re-point with.
//
// Best-effort: a date with no built digest yet (or a slug that matches nothing)
// simply records nothing, and the override still works by slug as before.
function captureIdentity(ov: DigestOverrides, date: string, slug: string): void {
  const digestPath = resolve('data/digests', `${date}.json`);
  if (!existsSync(digestPath)) return;
  try {
    const art = JSON.parse(readFileSync(digestPath, 'utf8')) as {
      digest: {
        sites: Array<{ studies: Array<{ name: string; slug?: string; nct?: string | null }> }>;
        meta?: { dropped?: Array<{ slug: string; name: string }> };
      };
    };
    const study = art.digest.sites
      .flatMap((x) => x.studies)
      .find((st) => st.slug === slug);
    if (study) {
      ov.identity = { ...(ov.identity ?? {}), [slug]: { nct: study.nct ?? null, name: study.name } };
      console.log(`  identity recorded: ${study.name}${study.nct ? ` (${study.nct})` : ''}`);
      return;
    }
    // Already suppressed, so it is gone from `sites` — but the build records
    // what it dropped, which still carries the name. Without this, re-adding a
    // suppression for an already-hidden study records no identity and the
    // override stays as fragile as before.
    const dropped = (art.digest.meta?.dropped ?? []).find((d) => d.slug === slug);
    if (dropped) {
      ov.identity = { ...(ov.identity ?? {}), [slug]: { nct: null, name: dropped.name } };
      console.log(`  identity recorded from meta.dropped: ${dropped.name}`);
    }
  } catch {
    /* a malformed artifact must not block writing the override */
  }
}

function printStudySlugs(date: string): void {
  const digestPath = resolve('data/digests', `${date}.json`);
  if (!existsSync(digestPath)) {
    console.log('\n(no built digest yet — run build:day to see study slugs)');
    return;
  }
  const art = JSON.parse(readFileSync(digestPath, 'utf8')) as {
    digest: { sites: Array<{ disease_site: string; studies: Array<{ name: string; slug?: string }> }> };
  };
  console.log('\nStudies in the current build (target these slugs):');
  for (const s of art.digest.sites) {
    for (const st of s.studies) {
      console.log(`  [${s.disease_site}] ${st.slug ?? '(no slug)'} — ${st.name}`);
    }
  }
}

function main(): void {
  const args = parseArgs(process.argv);
  const date = typeof args.date === 'string' ? args.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error(
      'Usage: npm run override -- --date=YYYY-MM-DD ' +
        '[--list | --suppress=slug | --unsuppress=slug | --edit=slug (--tldr=.. --name=.. --nct=.. --curator-note=.. --interpretation=..) | --top-line=.. --digest-tldr=.. | --clear]',
    );
    process.exit(1);
  }
  const path = overridesPath(date);

  if (args.clear) {
    if (existsSync(path)) {
      rmSync(path);
      console.log(`Removed ${path}`);
    } else {
      console.log('No overrides file to clear.');
    }
    return;
  }

  const ov = readOverrides(path);

  // --list (or a bare --date) just inspects current state.
  const onlyDate = Object.keys(args).length === 1 && typeof args.date === 'string';
  if (args.list || onlyDate) {
    console.log(`Overrides for ${date}:`);
    console.log(JSON.stringify(ov, null, 2));
    printStudySlugs(date);
    return;
  }

  let changed = false;

  if (typeof args.suppress === 'string') {
    const set = new Set(ov.suppress ?? []);
    set.add(args.suppress);
    ov.suppress = [...set];
    captureIdentity(ov, date, args.suppress);
    changed = true;
    console.log(`+ suppress ${args.suppress}`);
  }

  if (typeof args.unsuppress === 'string') {
    ov.suppress = (ov.suppress ?? []).filter((s) => s !== args.unsuppress);
    if (ov.suppress.length === 0) delete ov.suppress;
    // Drop the identity too, unless another override still targets that slug.
    if (ov.identity && !ov.edits?.[args.unsuppress] && !ov.related_trials?.[args.unsuppress]) {
      delete ov.identity[args.unsuppress];
      if (Object.keys(ov.identity).length === 0) delete ov.identity;
    }
    changed = true;
    console.log(`- suppress ${args.unsuppress}`);
  }

  if (typeof args.edit === 'string') {
    const slug = args.edit;
    captureIdentity(ov, date, slug);
    const edit: StudyEdit = { ...(ov.edits?.[slug] ?? {}) };
    if (typeof args.tldr === 'string') edit.tldr = args.tldr;
    if (typeof args.name === 'string') edit.name = args.name;
    if (typeof args.nct === 'string') edit.nct = args.nct;
    // v0.27: curator's own study-level note (human editor's voice, rendered as
    // its own callout). Empty value clears it (mapped to null).
    if (typeof args['curator-note'] === 'string') {
      edit.curator_note = args['curator-note'].trim() === '' ? null : args['curator-note'];
    }
    // v0.45: the long-form interpretation. Editable because it is by far the
    // longest thing Phase 2 writes, so a single ungrounded clause in it should
    // be fixable without re-running a study agent. Empty value clears it, which
    // is also how you retract one wholesale.
    if (typeof args.interpretation === 'string') {
      edit.interpretation = args.interpretation.trim() === '' ? null : args.interpretation;
    }
    // v0.64: the card head's size line and arms. --size= and --arms= each
    // replace ONE half and record only that half, so the other half keeps the
    // generated value at build (applyOverrides merges a partial brief). Arms are
    // separated by " | ". Empty values clear that half.
    if (args.size === true || args.arms === true) {
      console.error('Error: --size and --arms need a value (--size="N=120" or --size= to clear).');
      process.exit(1);
    }
    if (typeof args.size === 'string' || typeof args.arms === 'string') {
      const prior = (edit.design_brief ?? {}) as Partial<{ size: string | null; arms: string[] }>;
      const next: Partial<{ size: string | null; arms: string[] }> = { ...prior };
      if (typeof args.size === 'string') next.size = args.size.trim() || null;
      if (typeof args.arms === 'string') next.arms = args.arms.split('|').map((a) => a.trim()).filter(Boolean);
      edit.design_brief = next as { size: string | null; arms: string[] };
    }
    // v0.10: tag field overrides. parseTagFlag (shared with the unit tests
    // and with applyOverrides' sidecar-validation layer) handles case
    // normalization, bareword detection, whitespace-only typo guard, and
    // enum validation. Single source of truth for the rules so the CLI and
    // sidecar paths can't drift.
    const tagFields: ReadonlyArray<{ flag: string; field: TagFlagField }> = [
      { flag: 'modality', field: 'modality' },
      { flag: 'intent', field: 'intent' },
      { flag: 'methodology', field: 'methodology' },
    ];
    for (const { flag, field } of tagFields) {
      if (!(flag in args)) continue;
      const result = parseTagFlag(field, args[flag]);
      if (!result.ok) {
        console.error(`Error (--edit=${slug} on ${date}): ${result.error}`);
        process.exit(1);
      }
      if (field === 'modality') edit.modality = result.value as ModalityTag | null;
      else if (field === 'intent') edit.intent = result.value as IntentTag | null;
      else if (field === 'methodology') edit.methodology = result.value as MethodologyTag | null;
    }
    ov.edits = { ...(ov.edits ?? {}), [slug]: edit };
    changed = true;
    console.log(`~ edit ${slug}: {${Object.keys(edit).join(', ')}}`);
  }

  if (typeof args['top-line'] === 'string' || typeof args['digest-tldr'] === 'string') {
    ov.digest = { ...(ov.digest ?? {}) };
    if (typeof args['top-line'] === 'string') ov.digest.top_line = args['top-line'];
    if (typeof args['digest-tldr'] === 'string') ov.digest.tldr = args['digest-tldr'];
    changed = true;
    console.log(`~ digest: {${Object.keys(ov.digest).join(', ')}}`);
  }

  // v0.13: trials-to-watch overrides.
  // Mutual exclusion: suppress + set + clear on the same slug are
  // contradictory in one invocation. Catch this before either write so a
  // fat-finger doesn't silently apply the last branch and lose the others
  // (claude PR-3 MEDIUM #7).
  const rtFlagCount =
    (typeof args['related-trials-suppress'] === 'string' ? 1 : 0) +
    (typeof args['related-trials-set'] === 'string' ? 1 : 0) +
    (typeof args['related-trials-clear'] === 'string' ? 1 : 0);
  if (rtFlagCount > 1) {
    console.error(
      'Error: only one of --related-trials-suppress / --related-trials-set / --related-trials-clear per invocation.',
    );
    process.exit(1);
  }
  // --json without --related-trials-set is a useless input on this CLI;
  // surface it as an explicit error instead of silently no-op'ing (codex
  // PR-3 P3).
  if (
    typeof args.json === 'string' &&
    typeof args['related-trials-set'] !== 'string'
  ) {
    console.error('Error: --json is only valid alongside --related-trials-set=<slug>.');
    process.exit(1);
  }

  if (typeof args['related-trials-suppress'] === 'string') {
    const slug = args['related-trials-suppress'];
    const question = typeof args.question === 'string' ? args.question.trim() : '';
    const next: RelatedTrialsOverride = question
      ? { kind: 'suppress', questions: [question] }
      : { kind: 'suppress' };
    ov.related_trials = { ...(ov.related_trials ?? {}), [slug]: next };
    changed = true;
    console.log(`+ related-trials-suppress ${slug}${question ? ` (question: "${question}")` : ' (all)'}`);
  }

  if (typeof args['related-trials-set'] === 'string') {
    const slug = args['related-trials-set'];
    const jsonRaw = typeof args.json === 'string' ? args.json : '';
    if (!jsonRaw) {
      console.error(`Error: --related-trials-set=${slug} requires --json='[...]'`);
      process.exit(1);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonRaw);
    } catch (err) {
      console.error(`Error: --json could not be parsed: ${(err as Error).message}`);
      process.exit(1);
    }
    if (!Array.isArray(parsed)) {
      console.error('Error: --json must be a JSON array of RelatedTrial objects');
      process.exit(1);
    }
    const next: RelatedTrialsOverride = { kind: 'set', trials: parsed as RelatedTrial[] };
    ov.related_trials = { ...(ov.related_trials ?? {}), [slug]: next };
    changed = true;
    console.log(`+ related-trials-set ${slug} (${parsed.length} trials; build-time validation will WARN on rejects)`);
  }

  if (typeof args['related-trials-clear'] === 'string') {
    const slug = args['related-trials-clear'];
    const map = { ...(ov.related_trials ?? {}) };
    if (slug in map) {
      delete map[slug];
      changed = true;
      console.log(`- related-trials override cleared for ${slug}`);
    } else {
      console.log(`No related-trials override to clear for ${slug}`);
    }
    if (Object.keys(map).length === 0) {
      delete ov.related_trials;
    } else {
      ov.related_trials = map;
    }
  }

  if (!changed) {
    console.log('No changes specified. Use --list to inspect available slugs.');
    return;
  }

  writeOverrides(path, ov);
  console.log(`\nWrote ${path}`);
  console.log(`Apply with: npm run build:day -- --date=${date} && npm run build`);
}

main();
