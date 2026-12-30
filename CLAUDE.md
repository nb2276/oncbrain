# CLAUDE.md — oncbrain project guide

Project-level context for AI agents (Claude Code and others) working on this codebase. Read this before making changes.

## What this is

**oncbrain** is a curated AI-summarized digest of oncology meeting research and published studies. A single oncologist sends sources from major meetings (ASCO, ESMO, ASTRO, AACR, plus subspecialty meets) and from the published literature: conference tweets, paper links (DOI/PubMed/journal pages), trade-press articles (ASCO Post, OncLive, UroToday, …), full-text PDFs, and slide photos. An AI pipeline analyzes them with comparative literature context and a standard-of-care verdict, and the output ships as a static site (plus an RSS feed + JSON API) at **https://oncbrain.oncologytoolkit.com**.

The site is organized by disease site (`/sites/breast/`, `/sites/prostate/`, etc.) and by date (`/2026-05-17/`). Each study gets a per-study TL;DR with effect sizes verbatim, then bullets that include comparisons to recent / historic literature and methodological critique when warranted.

Audience: oncology subspecialists. Tone: subspecialist-to-subspecialist, peer-review register, terse.

## Pipeline at a glance

```
Telegram bot ─┐  pull:telegram        enrich:inbox
 tweets,      ├─▶ inbox_items queue ─▶  oEmbed · PubMed · Crossref ·  ─▶ SQLite (oncbrain.db)
 papers,      │                         meeting-portal abstract ·        bookmarks / papers / slides
 PDFs, slides │                         PDF text + Apple Vision OCR
admin form ───┤                               │
watch:doi +   │  nightly: a watched DOI gains a Crossref abstract,
conf:abstracts┘  or a portal match is DM'd for the curator to confirm
                                              ▼
                              build:day ─▶ 3-phase LLM (group → study agent →
                                synthesis) + SOC verdict + literature comparison
                                → card-head gates (v0.65): every number, exclusion,
                                  arm and chart value in its own verbatim quote,
                                  else withheld; quotes stripped before writing
                                → comparator grounding gate (withhold a number
                                  attached to an unsourced trial)
                                → trial lineage (update / new-card / duplicate;
                                  auto-suppress DEFAULT OFF)
                                              │
                              data/digests/<date>.json    (committed)   ─┐
                              data/obsidian/<date>.md      (committed)    ├─▶ git push ─▶ DO (~40s)
                              data/obsidian/papers/...     (gitignored)   ┘
                                              │
                              astro build ─▶ HTML + /feed.xml + /api/v1/*.json
                                              → oncbrain.oncologytoolkit.com
```

Admin + Telegram poller + build run locally only. The deployed site is pure static HTML.

## Stack

- **Runtime**: Node 22+ (homebrew at `/opt/homebrew/bin/node`). Bun also installed at `~/.bun/bin/bun` (used by gstack browse binary).
- **Static SSG**: Astro 6.3 (TypeScript strict)
- **Admin server**: Hono 4 (localhost only, on port 3001)
- **DB**: better-sqlite3 (synchronous), file at `./oncbrain.db`
- **LLM**: Anthropic Claude Sonnet via `@anthropic-ai/sdk` OR via `claude -p` (subscription path). v0.8 PR2: also called at *enrichment* time (not just build) to extract metadata from PDF text.
- **Tests**: Vitest (2993 tests across 152 files as of v0.66). `test/global-setup.ts` builds `dist/` once before collection when the artifacts are absent or stale, so `npm test` is correct cold or warm.
- **Theme**: dark by default with a light opt-in (v0.30). All colors come from CSS custom properties in `Base.astro` (`:root` dark, `:root[data-theme='light']` override) — a hardcoded hex in a component breaks one theme. See `DESIGN.md → Color`.
- **PDF ingestion** (v0.8 PR2): poppler (`brew install poppler`) provides `pdftotext` (text layer) + `pdftoppm` (rasterize scanned pages for Apple Vision OCR) + `pdfimages` (v0.15: locate figure pages). No npm dep. A missing binary yields a clear Telegram reply, not a crash.
- **Figure OCR** (v0.15, Path A): for a text-layer PDF, `pdfimages -list` finds the pages carrying a real figure (large raster image) and `pdftoppm`→Vision OCRs just those, capturing numbers printed *inside* figures (subgroup medians, forest-plot estimates, n-at-risk, image-rendered tables) that `pdftotext` can't see. Stored in `papers.figure_ocr_md` (local-only, never published — same IP boundary as `fulltext_excerpt_md`) and fed to the Phase 2 study agent as labeled lower-confidence source so it can *ground* a figure-locked magnitude instead of flagging it missing. Backfill the back catalog with `npx tsx build/backfill-figure-ocr.ts`.
- **Grounded figure extraction** (v0.20, Vision + Qwen → Opus): a structured layer on top of the raw figure OCR. The figure page goes to *both* Apple Vision (high recall) and a local Qwen2.5-VL (`qwen2.5vl:7b` via an Ollama HTTP server — clean per-panel structure + honest "not legible"), and Opus reconciles the two into per-panel markdown (KM / cumulative-incidence / forest plots / image-rendered tables). A deterministic **grounding gate** then audits the *whole* merged output: if any number isn't in the figure's own Vision OCR token stream it **withholds the entire merge and falls back to raw OCR**, so a fabricated magnitude can't reach the digest. Grounding is role-aware for percentage/CI labels (a "95% CI" claim must match a printed "95%"). Stored in `papers.figure_structured_md` (local-only, same IP boundary as `figure_ocr_md`; guarded out of the published artifact + JSON API by `test/publish-boundary.test.ts`) and fed to the Phase 2 study agent as the *preferred* figure-number source over `figure_ocr_md`. Runs in PDF enrichment only when the paper has figure pages **and** a local Qwen/Ollama is reachable (`isQwenAvailable()`); a machine without Ollama just keeps `figure_ocr_md` and loses nothing. Kill switch `FIGURE_STRUCTURED=off`; reconcile model is Opus by default, override with `FIGURE_RECONCILE_MODEL`; `QWEN_MODEL` / `OLLAMA_HOST` configurable. Run one manually with `npm run figure-extract`.
- **Deploy**: DigitalOcean App Platform, static-site free tier, GitHub auto-deploy from `main`

## Conventions

