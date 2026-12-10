# oncbrain

Curated, AI-summarized digest of oncology meeting research and published studies. Continual cadence with prominence during major meetings (ASCO, ESMO, ASTRO, AACR, plus subspecialty meets), alongside newly published journal papers. One oncologist curates the sources; an AI pipeline summarizes each study with comparative-literature context and a standard-of-care verdict.

**Live:** https://oncbrain.oncologytoolkit.com · **Source:** [github.com/nb2276/oncbrain](https://github.com/nb2276/oncbrain) · **Changelog:** [CHANGELOG.md](./CHANGELOG.md) · **Current version:** 0.65.1

## Architecture

```
INGESTION                LOCAL (laptop only)                       GITHUB        DIGITALOCEAN
─────────                ───────────────────                       ──────        ────────────
Telegram bot ─────┐      pull:telegram ─▶ inbox_items queue                      App Platform
  tweets, paper   │                          │                      ▲           (static site)
  URLs / DOIs /   ├──▶   enrich:inbox  ◀──────┘                      │                  │
  PMIDs, trade-   │        oEmbed · PubMed · Crossref ·              │                  │
  press articles, │        trade-press HTML · meeting-portal         │                  ▼
  portal abstract │        abstract · PDF text + Apple Vision OCR    │           public reads
  links, PDFs,    │        PDF identity read from its own first page │
  slides          │                                                  │
admin form @ 3001 ┘                       ▼                          │           static HTML +
                         SQLite (oncbrain.db): bookmarks /           │           RSS + JSON API
                         papers / slide_uploads                      │           at oncbrain.
                                          │                          │           oncologytoolkit.com
                         build:day ─▶ 3-phase LLM (group →           │
                           per-study agent → synthesis) +            │
                           SOC verdict + literature comparison;      │
                           Phase 2 writes the card head as quoted    │
                           items (card_brief, design_brief)          │
                                          │                          │
                           deterministic gates: every number,        │
                             exclusion, arm and chart value must     │
                             sit in its own verbatim source quote,   │
                             else that item is withheld; quotes are  │
                             stripped before anything is written     │
                           trial lineage: update / new card /        │
                             duplicate (auto-suppress OFF)           │
                                          │                          │
                         data/digests/<date>.json     (committed)    │
                         data/obsidian/<date>.md       (committed)   │
                         data/obsidian/papers/<site>/  (gitignored)  │
                                          │                          │
                         astro build ─▶ HTML + /feed.xml +           │
                           /api/v1/*.json  ──▶ git push ─────────────┘
                                                                     │
                                                                     └─▶ auto-deploy on push
```

Admin form, Telegram poller, enrichment, and build pipeline run locally only. The public site is pure static HTML (plus the RSS feed and JSON API, also static). Full-text PDFs, and full-resolution copies of images attached to bookmarked posts, are filed into a gitignored Obsidian vault and never published.

## Setup (one time)

```bash
cp .env.example .env
# Edit .env:
#   ANTHROPIC_API_KEY=sk-ant-...                (or set LLM_BACKEND=claude-cli)
#   TELEGRAM_BOT_TOKEN=...                       (from @BotFather — optional but recommended)
#   PUBLIC_CURATOR_NAME=Your Name, MD
#   PUBLIC_CURATOR_HANDLE=@yourhandle
#   PUBLIC_SITE_NAME=onc brain
#   PUBLIC_SITE_URL=https://oncbrain.oncologytoolkit.com
npm install
brew install poppler                            # PDF text + scanned-page rasterize (for PDF ingestion)
npm run setup:vision                            # compile the Apple Vision OCR binary (macOS only)
# Optional: a local Ollama running qwen2.5vl:7b unlocks grounded figure extraction
#   brew install ollama && ollama serve && ollama pull qwen2.5vl:7b
```

`poppler` and the Vision binary are only needed for PDF + slide ingestion; the rest runs without them (a missing binary yields a clear Telegram reply, not a crash). A local Ollama (`qwen2.5vl:7b`) is optional: when it's reachable, PDF figure pages also get a grounded Vision+Qwen→Opus per-panel extraction; without it, ingestion keeps the plain figure OCR and loses nothing.