- **Never `git add -A`** in this repo. There are publish-on-push data files (`data/digests/*.json`, `data/obsidian/*.md`) that mix code commits with content publishes. Stage explicit paths. (See `~/.claude/projects/.../memory/feedback_staging.md`.)
- **Voice + framing rules live in `VOICE.md`.** Read that before writing UI copy, error messages, button labels, commit messages, or editing the Phase 1/2/3 prompts. VOICE.md covers: audience, register, approved/banned vocabulary, the em-dash ban, effect-size-verbatim rule, bullet emoji vocabulary, source-type pills, framing principles. Build-time analyst LLM reads it too via `{{VOICE}}` substitution in `prompts/digest-v5-*.txt`.
- **Mobile-first.** Newsreader serif body, warm off-white (#f7f5f0) background. Viewport-responsive. Designed for 90-second scanning by a busy subspecialist. Visual design details in `DESIGN.md`.

## Key commands

```bash
# Ingestion
npm run pull:telegram           # drain @oncbrain_bot DMs into the inbox_items queue (offset-safe, no enrichment)
npm run enrich:inbox            # process the queue: tweet→oEmbed, paper→PubMed/Crossref, PDF→text/OCR + figure-structure + vault filing
npm run figure-extract -- --image=<png> [--json] [--model=...]            # v0.20: grounded figure extraction (Vision+Qwen→Opus) on one image
npm run figure-extract -- --pdf=<pdf> --page=<n> [--dpi=300] [--json]     # or one PDF page (poppler renders it); Ollama is optional — Vision-only without it
npm run backfill:facets                                                  # v0.53: classify report_facet/maturity on sources ingested before lineage. Metadata only — never suppresses. --id / --date / --slug / --dry-run / --force
npm run backfill:pmc-oa-figures                                          # v0.24: OCR PMC open-access figure images for papers ingested via PMID/DOI/PMC (no PDF). --id / --date / --force. Non-OA papers skipped.
npm run admin                   # localhost:3001 admin form (date picker, conference tag, manual paste fallback)

# Build
npm run build:day               # rebuild today's digest
npm run build:day -- --date=2026-05-17
npm run build:day -- --backfill # rebuild every date that has bookmarks
npm run build:day -- --dry-run  # no LLM call, see what would happen
npm run rebuild:queued          # v0.23: rebuild PAST dates the enrichment layer flagged after a richer re-send (full-paper PDF merged figures onto an abstract-only study, late slide); drains rebuild_queue. --skip=d1,d2 drops already-rebuilt dates. Run by the daily cron.
npm run queue:rebuild -- --date=<date> [--reason="..."]   # v0.57.5: put one date on rebuild_queue. The cron calls it for a date whose own build:day failed, so a session-limited build is retried instead of stranded
npm run watch:doi -- --add-file=<path>   # v0.58.1: bulk-register a DOI-only citation list (a conference abstract booklet, e.g.) whose Crossref record has no abstract yet
npm run watch:doi -- --check [--dry-run] # re-checks nightly (wired into daily-build.sh): promotes on the SAME doi gaining a Crossref abstract; a title-search hit only DMs the curator to confirm, never auto-publishes
npm run watch:doi -- --list | --remove=<doi>
npm run conf:abstracts -- --index | --match [--notify] [--dry-run]   # v0.60: index a meeting portal's abstract listings; match watched DOIs; DM confirm-only candidates (nightly via daily-build.sh)
npm run conf:abstracts -- --meeting=esmo --fetch --numbers=<file|2613O,LBA4,...> [--edition=esmo2026] [--stage] [--priority=N]   # v0.63: ESMO blocks server fetches, so Aside reads each abstract once into data/.cache/conference-abstracts/; --stage queues them on the drip (LBA/oral 3, poster 2, ePoster/TiP 1; PDFs 0). Drip releases file on release night and are DM-only (isDripPaper)
npm run conf:abstracts -- --ingest --url=<portal abstract link> [--doi=<doi>] [--date=YYYY-MM-DD] [--quiet] [--dry-run]   # queue a confirmed portal abstract (then enrich:inbox)
npm run ingest:local -- <file|dir>... [--kind=paper|talk] [--note="..."] [--now]   # v0.61: stage local PDFs, no Telegram; the cron releases INGEST_LOCAL_NIGHTLY (default 5) per night
npm run ingest:local -- --vault --site=<disease-site> <file|dir>...                 # file into the private vault only, no card (protocols, manuals)
npm run ingest:local -- --release [--limit=N] [--date=...] [--dry-run] | --list
npm run build                   # Astro static build

# Durable digest overrides (survive build:day regeneration)
npm run override -- --date=2026-05-20 --list                 # show studies + slugs
npm run override -- --date=2026-05-20 --suppress=<slug>      # drop a study
npm run override -- --date=2026-05-20 --edit=<slug> --tldr="..."  # override text
# v0.13: per-study "Trials to watch" overrides
npm run override -- --date=2026-05-20 --related-trials-suppress=<slug>                   # hide all
npm run override -- --date=2026-05-20 --related-trials-suppress=<slug> --question="..."  # per question
npm run override -- --date=2026-05-20 --related-trials-set=<slug> --json='[...]'         # pin set
npm run override -- --date=2026-05-20 --related-trials-clear=<slug>                       # clear
npm run studio                  # interactive TUI (suppress/edit studies, trials-to-watch, build, ingest) wraps the above via @clack/prompts

# Cross-day duplicate detection (v0.26)
npm run find:dups               # scan published digests for the same trial covered on >1 date (shared NCT + discriminating acronym key); prints suggested --suppress commands. READ-ONLY. --json for tooling
# Also: the enrich-time nudge (notifyPriorCoverage) DMs the curator when a submission matches an earlier study
# (by NCT or acronym) and both cards will publish; reply "drop <date>/<slug>" in Telegram to suppress the earlier
# one (writes a suppress override + queues a rebuild). Never auto-suppresses; default keeps both.

# Deeper analysis (optional config — see "LLM backend")
DIGEST_STUDY_MODEL=opus npm run build:day -- --date=<date>               # Opus on Phase 2 only (works on claude-cli)
DIGEST_THINKING=8000 LLM_BACKEND=api npm run build:day -- --date=<date>  # + Phase 2 extended thinking (api only)
DIGEST_PERSPECTIVE=radonc npm run build:day -- --date=<date>            # specialty lens for Phase 2 (radonc | medonc | your own); see prompts/perspectives/

# Tests + eval
npm test                        # vitest run + the Astro container render tests (vitest.render.config.ts)
npm run eval                    # LLM-as-judge eval (score: factual / clinical / citation / clustering / hallucinations / v0.13 query+trial axes)
npm run quality-eval                                # multi-persona quality review of today's digest
npm run quality-eval -- --date=2026-06-05           # specific day
npm run quality-eval -- --date=2026-06-05 --dry-run # print the persona prompts, no LLM calls
# Reports land at ~/.gstack/projects/nb2276-oncbrain/quality-reports/<date>.md

# Autopilot
npm run cron:install            # macOS launchd job at 01:00 local daily
npm run audit:nightly [-- --notify] [--hours=26] [--no-deploy]   # the nightly audit (last cron step): checks what each step left behind and DMs the curator; report at data/.cache/audit/<date>.md
sudo pmset repeat wakeorpoweron MTWRFSU 00:55:00   # wake laptop 5min before 1am cron (sleep guard)

# Local preview
npm run preview                 # Astro preview (after npm run build)
```

## LLM backend

`LLM_BACKEND` env var:

- `api` — Anthropic API via `@anthropic-ai/sdk`. Requires real `ANTHROPIC_API_KEY`. Supports vision (passes pbs.twimg.com image URLs to Claude as content blocks). Fast (~30s per build). Pay-per-token.
- `claude-cli` — shells out to `claude -p`. Uses Claude Code subscription. No image input (CLI doesn't accept `--image` in `-p` mode), so vision falls back to "Images not accessible" in bullets. Slower (2-5 min per build). No per-call cost. **This is the default for builds** (no per-token cost).

The CLI client (`src/lib/llm-client.ts`) scrubs `ANTHROPIC_API_KEY` from the child process env so a stale or placeholder key can't hijack subscription auth.

**Prompt caching (api):** VOICE.md is sent once as a leading cache-flagged content block (`cache: true` on the `LlmTextBlock`), shared across every phase + study-agent call in a build — so a busy day re-uses one cached VOICE block (~10% billing on hits) instead of re-billing it ~20×. No-op on `claude-cli`.

**Per-phase model + thinking (config, not hardcoded):** each of the three phases
is independently selectable; every per-phase var falls back to `DIGEST_MODEL`,
then the client default (sonnet).
- `DIGEST_MODEL` — model for all phases (default sonnet).
- `DIGEST_GROUPING_MODEL` — Phase 1 (clustering) only. Falls back to `DIGEST_MODEL`.
- `DIGEST_STUDY_MODEL` — Phase 2 (per-study agents) only, the deep step (e.g. `opus` on cli, `claude-opus-4-7` on api). Falls back to `DIGEST_MODEL`.
- `DIGEST_SYNTHESIS_MODEL` — Phase 3 (lede + cross-site TL;DR + open questions) only. Falls back to `DIGEST_MODEL`.
- `DIGEST_THINKING` — Phase 2 extended-thinking token budget (e.g. `8000`). **api backend only** (the builder warns + ignores it on cli). Forces temperature=1 and reserves the budget on top of max_tokens.

**Specialty perspective (Phase 2 lens, config not hardcoded):** `DIGEST_PERSPECTIVE`
selects a subspecialty lens that biases the per-study analysis toward one
reader's decision needs without changing the schema. The value is a profile name
resolved to `prompts/perspectives/<name>.md` and injected into the study-agent
prompt's `{{PERSPECTIVE}}` slot (Phase 2 only; Phases 1 + 3 stay specialty-neutral).
Shipped profiles: `radonc` (foregrounds RT role + magnitude, isolates RT's
contribution from a systemic backbone, surfaces dose/fractionation/target volume
and local-regional endpoints), `medonc` (foregrounds regimen, biomarker gating,
sequencing). Unset / blank / unknown name = no bias (byte-identical to the prior
one-size-fits-all default). The name is sanitized to a single safe path segment.
Set it per-build (`DIGEST_PERSPECTIVE=radonc npm run build:day -- --date=…`) or
make it permanent for manual + cron builds via `.env`. Add a new lens by dropping
a `prompts/perspectives/<name>.md` file (see that dir's README). The lens never
licenses invented numbers: the VOICE no-fabrication rule outranks it, and a
magnitude the lens wants but the source text lacks (e.g. a subgroup HR locked in a
figure) is flagged as missing, not guessed.

## Schema (digest output, v0.7+ study shape)

```ts
DigestOutput {
  top_line: string         // one sentence, headline number
  tldr: string             // 2-3 sentences cross-site
  sites: DigestSite[]      // grouped by disease site enum
}

DigestSite {
  disease_site: string     // slug from disease-sites.ts enum
  intro: string | null
  studies: DigestStudy[]
  open_questions: string[] | null
}

DigestStudy {
  name: string             // specific trial name (PRESTIGE-PSMA, ARANOTE)
  tldr: string             // ONE sentence with headline number
  details: DigestDetail[]  // bullets: string | {text, subdetails} | {text, table}
  nct: string | null
  slug?: string            // v0.6: stable per-study anchor + search id (deriveSlug fallback)
  tweet_ids: number[]      // back-compat synthetic ids
  source_ids?: SourceRef[] // v0.5: typed refs → bookmarks / papers / slide_uploads
  verdict?: StudyVerdict   // v0.7: {soc_implication, rationale, audience} SOC-triage pill
  design_brief?: {size, arms[]} | null  // v0.64: the trial question for the card head. `size` = numbers and counting words only ("N=1166, 47 hospitals"); `arms` = what was compared, one short string per arm (one entry for a single-arm study or a review topic). The Design row is the `methodology` tag label + size (designRowText). The model writes NO design words here: five review rounds broke every attempt to ground free design words in text (src/lib/design-brief.ts header). validateDesignBrief runs post-cache: an unsourced number or a non-counting word withholds `size`; an unsourced number or any design word withholds EVERY arm (placebo/sham allowed only when the source assigns pts to it). Override: --size / --arms. Forced null on a presentation. v0.65 (v2): `arms_head?: G` ("583 randomised to each") and each arm an object {name (EXACT source spelling, shared with the chart and share line), aliases?, regimen: G|null, n: G, n_label}; an n beside a randomised total must equal it or be "analysed"; v1 string arms still parse and keep their shape
  card_brief?: CardBrief | null  // v0.65: the question-first card (src/lib/card-brief.ts). {card_kind (trial|cohort|audit|pooled|modelling|review|consensus|methods|editorial), label_reason: G|null, topic_subject, question, key_point (methods only), who: G|null, fits/not_for/not_yet: {text, anchor: quote|scope|absent}[], not_for_status (build-stamped: listed|none|unavailable), not_yet_label, chart (abstain|ratio_forest|range_axis|dose_rows|icon_array|arm_bars), share_line: G|null, folds {more, sure, compare, methods}: G[]}. G = {text, quotes[]}: every number in text must be in its own verbatim quotes; a plain string carries no digit. validateCardBrief runs post-cache right after validateDesignBrief; the comparator and primary-claim gates scan it too. Quotes and anchors are STRIPPED before any artifact is written (stripPublishedQuotes, in buildDigest and again in writeArtifact): same IP boundary as fulltext_excerpt_md. Present → StudyCard renders CardBrief.astro + one CardChart + three question folds; absent → the v0.64 card, unchanged. Override: clear-only (null). Forced null on a presentation
  record_mismatch?: boolean | null  // v0.65: curator override flag: the source DOI/PMID record is another paper. The link row becomes a PubMed keyword search and the record shows only in a warning line (paper-link.ts); the evidence label reads Unclear
  primary_endpoint?: {name, klass, stat_value, stat_detail} | null  // v0.30: the headline endpoint the "endpoint-forward card" leads with. `klass` is the endpoint class (overall-survival | local-control | surrogate | safety) → a legibility chip (dropped for overall-survival). `stat_value` is the effect size verbatim (e.g. "HR 0.53"), `stat_detail` the CI/detail. Validated grounded (validatePrimaryEndpoint); null when the source has no clean headline stat
  analysis_sections?: {label, body}[]  // v0.30: labeled prose depth sections rendered in the card fold (v0.64 cards: Design · Population & inclusion · Regimen · Radiotherapy · Endpoints · Results · Safety · Limitations · Discussion). v0.66: a legacy fallback of 2-4 short sections; on a card_brief card it renders only where the brief's folds are empty, "Applies to" is dropped (the card head's grounded lines replace it) and there is no "vs leading data" section. Every sentence passes the prose number gate (prose-gate.ts)
  relevant_specialties?: SpecialtyTag[] | null  // v0.31: which subspecialties this study informs (radonc | medonc | surgonc), judged NEUTRALLY (not by modality), ≥1 when set. Renders `data-specialties` on the card → the reader-selectable SpecialtyBar dims off-target cards client-side. Null/absent when unjudged
  significance_by_specialty?: Partial<Record<SpecialtyTag, string>> | null  // v0.32: per-specialty "why it matters" — one grounded 2-3 sentence read per relevant specialty, from that reader's decision lens (radonc: dose/target/local control; medonc: regimen/biomarker; surgonc: resectability/margin). StudyCard renders the default `significance` visible + a hidden variant block per key; the SpecialtyBar swaps to the reader's picked specialty's read. Null for a single-specialty study or when nothing specialty-specific is additive
  significance?: string | null  // v0.22: perspective-framed "Why it matters" prose (2-4 sentences). The ONE long-form surface on the card, an always-visible callout under the verdict. Generated by Phase 2 under the active DIGEST_PERSPECTIVE lens; surfaces the subtle additive figure/table/results detail the terse bullets drop and names the decision it moves. Grounded (no-fabrication outranks the lens); abstains (null) when nothing additive. Heading carries significance_perspective
  significance_perspective?: string | null  // v0.22: lens display label ("Radiation oncology") stamped at build from DIGEST_PERSPECTIVE; drives the "WHY IT MATTERS · {label}" heading. Null when no perspective set (generic heading) or no significance
  content_type?: ContentType  // v0.16: 'study_report' (default, absent) | 'review' | (v0.59) 'presentation'; decided at Phase 1. A review or presentation carries NO verdict (stripped at build) and renders discussed_trials instead of a numbers-first card. isNonStudyContent() is the one predicate for both
  presentation?: {speaker, summary, critique[]} | null  // v0.59: a speaker's talk (slides shared on X). summary = what the talk argued; critique = the adversarial read (2-4 points on where the argument is weakest). speaker only when the sources print the name. groundPresentation withholds any sentence with a number not in the sources; the comparator gate audits both fields. A presentation also forces nct/doi/primary_endpoint/consort/methodology null
  supersedes?: {date, slug, stat_value, stat_detail, auto_dropped, declined_reason, droppable} | null
                           // v0.53: the EARLIER card this one supersedes (same trial, same objective, matured). Build-stamped by lineage-pass.ts, never LLM-generated. `auto_dropped` means the removal was QUEUED, not completed — the card links the predecessor only while it is still published, because catchall_document:index.html turns a dead study URL into a 200 home page rather than a 404
  doi?: string | null      // v0.55: the study's own publication DOI. Parallel to `nct`: Phase 2 may emit it and a regex backstop (soleDoiIn — exactly one in the sources, or nothing) fills it in. Stored VERBATIM, not normalized: normalizeDoi lowercases, which is right for identity and wrong for a quoted citation
  discussed_trials?: string[] // v0.16: trial acronyms a review names, lifted verbatim. Hard rule: NO NCT is ever inferred/linked for a bare acronym, and a review study itself carries no nct (forced null at parse, v0.audit). v0.17 (T6) DOES deep-link an acronym to a same-date study card the curator approved-resolved from it, via an in-page #slug anchor (discussed_trial_links) — never a clinicaltrials.gov URL. Empty/absent for study reports
}
```

**Disease-site enum** (`src/lib/disease-sites.ts`): 22 slugs covering solid tumors head-to-toe, liquid tumors, oligomet/supportive/safety cross-cutting. Slugs → labels + emojis. LLM picks the most specific site per cluster; unknown slugs map to `other`.

## File layout

```
src/
  lib/
    db.ts                  SQLite schema + queries + migrations (bookmarks, papers, slide_uploads, inbox_items, conferences, settings). v0.53 adds report_facet / maturity / followup_months / trial_acronyms_json to BOTH papers and bookmarks — nullable throughout, and null means "unclassified", which makes the lineage classifier abstain. v0.58.1 adds doi_watch (a DOI-only citation with no abstract yet — see build/doi-watch.ts)
    telegram-ingest.ts     Telegram Bot API: extractTweetUrls / extractPaperPmids / extractPaperUrls / extractPdfDocument / extractSlidePhoto + sendMessage
    inbox-enrichment.ts    Type-dispatched enrichment loop (tweet→bookmark, paper→papers, slide→slides, PDF→papers + v0.15 figure OCR + v0.20 grounded figure structuring when a local Qwen/Ollama is up); E2/E3 replies; cross-day NCT nudge; conference auto-stamp via detectAndEnsureConference
    conference-detect.ts   v0.14.9: detect a major oncology meeting (ASCO/ESMO/ASTRO/ESTRO/AACR/ASH/SABCS + ASCO GU/GI) from a source's hashtags / URL-hosts / prose so bot-ingested sources get a conference_slug. v0.31: added ESTRO + an acronym+year prose form ("ASTRO 2025", "ESTRO 2026") since real abstracts brand that way, not "ASTRO Annual Meeting". v0.62.5: the acronym+year form for every flagship (acronymYear); for ASCO/ESMO/AACR/SABCS/ASH only as BRANDING (line start or "ESMO 2025:"; mid-sentence is a citation). Guarded against a guideline/report/scale word just after the year, a year range and a joined society (GEC-ESTRO, AUA/ASTRO). A prose conflict goes to the EARLIEST mention
    twitter-fetch.ts       oEmbed (text + html) + syndication (images), parallel
    tweet-syndication.ts   Twitter syndication CDN client (token formula derivation)
    pubmed-client.ts       NCBI E-utilities: efetch PubMed metadata + abstract, PMC for Methods/Results
    crossref-client.ts     v0.8 PR1: DOI-keyed metadata via Crossref REST (polite pool)
    conference-abstract.ts v0.60: meeting-portal abstract adapters (ASTRO amportal first): recognise an abstract page URL, parse it (title, number, session, date, presenter, authors, body, NCT; body found by label TEXT not markup), parse the server-rendered listings, and rank listings against a watched DOI's label for CONFIRM-ONLY suggestions. Ingested as papers fetched_via 'conference_abstract', content_hash keyed on host + the trailing numeric abstract id; a DOI is attached only when the curator's message is EXACTLY "<abstract link> <bare journal DOI>" (pairedPortalDoi), which also retires its doi_watch entry. Filed on the presented date when within 60 days. The abstract text is published like a PubMed abstract (curator decision). planNotifications is the pure nightly DM plan (each DOI/candidate pair offered once)
    esmo-fetch.ts          v0.63: browser fetch of ESMO abstracts via Aside (buildAsideScript → `aside repl`), pure helpers (parseEsmoDate, listingsFor confcal/_1/_2, toCached, abstractPriority). The ESMO adapter in conference-abstract.ts is cacheOnly: enrichment reads data/.cache/conference-abstracts/<edition>/<number>.json, never the site (AWS WAF challenge)
    paper-url.ts           v0.8 PR1: classify + extract DOI / journal / PMC paper URLs; trade-press host allowlist (isTradePressUrl). v0.58: extractPaperDois — a BARE DOI with no URL wrapper (an abstract-booklet citation list), which extractPaperUrls can't see (no scheme) and extractPaperPmids won't (no "PMID:" label, and a DOI isn't digits-only). Send several, one per line, in one Telegram message — each inboxes separately
    html-meta.ts           v0.8 PR1: Highwire + OpenGraph meta extraction from journal pages
    doi.ts                 v0.8 PR1: normalizeDoi (single canonicalization) + extractDois
    ssrf-fetch.ts          v0.8 PR1: SSRF-safe HTTPS fetch (private-IP block, per-hop redirect revalidation)
    pdf-text.ts            v0.8 PR2: pdftotext + pdftoppm→Vision OCR fallback (poppler). v0.15: extractPdfFigureOcr — pdfimages-targeted OCR of figure pages (numbers printed inside KM curves / forest plots / image-rendered tables that the text layer can't see). v0.20: rasterizePageToPngs (caller-cleaned page images for the structured pipeline)
    qwen-client.ts         v0.20: local Qwen2.5-VL via an Ollama HTTP server (base64 image, raised num_ctx). isQwenAvailable() probe + FIGURE_STRUCTURED=off kill switch + placeholder/oversize guards. Graceful-degrade, never throws
    figure-extract.ts      v0.20: grounded figure extraction — Vision (recall) + Qwen (structure) → Opus reconcile, with a deterministic role-aware grounding gate that withholds the whole merge to raw OCR if any number isn't in the OCR. extractFigure (image) + extractPdfFigureStructured (PDF page). Output → papers.figure_structured_md (local-only)
    pmc-oa.ts              v0.24: figures for PMC papers ingested WITHOUT a PDF. Tier A (pubmed-client extractFigureCaptions): figure/table captions from the already-fetched nxml → study-agent input. Tier B (this file): for the PMC OPEN-ACCESS subset, query oa.fcgi → download+untar the OA package (host-pinned, tar-slip/bomb-validated) → pick figure images from the nxml → reuse ocrFile + extractFigure (same v0.20 grounding gate) → local-only figure_ocr_md/figure_structured_md. Best-effort, gated (OA subset + macOS Vision + PMC_OA_FIGURES=off kill switch). Non-OA (JCO/Lancet/NEJM) skipped. Backfill: npm run backfill:pmc-oa-figures. v0.25: resolvePmcIdForDoi (NCBI idconv, DOI-verified) so DOI-only OA papers also reach this path.
    html-figures.ts        v0.25: OPT-IN (HTML_FIGURE_OCR=on, default OFF) figure OCR for TRADE-PRESS article pages (UroToday/ASCO Post/OncLive). Extracts figure-candidate <img> URLs from the fetched HTML (same registrable domain, figure-heuristic, positive-signal), fetches each pinned to the article's own domain (SSRF-safe), and emits ONLY the grounded structured extract (Qwen+Opus, never raw OCR) into local-only figure_structured_md. Copyrighted source → grounded-numbers-only by design; trade-press-only to keep the domain-pin safe.
    pdf-meta.ts            v0.8 PR2: LLM metadata extraction from PDF text (+ DOI/PMID regex backstop). v0.65: identity comes from the PDF's own first page (frontMatter, cut at a references heading): a title/DOI the first page does not print came from the reference list and is dropped (paper 285 had been filed as a trial it cites); verifyPdfPmid checks a PMID against PubMed and page 1
    tweet-media-archive.ts v0.59: full-resolution vault copy of every bookmarked post's images at data/obsidian/media/tweets/<date>/<media-key> (gitignored, LOCAL-ONLY like papers/). Path is DERIVED from the pbs.twimg URL (archivedMediaPath), so the Obsidian export embeds slides from the artifact's image_urls with no new column. Runs at enrich + at build for misses; TWEET_MEDIA_ARCHIVE=off kill switch; off under vitest
    pdf-storage.ts         v0.8 PR2: file PDFs to the gitignored Obsidian vault. v0.62: named papers/<site>/<year>-<first author>-<short title>.pdf (vaultBaseName); a DIFFERENT PDF on a taken name gets -2 (freeName), identical bytes reuse the file
    slide-photo-storage.ts Telegram getFile download + magic-byte sniff + disk save
    vision-ocr.ts          Apple Vision OCR (macOS-only); image fetch + caption validator
    trial-lineage.ts       v0.53: the DECISION layer for a trial that comes back — update / new-card / duplicate / unrelated. suppressionBlockers() is the single authorization gate for anything destructive and reports EVERY failing precondition, not the first (mislabelling one blocker as another let the curator DM offer a drop the gate had refused). Owns sameTrialIdentity(), the ONE definition of trial identity, which prior-estimate.ts also calls
    lineage-pass.ts        v0.53: the BUILD-TIME half — reads facets/identity out of the source DB, plans the action, and enforces what the decision layer cannot see: never empty a date (over the whole suppression set plus that date's existing override), never act on a card whose own objective is ambiguous, never act on a card built from >1 substantive source. gateAuthorized (evidence) and autoSuppress (policy) are deliberately separate
    source-facet.ts        v0.53: the LLM half of lineage — what a source REPORTS about its trial (report_facet / maturity / followup_months / its own acronyms), a closed enum written at enrich time. Off-enum parses to null; abstention is a correct answer for a guideline or review
    comparator-grounding.ts v0.54/v0.55: fidelity to source, both directions. withholdUngroundedComparators() drops prose attaching a NUMBER to a trial the sources never mention (scope measured: requiring every named trial to be sourced withheld 105/124 cards); droppedDiseaseStates() WARNS when a card loses a disease-state qualifier its sources state; conflictingState() blocks a related-trials pick whose clinical state contradicts the study's — axis-and-synonym based, and hormone sensitivity is deliberately NOT an axis so sibling watches survive
    rebuild-window.ts      v0.53: queuedAfterBuild() — is a queue entry NEWER than the build that supposedly satisfied it. Lives in its own side-effect-free module because build/rebuild-queued.ts calls main() at module scope, and importing that opened the real DB and could spawn paid builds
    nct-coverage.ts        v0.8 PR3: cross-day NCT coverage index + prior-coverage lookup (carries slug for the v0.26 drop nudge)
    acronym-coverage.ts    v0.26: cross-day coverage index keyed by discriminating acronym (parallels nct-coverage) — powers the acronym duplicate nudge when neither source has an NCT
    study-dedup.ts         v0.26: studyDedupKey (cooperative-group/society-guarded acronym key from a study name) + findCrossDateDuplicates (same trial on >1 date, by NCT + key) + extractTextAcronymKeys. Backs npm run find:dups
    dedup-command.ts       v0.26: parseDedupCommand + executeDedupDrop — the curator "drop <date>/<slug>" Telegram reply → durable suppress override + queued rebuild (never auto-suppresses)
    source-association.ts  NCT + trial-acronym weighted graph; soft Phase 1 clustering hints (exports the acronym blacklist/pattern reused by study-dedup)
    consort.ts             v0.60.1: consortIsCoherent (≥2 arms; arms may not allocate more than a PRINTED randomized total) + randomizedCount. Shared by parseConsort and ConsortFlow so an old artifact can't draw an impossible flow. The randomized total is optional and never summed from the arms
    extract.ts             NCT / PMID / DOI regex + auto-link
    slug.ts / slug-resolve.ts  deriveSlug + per-date slug disambiguation (anchors, search, API)
    llm-client.ts          AnthropicLlmClient + ClaudeCliLlmClient + multimodal blocks
    llm-pipeline.ts        Three-phase pipeline (group → per-study agent → synthesis); DigestInputItem union; verdict parse
    obsidian-export.ts     Markdown export: YAML frontmatter + wikilinks + source-type pills + filed-PDF embed
    feed.ts                v0.8 PR3: RSS 2.0 builder
    api-output.ts          v0.8 PR3: JSON API shapers (digests index, per-study, sanitized per-date)
    digest-data.ts         Astro page data loaders (listDigests, listSiteSummaries, listRecentStudies; v0.21: listStudyPages + StudyPageEntry — one entry per study behind the standalone /study/ page + its OG card)
    digest-overrides.ts    durable per-date overrides: suppress/edit studies, applied at build time (applyOverrides + saveOverrides)
    verdict.ts             v0.9: SOC-implication verdict taxonomy (emoji + label), shared by StudyCard + TriageRail. v0.16: REVIEW_GLYPH (🗞️) + railEmojiForStudy (verdict emoji, else 🗞️ for a review, v0.59 🎤 PRESENTATION_GLYPH for a presentation, else neutral dot)
    content-type.ts        v0.16: study content_type (study_report | review | v0.59 presentation); v0.59 adds isNonStudyContent + parsePresentation + groundPresentation — first-class, orthogonal to methodology + verdict; parseContentType + stripReviewVerdicts (a review carries no verdict). Classified at Phase 1; NOT a /tags/ namespace
    primary-claim.ts       v0.62.3: "1° EP" / "primary endpoint" / "Primary:" only when the sources state which endpoint was primary (sourceStatesPrimary). Otherwise stripUngroundedPrimaryClaims removes the LABEL across every prose surface, keeping content and numbers. A sentence saying the primary is unstated is a hedge and is kept (HEDGE). Runs in buildDigest next to the comparator gate. Backfill: npx tsx build/backfill-primary-labels.ts [--dry-run]
    study-meeting.ts       v0.62.2: a study's meeting ({slug,name}) from ITS sources' conference_slug (exactly one distinct → that, else null), stamped on each study at build (stampStudyMeetings). studyMeeting(study, day) is what every tag surface uses; the day's conference is only a fallback for unstamped (pre-v0.62.2) artifacts. Backfill: npx tsx build/backfill-meetings.ts [--dry-run]
    prior-estimate.ts      v0.37 (E5): longitudinal magnitude. Build-time (NOT enrich-time: primary_endpoint only exists after Phase 2) detection of the same trial's PREVIOUS reading of the same endpoint, when it moved. Strict identity — NCT or acronym match, with BOTH conflict guards, so a trial that misprints its registration (RADIOSA publishes ORIOLE's NCT) can never borrow another's estimate. Abstains on an unchanged number, a different endpoint bucket, and anything ambiguous. Feeds the card's `updated from` line, the hollow prior dot, and the curator DM
    effect-size.ts         v0.33: the effect-size mark's numeric spine. Parses a ratio (HR/OR/RR/SHR) + its CI out of the already-validated primary_endpoint free text, computes the log-axis domain, and maps a datum to coordinates (markGeometry). Pure functions only — the component paints, it does not compute, so a future satori renderer shares the math exactly. Abstains rather than guess: no ratio, non-positive ratio, reversed interval, an interval that does not contain its estimate, or a CI it cannot unambiguously associate with the ratio (adjacent, or the only one in the text). v0.34: also parses two-value endpoints into PAIRED BARS (linear, zero-anchored, no valence — klass cannot tell you which direction is good), and reads a detail table only through armColumns(), a POSITIVE gate requiring an Endpoint row axis, exactly two non-statistic value columns, no non-arm axis name, and real arm evidence. Of 75 corpus tables only 6 qualify: shape alone would have drawn trial-vs-trial and subgroup tables as randomised arms. v0.36: barSpan() — where the interval bar is drawn once a clipped end is given room for its continuation mark, insetting ONLY when the interval can afford it (a short bar inset by the full chevron width would be drawn to the right of its own upper bound)
    card-brief.ts          v0.65: card_brief schema, shape guard and the deterministic gate (port of the design loop's check.py): quote rule, number-in-own-quote, hedge lint, comparator rule with the registry exception (and ABBREVIATIONS: RFS/BCSS/DSMB... pass when the source prints the full form), exclusion anchors read in the anchor's own clause (negation, direction, 'only' qualifiers, isComplementOf for the exact inverse of an eligibility line), chart checks (rows bound to their quotes, bounds read from the quote, a noninferiority margin), share-line binding by clause; the TL;DR stands in for a withheld Result only when every number is already on the card; withhold policy; stripCardBriefQuotes; built labels (evidenceLabel, exclusionLabels, emptyNotForText). Nine review rounds each measured BOTH ways: attacks refused AND holdout true lines still published
    grounded-text.ts       v0.65: G = {text, quotes}; normText (NFKC, middle dot, dashes, thousands), numbersIn (signed, spelled numbers), spanIn (a quote edge never inside a number run), gFailure (labels in own quotes, dose conventions EQD2/BED/Gy10 beside their number, ranges incl. '(a, b)'), sentenceOf/wideSentenceOf, unglueSeparators (X posts use '⁰' as a line break)
    source-basis.ts        v0.66: each source's basis (full text, abstract, meeting abstract, news, X post with slides, X post) from the DB row, never the model. Printed in the Phase 2 input, stamped on the study (source_basis), shown as the card's fixed "Source:" line, and it scopes "not stated" wording; an `absent` Not-yet anchor needs full text
    evidence-caps.ts       v0.66: the methodology tag must be printed by a paper or slide (else "per the post", or withheld); verdict caps: practice-changing only for a phase 3 RCT or meta-analysis, posts/news cap at early-signal
    meaning-gate.ts        v0.66: a quoted number keeps its arm (armFailure), unit or count noun (unitFailure) and significance (nonSigFailure); chart labels name their value's endpoint and timepoint (labelFailure); "favours X" must be sourced
    prose-gate.ts          v0.66: sentence-level number check on every prose field (tldr, significance, sections, rationale, open questions, details) BEFORE Phase 3, and on Phase 3's lede and TL;DR after it; a TL;DR the card gate refused is replaced by the grounded Result line
    card-chart.ts          v0.65: the card chart as pure geometry + an SVG string (arm_bars, dose_rows, range_axis, ratio_forest, icon_array), remeasureChart re-reads every mark; nowrapRuns keeps number+unit and ranges unbroken in HTML
    paper-link.ts          v0.65: the card's link row from the source DOI / PMID / title / post; a mismatched record is never the button; a post-only card leads with 'Post on X' and a PubMed search second
    disease-sites.ts       22-site enum (slug → label + emoji + rationale; see DESIGN.md)
  pages/
    index.astro            home: disease-site nav + hero TL;DR + latest ~12-study what's-new slice (RecentFeed)
    studies.astro          v0.14 T3: the full flat index of every study; where the tag filter rail lives ("Browse all N studies →" from home)
    about.astro            what it is / how it works / curator (linked from the header)
    [date].astro           daily digest, grouped by disease site; per-study verdict pills
    sites/index.astro      browse-by-site grid
    sites/[site].astro     all studies for one site across dates, newest first
    tags/index.astro       v0.10: tag namespace browse
    tags/[...slug].astro   v0.10: one tag (or built intersection) → matching studies
    offline.astro          v0.6 PWA offline fallback page
    study/[slug].astro     v0.21: standalone per-study page at /study/<date>-<slug>/ — the share-button target; og:title is the study name (+ " — oncbrain"; a name on more than one page also carries its date, `src/lib/study-page-title.ts`) and og:image is the per-study card, so a shared link unfurls with the study, not the site card. Renders the same StudyCard the date/site pages use
    conferences/[slug]/    conference index (all days tagged with a conference)
    og/study/[slug].png.ts v0.21: per-study OG card at /og/study/<date>-<slug>.png (share-image.ts studyCard: study name + headline number + verdict pill); og:image for the standalone study page. v0.36: also carries the effect-size mark (ratio form only), resolved through digest-data domainForMark() so the share card and the web card share one ruler. Wrapped in a per-study try/catch: a satori throw falls back to the markless card and names the study in the build log, because astro build renders every card and one throw would fail the whole 1am publish
    search-index.json.ts   v0.6: build-time search index (one entry per study)
    feed.xml.ts            v0.8 PR3: RSS 2.0 feed (latest 30 studies)
    api/index.astro        v0.8 PR3: public RSS + JSON API docs page
    api/v1/digests.json.ts        v0.8 PR3: index of published days + counts
    api/v1/digest/[date].json.ts  v0.8 PR3: one day's artifact (papers sanitized, no full text)
    api/v1/study/[slug].json.ts   v0.8 PR3: one study, cross-date resolved
  components/StudyCard.astro  v0.9: the single dense study card (triage-first; v0.30 endpoint-forward — rests at verdict chip/name/For/primary endpoint/TL;DR/why-it-matters, folds depth); rendered by [date] + sites/[site] + tags/[...slug] + studies + (v0.21) study/[slug]
  components/CardBrief.astro v0.65: the question-first resting layer (label, title, topic, link row, ASKED, ARMS/GROUPS, WHO/PANEL, FITS, NOT FOR, chart, NOT YET) for a study with card_brief
  components/CardChart.astro v0.65: paints card-chart.ts's SVG in a figure with its caption and the Copy result button
  components/TriageRail.astro v0.9: desktop-only (>=1200px, >=1640px on wide pages) sticky jump-list (verdict emoji + name) in the left gutter
  components/SearchBox.astro  live search input + results dropdown; lives in the global header top row (Base.astro), lazy-loads the index
  components/EffectMark.astro v0.33: the forest-dot renderer — inline SVG, log axis, CI drawn to scale as WIDTH. NEUTRAL (never verdict color: the card keeps valence in the headline number's underline so a negative HR is never a colored win) and opacity-free (that channel belongs to SpecialtyBar dimming). Refuses to draw when the estimate would fall off the axis. See DESIGN.md → Effect-size mark
  components/CompareTray.astro v0.38 (E6): the reader compare tray. Mounted on [date], sites/[site], tags/[...slug] and studies. Clones each selected card's rendered `svg.emark` (never recomputes geometry), locks the set to the first pick's `data-compare-key` (endpointFamily::ratioKind|domainLo:domainHi) and DISABLES incompatible controls, prunes a card the tag rail hides, and renders nothing where a page has no comparable pair. In-memory, same-page, no storage
  components/SpecialtyBar.astro v0.31/v0.32: the reader's saved "focus on your specialty" panel in the header. Dims cards whose data-specialties miss the pick, and swaps the why-it-matters block to that specialty's variant. Pure client-side + localStorage; independent of the tag rail
  components/RecentFeed.astro v0.14 T3: the shared flat study feed template — home renders a latest-N slice, /studies the full corpus. Carries the 🚀 practice-changing flag + the NEW/seen-set pills (allIds is the full corpus, not just the rendered slice)
  components/SiteNav.astro    v0.14.3: disease-site chip row, the primary cross-corpus wayfinding; shared by home + /studies
  components/TagFilterRail.astro v0.11: desktop-only (>=1200px) tag checkbox tree; filters every [data-tags] card on the page, state in the URL
  components/Sparkline.astro  v0.10: home tag-activity sparkline (hairline SVG, no axes). The documented exception to the no-decorative-SVG rule
  components/A2hsHint.astro   v0.14.8: iOS add-to-home-screen hint; reveals only on iOS Safari, uninstalled, undismissed (logic in src/lib/pwa-a2hs.ts)
  layouts/Base.astro       shell: Newsreader font, dark/light theme tokens + pre-paint theme script (v0.30), RSS <link>, widgets.js, header (wordmark + search + theme toggle on the top row, then sub-line, then SpecialtyBar), desktop depth-auto-expand script (>=1024px), disclaimer + API/RSS footer
prompts/
  digest-v5-grouping.txt     CURRENT Phase 1: cluster sources into studies
  digest-v5-study-agent.txt  CURRENT Phase 2: per-study deep-analysis (parallel)
  digest-v5-synthesis.txt    CURRENT Phase 3: lede + cross-site TL;DR + open questions
  digest-v1..v4.txt          retained for diff / rollback
  pdf-meta-v1.txt            v0.8 PR2: PDF metadata extraction (treat-text-as-data guard)
  digest-v5-repair.txt       v0.66: one repair pass per card head the gate cut (gate notes + sources -> corrected head, re-gated; kept only if it withholds less)
  figure-reconcile-v1.txt    v0.20: Opus merge prompt — reconcile Vision + Qwen figure reads (treat-input-as-data + the grounding rule: omit any number not in the OCR)
  eval-judge-v1.txt          LLM-as-judge rubric
build/
  digest-builder.ts        CLI: pull pending sources → build sites/studies → write JSON + Obsidian
  manage-overrides.ts      CLI (npm run override): edit data/overrides/<date>.json (suppress/edit studies)
  find-duplicates.ts       CLI (npm run find:dups): scan published digests for cross-day duplicate study cards (v0.26); read-only, prints suggested --suppress commands (--json for tooling)
  studio.ts                CLI (npm run studio): interactive @clack/prompts TUI over overrides + build:day + pull/enrich
  pull-telegram.ts         CLI: poll Telegram bot, write inbox_items (v0.26: also intercepts a "drop <date>/<slug>" reply → dedup suppress)
  conference-abstracts.ts  CLI (npm run conf:abstracts, v0.60): --index crawls a meeting portal's server-rendered abstract + poster listings into data/.cache (36h TTL, 200-page cap, 5-minute budget, partial index not cached); --match [--notify] ranks every watched DOI from that meeting's journal against it and DMs each new candidate ONCE with the exact confirm line (nothing is ingested without the curator's reply); --ingest --url --doi --date [--quiet] [--dry-run] queues one confirmed abstract. Nightly via daily-build.sh
  ingest-local.ts          CLI (npm run ingest:local, v0.61): local PDFs without Telegram. Stages files/folders in local_ingest_queue; --release (nightly in daily-build.sh) moves INGEST_LOCAL_NIGHTLY (default 5) into the inbox dated that night, quiet and with figure_structured:false (no Opus reconcile). --now releases immediately; --kind=talk adds a curator note so Phase 1 makes a talk card; --vault --site files a PDF into data/obsidian/papers/<site>/ with no card. Enrichment accepts attachments_json.local_path only for a .pdf inside the project. v0.62.4: each drip PDF is its own card (splitDripClusters in llm-pipeline.ts splits any Phase 1 cluster holding two or more)
  rename-vault.ts          CLI (npx tsx build/rename-vault.ts [--dry-run], v0.62): rename existing vault PDFs to the vaultBaseName scheme and rewrite the recorded paths in papers.pdf_path, data/obsidian/*.md wikilinks and data/digests/*.json. Idempotent
  doi-watch.ts             CLI (npm run watch:doi, v0.58.1): a DOI-only citation whose Crossref record has no abstract (an Elsevier/Red Journal abstract supplement, e.g.) — --add-file bulk-registers a citation list, --check re-tries nightly (wired into daily-build.sh), --list/--remove round it out. Promotes into a normal inbox item only on the SAME doi gaining a Crossref abstract; a title-search hit (paper-suggest.ts, reused) only DMs the curator to confirm — never auto-publishes
  enrich-inbox.ts          CLI: drain pending inbox_items into typed source tables (sweeps orphaned OCR temp dirs)
  figure-extract.ts        CLI (npm run figure-extract): grounded figure extraction on one image or PDF page (Vision+Qwen→Opus); manual runs / spikes
  notify-curator.ts        CLI: Telegram "build done" summary to the curator
  eval.ts                  CLI: run eval, score against rubric
  seed-dev.ts              dev fixture
admin/server.ts            Hono server, localhost only, port 3001
scripts/
  daily-build.sh           1am autopilot: pull:telegram → watch:doi --check → conf:abstracts --match --notify → ingest:local --release → enrich → build:day (yesterday + today) → rebuild:queued → build → push → notify → audit:nightly
  lib/publish-dates.sh     v0.39: which dates a publish will carry — this run's STAGED digests unioned with the NET diff of commits ahead of origin/main (a failed push strands a commit locally; the next run's push deploys it, so that run has to announce it). Sourceable, so test/publish-dates.test.ts exercises it against real git repos under the same `set -uo pipefail` the cron uses
  link-slides.sh           pre-build hook: ensures public/slides symlink → data/slide-photos
  cron-doctor.sh           diagnose a missed overnight run
  launchd/                 plist template + install/uninstall
test/                      vitest unit tests
docs/
  plans/                   per-release planning artifacts (e.g. v0.5-multi-source-ingestion.md, v0.6-pwa.md)
data/
  digests/<date>.json           committed digest artifacts (consumed by Astro getStaticPaths)
  overrides/<date>.json         committed curator overrides applied at build (suppress/edit studies)
  obsidian/<date>[-<conf>].md   committed Obsidian markdown twin
  obsidian/papers/<site>/<year>-<author>-<title>.pdf  v0.8 PR2: filed full-text PDFs (gitignored, never published)
  obsidian/media/tweets/<date>/<media-key>  v0.59: full-resolution archive of bookmarked post images (gitignored, never published; TWEET_MEDIA_ARCHIVE=off)
  slide-photos/<date>/<uuid>.<ext>  curator slide uploads (gitignored by default — see CHANGELOG v0.5)
public/
  favicon.svg / favicon.ico
  slides -> ../data/slide-photos  symlink for Astro static asset serving
DESIGN.md                  design system source-of-truth (type, color, voice, emoji vocab)
TODOS.md                   deferred work tracker (seeded from CHANGELOG "Not yet shipped" sections)
.do/app.yaml               DigitalOcean App Platform spec
```

## Deploy mechanics

- GitHub repo: `nb2276/oncbrain` (public — repo and all PR/commit contents are world-readable; keep secrets out of code, commits, and PR bodies)
- DO app: `6ce55877-da68-4a8d-aacd-1b1f244733dd`, region SFO, static site free tier
- Domain: `oncbrain.oncologytoolkit.com` (PRIMARY, Let's Encrypt cert)
- Fallback URL: `oncbrain-k4i4q.ondigitalocean.app`
- Auto-deploy: every push to `main` triggers DO build. ~40s commit → live.
- Twitter widget: `platform.twitter.com/widgets.js` loaded once in `Base.astro`. Replaces source-card blockquotes with native X cards (images served from Twitter CDN, no IP risk for us).

## Operational notes

- **v0.66 run settings.** `DIGEST_REPAIR=off` disables the repair pass; `DIGEST_REPAIR_MODEL` (default sonnet) picks its model. Raw Phase 2 answers (with quotes) are kept under the gitignored `data/.cache/phase2-raw/` (`PHASE2_RAW_DIR=off` disables). `BUILD_CACHE_TTL_HOURS` lengthens the build cache (default 6) so a gate fix replays without a model call. A rebuild of an already-published date FAILS on any Phase 2 drop before the write (`REBUILD_ALLOW_DROPS=1` overrides). The corpus re-run is `scripts/rerun-corpus.sh` in its own worktree (see docs/plans/v0.66-corpus-rerun.md), never the cron's checkout.
- **Trial lineage auto-suppress is DEFAULT OFF** (`TRIAL_LINEAGE_AUTOSUPPRESS=on` enables;
  `TRIAL_LINEAGE=off` disables the whole pass). When a trial the digest already covered comes
  back, the build classifies it `update` / `new-card` / `duplicate`, stamps a `supersedes` link
  on the new card, and DMs the curator — but it does **not** unpublish the earlier card unless
  the flag is on. The evidence gate (`suppressionBlocker` in `src/lib/trial-lineage.ts`) and the
  permission to act on it are separate: `gateAuthorized` says the evidence sufficed,
  `autoSuppress` says whether the build may act. That split is load-bearing — the curator DM
  offers a one-reply `drop <date>/<slug>` **only** for an identity gap or a policy hold, never
  for an evidence refusal, because `executeDedupDrop` suppresses without consulting the gate.
  Default-off is deliberate: four adversarial review rounds each found a new route to a wrongful
  unpublish, and the guards that closed them (shared NCT, named + equal endpoints, non-regressing
  and known maturity AND follow-up, one substantive source per card, full facet classification)
  leave the path so narrow it rarely fires anyway — `followup_months` alone is absent from most
  sources. Better a stated policy than "safe because six preconditions rarely align."
- **Working dir is in Dropbox** (`/Users/nboehling/Library/CloudStorage/Dropbox/dev/oncbrain`). `node_modules` and `dist` must carry **`com.apple.fileprovider.ignore#P`** (Dropbox's File Provider honours only that one; `com.dropbox.ignored` alone is not enough). `prebuild` (`scripts/ignore-build-dirs.sh`) sets both before every build. Without it Dropbox syncs `dist/` and the 1am launchd build fails with "Unknown system error -11" (EDEADLK), as it did for 13 nights in October 2026; interactive builds usually pass, so a manual build proves nothing. Source files can go the same way: Dropbox makes them online-only when the disk is short, and a launchd job may not download them unless its plist sets `MaterializeDatalessFiles` (2026-12-28 and 12-29: every step failed). Find them with `find . -flags +dataless`; reading a file in a terminal downloads it. Don't `rm -rf dist` without rebuilding through npm. If this directory is renamed, re-run `npm run cron:install` — the launchd plist bakes the absolute path, so a rename without reinstall silently breaks the 1am cron.
- **Local DB** (`oncbrain.db`) is gitignored. Phone-bookmarking is via Telegram bot, NOT remote DB — admin runs locally only.
- **Cron** at 1am Pacific via launchd (early enough that its claude-cli usage clears the rolling 5-hour subscription window before the morning). If Mac is asleep, pmset wake at 00:55 is required.
- **Search files (v0.66.1).** `/sitemap.xml` is written after `astro build` from the emitted HTML (`src/integrations/sitemap.ts`: no 404/offline page, no noindex study alias, no tag intersection); `public/robots.txt` names it. DO does not read `.do/app.yaml` on push, and the live spec also carries build-time envs (PUBLIC_CURATOR_NAME, PUBLIC_CURATOR_HANDLE, PUBLIC_SITE_NAME) that the repo file lacks. Change the live spec: `doctl apps spec get <app id> --format yaml`, edit that copy, `doctl apps update <app id> --spec <copy>`. Applying the repo file would drop the envs.
- **Main moves under the cron (v0.66.1).** The corpus rerun pushes to main from its own worktree. The 1am run fast-forwards first (`ff_from_origin`: 3 tries, prints git's error), counts only its OWN commits as unpushed (three-dot diff), and on a non-fast-forward push merges origin/main and pushes once more (`push_main_with_catchup`; a merge, never a rebase; a conflict aborts and fails). All in `scripts/lib/publish-dates.sh`.
- **Nightly audit (2026-12-10).** The last cron step, `npm run audit:nightly -- --notify`, checks what each step LEFT BEHIND, not its exit code: every image on a post built this run was OCR'd; a canary image (`test/fixtures/ocr-canary.png`) reads correctly in a cold process; every inbox item received in the window was enriched (a pending item over 1 h old fails); a filed PDF yielded text; every new source is on a published card; each changed digest on `origin/main` parses, carries no quote key or email address, kept its card count and has no "result withheld" TL;DR; the live page carries the build; and this run's log has no ✗, ⚠, time-out, zero-image OCR, missing Result line, sign-in or usage-limit line. It DMs the curator every night (a missing DM means the run did not finish; if the audit does not print `audit: DM sent`, `scripts/lib/audit-alert.sh` sends a backup alert without node) and marks the run failed when a check fails. Why: OCR timed out on every post image for 38 nights (2026-11-02 to 12-09) with every exit code 0. Pure checks in `src/lib/nightly-audit.ts`, the gatherer in `build/nightly-audit.ts`.
- **Slide contact details are redacted** (`src/lib/redact.ts`): emails and phone numbers in slide OCR are replaced before the text enters an artifact.
- **Drip papers are DM-only (v0.62.1).** `notify:channel` drops studies built solely from `ingest:local` PDFs (`isLocalDripPaper`: the paper's inbox item carries `attachments_json.local_path`) and skips a date that is all drip; `notify:curator` still DMs everything. Note `TELEGRAM_CHANNEL_ID` in `.env` currently points at the curator's own DM, not a public channel.
- **Channel distribution (v0.14.7 T5).** After the build + push, the cron runs `npm run notify:channel` per changed date, posting a reader-facing announcement (top-line + verdict-emoji study list + deep link, which Telegram previews with the T4 OG card) to a public Telegram channel. Config: `TELEGRAM_CHANNEL_ID` (`.env`) = the channel `@username` or numeric id, with `@oncbrain_bot` added as a channel ADMIN. Unset → the step self-skips (ships dormant). Distinct from `notify:curator` (the curator's private "build done" DM). `npm run notify:channel -- --dry-run` previews the post without sending.
- **Deploy-readiness gate before Telegram notifications** (`src/lib/deploy-ready.ts`). `notify:curator` and `notify:channel` poll the date URL until it is genuinely live, then send. Three checks, all necessary:
  1. The served HTML references `/og/<date>.png`. **A status check alone is not enough:** until v0.66.1 `.do/app.yaml` set `catchall_document: index.html`, so an undeployed path returned **HTTP 200 with the home page**, and Telegram caches a wrong preview per URL. It now sets `error_document: 404.html` (real 404s), and the content checks stay.
  2. The og:image the page names responds 200 **with an `image/*` content-type**. The old catchall swallowed missing assets too (a missing `/og/<date>.png` returned 200 `text/html`); the content-type check stays as a guard.
  3. The page's `<meta name="oncbrain:build">` matches the artifact's `generated_at`, read out of that tag and compared exactly (never a substring of the page). Without it a *re-rendered* date is indistinguishable from its previous deploy.
  **The two surfaces deliberately differ on timeout.** `notify:curator` still sends (the "build ran" ping is worth more than its preview) but **suppresses the link preview**, so it can't poison the URL's cache for the channel post that follows it in `daily-build.sh`. `notify:channel` **skips entirely** and tells you the re-run command — there the preview IS the product, and posting is the act that poisons the cache.
  Cap is **2 minutes** (DO deploys in ~40s). Kill switch `DEPLOY_WAIT=off`; cap override `DEPLOY_WAIT_TIMEOUT_MS`. `--dry-run` never waits. Since v0.66.1 an unknown URL returns the 404 page (`src/pages/404.astro`) with HTTP 404. Comments in the code that mention the catchall describe the old behaviour; their guards stay.
- **Curator name** (`PUBLIC_CURATOR_NAME`, `PUBLIC_CURATOR_HANDLE`) is local-only — DO's build doesn't see `.env`. Set these as DO app env vars to attribute on the live site.
- **Filed PDFs are local-only** (v0.8 PR2). Full-text PDFs forwarded to the bot are filed under `data/obsidian/papers/<site>/<year>-<author>-<title>.pdf` (gitignored, no `public/` symlink, never in the Astro build) and embedded in the Obsidian daily note. The public site carries only the summary. This is a hard IP constraint — never publish the PDFs (a test in `test/publish-boundary.test.ts` guards it).
- **Conference abstracts from the meeting portal** (v0.60). A meeting's journal-supplement DOI (ASTRO's Red Journal, `10.1016/j.ijrobp.*`) is often registered weeks before Crossref carries the abstract, while the meeting portal serves the full text the day it's presented. Two ways in: forward a portal abstract link to the bot (alone, or as exactly `<link> <bare DOI>` to attach the DOI and retire its watch), or let the nightly `conf:abstracts --match --notify` DM you a candidate line to reply with. Matching is confirm-only by design: a wrong auto-match would publish someone else's abstract under the watched DOI. The abstract files on its presentation date (within 60 days) so it clusters with that day's tweets and slides. **Adding a meeting** is one adapter entry in `src/lib/conference-abstract.ts` (host, journal DOI prefix, listing paths, page + listing parser, plus a fixture test); first confirm the portal's abstract pages are server-rendered. Only ASTRO's `amportal.astro.org` exists today. Known limitation: that portal renders "≤" as "=" in some abstracts, and the ingested text carries what the portal serves.
- **Archived post images are local-only** (v0.59). Every image on a bookmarked post (a speaker's slides) is saved full-resolution to `data/obsidian/media/tweets/<date>/` at enrich time (and at build for misses) so a talk survives the post being deleted. Same boundary as filed PDFs: gitignored, guarded by `test/publish-boundary.test.ts`, the archiver refuses to write unless `git check-ignore` confirms the directory is ignored, and `daily-build.sh` excludes `data/obsidian/{papers,media}` on both publish paths. The site keeps rendering slides from Twitter's CDN via the embed. Kill switch `TWEET_MEDIA_ARCHIVE=off`.

## Skill routing

When a user request matches a gstack skill, invoke via the Skill tool:

- Product ideas / brainstorming → `/office-hours`
- Strategy / scope expansion → `/plan-ceo-review`
- Architecture lock-in → `/plan-eng-review`
- Visual polish → `/design-review` (live site) or `/plan-design-review` (pre-build)
- Pre-landing PR review → `/review`
- Bugs / errors → `/investigate`
- QA the live site → `/qa` or `/qa-only`
- Ship / deploy → `/ship` or `/land-and-deploy`

## Testing

```
npm test                   # 2993 tests across 152 files, all should pass
npm run test:watch         # vitest watch mode
npx astro check            # type check (0 errors expected)
```

Tests live in `test/`. Each lib module has a corresponding test file. Naming convention: `test/<module>.test.ts`. `test/global-setup.ts` builds `dist/` once before any file is collected when the artifacts are absent OR older than any build input (`src/`, `public/`, `data/digests/`, `data/overrides/`, `astro.config.ts`, `package.json`), so the dist-reading tests (`publish-boundary`, `pwa-build`, `pwa-routes`, `tag-filter-rail-drawer`) are correct cold, after a branch switch, and after a new digest lands. A stale dist used to fail those tests as if the code had regressed.

## Versioning

Single source of truth: `package.json` `"version"` field. CHANGELOG.md gets a new section per release.

**Released:** v0.66.0 (method release for the corpus rerun: source basis stamped from what the build read, verdict capped by basis and design, a meaning gate that keeps each number's arm, unit, endpoint and trial, a prose gate over TL;DR, bullets and questions, one repair pass, raw answers kept for free replays, and the resumable `scripts/rerun-corpus.sh`). Prior: v0.65.0 (clinic-brief card from a grounded `card_brief`: question, arms, fits / not for before the result, one chart from a closed set re-measured in tests, not yet after it, three closed question folds; quotes stripped before publish; cards without it keep the v0.64 layout). Prior: v0.64.0 (question-first card: For · Compared · Design rows at the top from a grounded `design_brief`; the bottom line is the one resting prose line and "why it matters" opens the fold; the fold groups its sections under five headings; plain-English rules in VOICE.md and the Phase 2 prompt). Prior: v0.63.1 (day-level meeting label needs a majority; library PDFs neither vote nor outvote; conference and tag pages built from card meetings too; stale twin notes removed safely). Prior: v0.63.0 (ESMO abstracts via a one-time browser fetch and a cache-only adapter; the drip takes URLs with priority and file date). Prior: v0.62.5 (acronym+year meeting detection for ASCO/ESMO/AACR/SABCS/ASH, with guideline/joined-society/citation guards). Prior: v0.62.4 (one card per library PDF: Phase 1 can no longer merge two `ingest:local` papers into one card). Prior: v0.62.3 (no "primary endpoint" claim without a source; the eval passes again, 8.4/8.2). Prior: v0.62.2 (per-study meeting tags: a card is tagged with a conference only when its own sources are, so drip papers and untagged tweets on a conference day no longer show that meeting). Prior: v0.62.1 (drip papers DM-only, kept out of the channel post; `~/.bun/bin` on the cron PATH so the pre-push hook can run). Prior: v0.62.0 (vault PDFs named `<year>-<first author>-<short title>`, never overwritten by a different PDF; the existing vault renamed with its recorded paths). Prior: v0.61.0 (`npm run ingest:local`: local PDFs without Telegram, dripped 5 a night by the cron, talk decks as talk cards, protocols vault-only; and the File Provider ignore attribute that ended 13 nights of failed 1am builds). Prior: v0.60.1 (CONSORT: an arms-only flow when the source prints no randomized total; a flow whose arms exceed the printed total is withheld). Prior: v0.60.0 (conference abstracts straight from the meeting portal: forward an ASTRO `amportal` abstract link, or reply to the nightly confirm-only candidate DM, and the abstract is ingested with its number, session, presentation date, presenter, authors, body and own NCT, filed on the presentation date. A DOI is paired only for an exact `<link> <bare journal DOI>` reply, which also retires that DOI's watch; a DOI confirmed late queues the published date for rebuild, and a conflicting one is refused aloud. The "previously covered" nudge now measures from a source's FILED date, so a backdated source can't be offered as a drop of its own card. Test setup rebuilds a stale `dist/`). Prior: v0.59.1 (the 1am Telegram pull long-polls; a short poll had missed a pending message twice). Prior: v0.59.0 (presentations: a third `content_type` for a speaker's talk shared as slides on X. Phase 1 autodetects it; the card leads with a speaker / summary / adversarial-read block and carries no verdict, NCT, DOI, primary endpoint, CONSORT or methodology tag, forced off at parse and re-cleared after overrides. `groundPresentation` withholds a sentence with an unsourced number or worded magnitude, and a speaker name the sources don't print is replaced before synthesis. Cited-trial acronyms are now grounded on reviews too. Talks never enter trial lineage or the drop nudge. Also: a local-only full-resolution archive of bookmarked post images at `data/obsidian/media/`). Prior: v0.55.5 (trial lineage + grounding. A trial the digest already covered that comes back is classified `update` / `new-card` / `duplicate` rather than collapsed into one "previously covered" nudge; auto-suppression is DEFAULT OFF behind `TRIAL_LINEAGE_AUTOSUPPRESS`, and evidence (`gateAuthorized`) is kept separate from permission (`autoSuppress`) so a flag can never substitute for missing evidence. A build-time gate withholds prose attaching a number to a trial the sources never mention; the eval went 5.0 FAIL to 8.2-9.2 PASS, its first pass. Also: a source enriching outside the two-day build window no longer strands (the organs-at-risk paper survived three submissions unpublished), suppression commits only AFTER the successor artifact is durable, identity counts only a source's OWN trial registration, and the curator DM names a study Phase 2 dropped. Prior: v0.52.0 (Monday-clinic line rests on the card). Prior: v0.40.0 (channel post + date card de-duplicated: the OG card owns `top_line`, the Telegram body owns inventory + link). Prior: v0.39.x (content-level publish boundary; notify-CLI DRY; stranded-publish fix). Prior: v0.33-v0.38 (effect-size marks: ratio forest dot, paired bars, corpus-wide ruler, share-card renderer, compare tray, longitudinal magnitude). Prior: v0.30-v0.32 (endpoint-forward card, reader-selectable specialty relevance, per-specialty "why it matters"). Full history in CHANGELOG.md.

## Planning artifacts

- **`DESIGN.md`** — design system source-of-truth (type, color, voice, emoji vocabulary, layout principles). Read before any visual change.
- **`TODOS.md`** — deferred work tracker. Seeded from CHANGELOG "Not yet shipped" sections; grouped by target milestone (v0.5.1, v0.6, v0.7+).
- **`docs/plans/<version>-*.md`** — per-release implementation plans. Phased breakdowns, file touchpoints, test plans, codex review history.

## Don't

- Don't use `git add -A` (see Conventions).
- Don't add a number to a digest that isn't in a source tweet/image. Comparative claims must be grounded — if uncertain a comparator trial is real, omit rather than hallucinate.
- Don't refactor the IMRD/sites schema casually — Astro pages, Obsidian export, and the LLM prompt all depend on it.
- Don't write to `dist/` or `node_modules/` paths from scripts — they're generated.
- Don't push without running `npm test` + `npx astro check` first.
- Don't merge tweet text into LLM analysis without preserving citations (NCT, PMID, DOI). The auto-link layer assumes these survive.
- Don't attach a figure to a trial the sources don't mention. Naming a prior trial as context is allowed where the sources name it; asserting its hazard ratio from memory is fabrication, and a build-time gate withholds the sentence (`comparator-grounding.ts`).
- Don't add a guard to one surface and assume the class is closed. Four separate bugs in v0.53-v0.55 were "secured the mechanism, left the caller open": a drop token offered past the gate it was meant to respect, a population rule bound to one field and then to one phase, a grounding gate that ran in production but never in the eval. Ask which OTHER path reaches the same act.
- Don't reason a rule into place without measuring it against `data/digests/`. Three rules were wrong on first writing and the corpus said so: a comparator gate that would have withheld 105 of 124 cards, a state check that treated mHSPC and mCSPC as opposites when they are synonyms, a token match that read "nmCRPC" as also naming "mCRPC".

## Anything ambiguous?

Default behavior:
- Pick a real typeface over `system-ui`.
- Pick a serif body over sans for clinical content (Newsreader is current).
- Cards earn their existence — don't decorate without a function.
- Brevity beats completeness in output. Depth shows in WHAT bullets get included.