## Adding content

Two ingestion paths, both write to the same SQLite inbox queue. Use either or both.

### Path A: Telegram bot (mobile-friendly, primary path)

1. Open Telegram, find `@BotFather`, send `/newbot`. Get a token, paste it into `.env` as `TELEGRAM_BOT_TOKEN`.
2. Optional: create a private Telegram channel and add the bot as admin.
3. Throughout the day, DM the bot: tweet URLs, paper links (DOI / PubMed / journal pages, or bare DOIs one per line), trade-press articles (ASCO Post, OncLive, UroToday, Targeted Oncology, Cancer Network, Healio, MedPage Today, OncoDaily, ASCO Daily News), meeting-portal abstract links (ASTRO `amportal.astro.org`), full-text PDFs, or slide photos (or post them in your private channel).
4. Drain the queue and enrich the items into bookmarks / papers / slides:

```bash
npm run pull:telegram   # writes each new message to the inbox_items queue (offset-safe, no enrichment)
npm run enrich:inbox    # tweets → oEmbed, papers → PubMed/Crossref, PDFs → text/OCR (+ grounded figure structuring when Ollama is up) + vault filing
```

The bot also recognizes a `/note <text>` command on the same message to attach a curator note, and replies with what it ingested (or a named reason if it could not). If a forwarded message carries a link it can't ingest, it replies with the source types it accepts instead of dropping the message silently; conversational text and obvious non-source links (YouTube, shorteners) stay unanswered.

### Conference abstracts Crossref doesn't have yet

A meeting's journal-supplement DOIs are often registered weeks before Crossref carries the abstract text, while the meeting portal serves the full abstract the day it's presented.

```bash
npm run watch:doi -- --add-file=dois.txt     # watch a DOI-only citation list; re-checked nightly
npm run conf:abstracts -- --index            # crawl the portal's abstract + poster listings (cached 36h)
npm run conf:abstracts -- --match            # rank portal abstracts against every watched DOI
npm run conf:abstracts -- --ingest --url=<portal abstract link> --doi=<doi> [--date=YYYY-MM-DD] [--quiet]
```

The nightly cron runs `--match --notify`: for each watched DOI with a likely portal match it DMs you once, with the exact line to reply with (`<abstract link> <doi>`). Nothing is ingested until you reply. That reply ingests the abstract with its DOI, files it on its presentation date, and retires the watch. Forwarding a portal abstract link on its own works too. ASTRO's portal and ESMO's presentation site have adapters. ESMO blocks server fetches, so its abstracts are read once through your browser (Aside) and ingested from a local cache:

```bash
npm run conf:abstracts -- --meeting=esmo --fetch --numbers=numbers.txt --stage   # Aside reads each abstract; --stage queues them on the nightly drip
```

Adding another meeting is one adapter entry in `src/lib/conference-abstract.ts`.

### Path C: local PDFs (no Telegram)

For PDFs already on disk, such as a downloaded reference folder. Files must be inside the project folder.

```bash
npm run ingest:local -- tempaddpapers/Breast              # stage a folder (recursive); 5 a night publish
npm run ingest:local -- deck.pdf --kind=talk               # a slide deck becomes a talk card
npm run ingest:local -- protocol.pdf --vault --site=breast # private vault only, no card
npm run ingest:local -- --list                             # what's staged and released
npm run ingest:local -- paper.pdf --now                    # skip the drip; then npm run enrich:inbox
```

The nightly cron releases `INGEST_LOCAL_NIGHTLY` staged PDFs (default 5) so a big folder doesn't use up the subscription in one night.

### Path B: localhost admin form

```bash
npm run admin           # http://localhost:3001
# Paste a tweet URL → date defaults to today → optional conference tag → optional note → save.
```

If oEmbed fails for a tweet, expand "Manual paste fallback" on the form and paste the tweet text directly.

## Publishing a digest

```bash
# 1. Ingest first (see "Adding content"):
npm run pull:telegram && npm run enrich:inbox

# 2. Build one date's digest:
npm run build:day                              # today's date
npm run build:day -- --date=2026-05-18         # a specific date
npm run build:day -- --backfill                # every date with sources (re-run is idempotent)
npm run build:day -- --dry-run                 # no LLM call, see what would happen

# Or curate interactively — suppress/edit studies, build, ingest — in one TUI:
npm run studio

# Durable per-date overrides (survive a rebuild; committed under data/overrides/):
npm run override -- --date=2026-05-20 --list
npm run override -- --date=2026-05-20 --suppress=<slug>
npm run override -- --date=2026-05-20 --edit=<slug> --tldr="..."

# Catch the same trial covered on more than one date (tweet preview then a
# full-paper card weeks later). Read-only; prints suggested --suppress commands:
npm run find:dups
# The bot also DMs you when a new submission matches an earlier study; both cards
# publish by default and you reply "drop <date>/<slug>" in Telegram to suppress one.

# 3. Static build + publish:
npm run build                                  # Astro static build (preview locally with: npm run preview)
git add data/digests data/obsidian             # explicit paths — papers/ is gitignored, never staged
git commit -m "$(date +%Y-%m-%d)"
git push                                        # DigitalOcean auto-deploys in ~40 sec
```

## Digest format

Organized by **disease site** (22-slug enum, see `DESIGN.md`), newest date first. Built for 90-second scanning:

- **Top line** — one-sentence lede with the headline number.
- **TL;DR** — 2-3 sentence cross-site synthesis (also the home-page hero).
- **Per study card (question-first, v0.65):** the card head answers, in order: what kind of evidence it is (an evidence label built from the verdict and the study kind, never by the model), the title, the **paper link** (the paper's own DOI or PMID; for a study seen only through X posts, the post itself, with a PubMed search second), **Asked** (the question), **Arms** (each arm with its regimen and n, named exactly as the source names it), **Who** was studied, **Applies to** and **Not for** (each tied to a sentence of the source that states it, or the exact inverse of an eligibility line), **Result** (one copyable line, the stated primary endpoint first), **one chart** from a closed set (arm bars, dose rows, range axis, ratio forest with an optional noninferiority margin, icon array; abstains when there is no grounded comparison), and **Not yet** (what the source does not report or model). Depth moves into three closed folds named as questions: *What else did it find? · How sure can we be? · How does it compare, and how was it done?* Every number in the head carries verbatim source quotes that the build checks and then strips; an item that fails is withheld, never guessed. A card without `card_brief` (built before v0.65) keeps the v0.64 layout below.
- **v0.64 card (older cards):** rests at a **standard-of-care verdict** chip, the trial name, the eligible population ("For …"), the **primary endpoint plus its effect size verbatim** with an endpoint-class chip, a one-line **TL;DR**, and a **"Why it matters"** callout. The depth folds behind a tap as a labeled spec sheet — **Design · Population · Regimen · Radiotherapy · Endpoints · Results · Safety · vs leading data · Applies to · Limitations**. **Sources** (🐦 📄 🩻) are a separate collapsible.
  - On mobile the depth stays folded for the 90-second scan; on desktop (≥1024px) it auto-expands, and a sticky **triage rail** (≥1200px) lists every study by verdict for quick jumping.
  - **Focus on your specialty:** a header control lets a reader mark radiation / medical / surgical oncology. Studies relevant to none of the picks dim (they stay in view — a systemic trial can still move a radonc decision), and the "Why it matters" prose reframes to the picked specialty's decision lens. Saved in `localStorage`.
  - **Dark by default**, light via the header toggle, persisted and applied before first paint.
  - **Non-study content carries no verdict.** A trade-press round-up (🗞️ review) shows its outlet and a "Trials discussed" list; a speaker's talk shared as slides (🎤 presentation) leads with the speaker, a summary of what the talk argued, an **adversarial read** of where its argument is weakest, and a "Trials cited" list. Cited trial names are kept only when the sources print them.

Disease-site emoji anchors live in `DESIGN.md`; the per-study bullet + verdict emoji vocabulary and voice rules live in `VOICE.md`.

## When a trial comes back

The same trial often arrives twice: a conference abstract in May, the full paper in August. Rather than silently publishing both or silently dropping one, the build classifies the second arrival:

- **update** — same objective, matured. The newer card carries a "supersedes the {date} read" line back to the earlier one.
- **new card** — a different objective. A trial's quality-of-life paper and its efficacy paper are two findings, and both publish.
- **duplicate** — the same reading again.

**Removing an already-published card is off by default.** Set `TRIAL_LINEAGE_AUTOSUPPRESS=on` to let the build act on an `update`; without it the classification still happens, the link is still stamped, and the curator gets a Telegram message with a one-reply `drop <date>/<slug>` when — and only when — the sole thing blocking the removal is something a human can resolve by reading both cards.

Evidence and permission are separate on purpose: the flag grants permission, never evidence, so a removal the evidence gate refuses stays refused with the flag on. `TRIAL_LINEAGE=off` disables the pass entirely.

## Autopilot (optional)

Run the full chain every day at 01:00 local without touching anything (early so the
cron's claude-cli usage clears the rolling 5-hour subscription window before morning):

```bash
npm run cron:install                                          # registers macOS launchd job
sudo pmset repeat wakeorpoweron MTWRFSU 00:55:00              # wake laptop 5 min before (sleep guard)
```

Each run: `pull:telegram → watch:doi --check → conf:abstracts --match --notify → ingest:local --release → enrich:inbox → build:day (yesterday + today) → rebuild:queued → astro build → git push → notify:curator + notify:channel` per changed date. `rebuild:queued` drains the rebuild queue: past dates the enrichment layer flagged after a richer re-send (a full-paper PDF landing on what was an abstract-only card, a late slide). Idempotent — empty days are no-ops. Logs append to `~/Library/Logs/oncbrain-cron.log`. Uninstall with `npm run cron:uninstall`; test manually with `npm run cron:test`; diagnose a missed run with `npm run cron:doctor`.

## URLs

- `https://oncbrain.oncologytoolkit.com/` — what's new: latest studies, disease-site nav, live search
- `https://oncbrain.oncologytoolkit.com/studies/` — the full flat index of every study, with the tag filter rail
- `https://oncbrain.oncologytoolkit.com/2026-05-18/` — one day's digest
- `https://oncbrain.oncologytoolkit.com/study/2026-05-18-prestige-psma/` — one study on its own page (the share target)
- `https://oncbrain.oncologytoolkit.com/sites/breast/` — all studies for one disease site
- `https://oncbrain.oncologytoolkit.com/tags/` — browse by cross-cutting tag
- `https://oncbrain.oncologytoolkit.com/conferences/asco2026/` — all days tagged with a conference
- `https://oncbrain.oncologytoolkit.com/about/` — what it is, how it works, curator
- `https://oncbrain.oncologytoolkit.com/api` — RSS feed + JSON API docs
- `https://oncbrain.oncologytoolkit.com/feed.xml` — RSS feed (latest 30 studies)

## Output feeds (RSS + JSON API)

Every build emits a public, static, no-auth feed and API so other apps can read the digest:

- `/feed.xml` — RSS 2.0, latest 30 studies (name + verdict + audience + TL;DR, deep-linked).
- `/api/v1/digests.json` — index of published days with counts.
- `/api/v1/digest/<date>.json` — one day's digest (summaries only; no copyrighted full text).
- `/api/v1/study/<slug>.json` — one study across every date it was covered.

No CORS header yet, so browser cross-origin `fetch()` is blocked; readers and server-side consumers work. See `/api` for the full rundown.

## Obsidian integration

Every `npm run build:day` also writes Obsidian-flavored markdown to `data/obsidian/<date>[-<conf>].md`:

- YAML frontmatter (date, conference, tags, source-count, url)
- Wikilinks for NCT trial numbers, PMIDs, DOIs, conference notes, neighboring dates
- Callout for TL;DR
- Sources per study with curator notes
- Filed full-text PDFs at `data/obsidian/papers/<site>/<year>-<author>-<title>.pdf` (gitignored, local-only), embedded into the daily note as a `[[wikilink]]` — the vault doubles as a private research library

Symlink `data/obsidian/` into your Obsidian vault, or open the repo as a vault directly. Backlinks across digests show up in Obsidian's graph view.

## LLM backend

Two paths via `LLM_BACKEND` env var:

- `LLM_BACKEND=claude-cli` — shells out to `claude -p`, billed to your Claude Code subscription (no per-token cost). The default for routine builds.
- `LLM_BACKEND=api` — Anthropic API; `ANTHROPIC_API_KEY` required. Pay per token. Adds vision, prompt caching, and extended thinking.

**Prompt caching (api):** VOICE.md is sent once as a cache-flagged block shared across every call in a build, so a busy day reuses it (~10% billing on hits) instead of re-billing it ~20×.

**Deeper analysis (optional config):**

- `DIGEST_MODEL` — model for all phases (default sonnet).
- `DIGEST_STUDY_MODEL` — Phase 2 only (the deep per-study step), e.g. `opus` on cli / `claude-opus-4-7` on api.
- `DIGEST_THINKING=8000` — Phase 2 extended-thinking budget in tokens (**api backend only**).
- `DIGEST_PERSPECTIVE` — specialty lens for Phase 2 only; Phases 1 and 3 stay specialty-neutral (`radonc` | `medonc` | your own `prompts/perspectives/<name>.md`). Unset = no bias. Foregrounds one subspecialty's decision needs without changing the schema.

## Tests

```bash
npm test           # all tests once
npm run test:watch # watch mode
npx astro check    # type check (0 errors expected)
```

2900+ tests across 144 files: DB + schema migrations, ingestion (Telegram, PubMed, Crossref, trade-press article extraction, meeting-portal abstracts and confirm-only matching, PDF text + OCR), the three-phase LLM pipeline (incl. prompt caching + extended thinking), SSRF / DOI / paper-URL / HTML-meta helpers, conference auto-detect, Obsidian export, RSS + JSON API output, NCT + acronym cross-day dedup (coverage index, duplicate detector, drop-command), citation extraction, the v0.10 tag system, the v0.13 trials-to-watch + trade-press ingestion, the v0.30 endpoint-forward card, reader-selectable specialty relevance plus its per-specialty "why it matters", the v0.33-v0.36 effect-size marks (parser, geometry, corpus ruler, and the satori share-card renderer), and the v0.53-v0.55 trial-lineage and grounding work (the update/new-card/duplicate decision table, its authorization gate, comparator grounding, and the identity rules that decide when one card may replace another).

A vitest `globalSetup` builds `dist/` once before collection when it's missing or older than any build input (`src/`, `public/`, `data/digests/`, `data/overrides/`, the Astro config, `package.json`), so the dist-reading tests pass cold, after a branch switch, and after a new digest lands.

## Eval

When iterating on the digest prompts (`prompts/digest-v5-*.txt`), run the eval before shipping a change:

```bash
npm run eval                       # all fixtures
npm run eval -- --save-baseline    # capture current as baseline
npm run eval -- --compare-baseline # diff this run vs baseline
```

The judge scores on factual accuracy, clinical relevance, citation correctness, clustering quality, and hallucinations (any hallucination caps overall at 5/10).

Two things worth knowing before you read a score. The cap means a single unsupported claim pins the run at 5.0 regardless of the other four axes, so the metric is close to bimodal. And there is currently ONE fixture, so run-to-run spread is wide: 5.0 / 6.5 / 7.5 / 8.2 / 8.4 / 9.2 were all observed while fixing genuinely different defects, and one 5.0 was a transient Phase 2 response that returned prose instead of JSON. Treat "passes" as the signal and the decimal as noise until more fixtures exist.

## Conferences (optional)

Conferences are an optional tag on bookmarks. When more than half of a date's sources carry one conference (and none carries another), the published digest displays that conference's badge; each card also shows its own meeting. Bot-ingested sources are tagged automatically from meeting hashtags, meeting hosts (including the ASTRO abstract portal) and year-bearing prose; add conferences by hand via `http://localhost:3001/conferences` (admin form).

## Takedown requests

Email the curator handle in `.env`. 24-hour SLA. Procedure: delete the bookmark row from the admin queue, re-run `npm run build:day --date=<affected date>`, push.

## Disclaimer

AI-generated summaries of public research and social-media content. **Not medical advice.** Verify against primary sources (clinicaltrials.gov, PubMed, conference proceedings) before any clinical use.

## License

MIT.
