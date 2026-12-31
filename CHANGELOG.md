# Changelog

All notable changes to oncbrain are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Fixed
- **The 1am run failed on 2026-12-28 and 12-29 because Dropbox had made source
  files online-only.** A launchd job may not download such a file by default,
  so every read failed with "Unknown system error -11". The job now sets
  `MaterializeDatalessFiles`. Re-run `npm run cron:install` to apply it.
- **A crashed audit was silent.** The audit died in those runs too, and the log
  said "DM sent" when nothing was sent. When the audit does not confirm its DM,
  the run now sends a backup alert with bash and curl, with no node, then a Mac
  notification if Telegram is unreachable (`scripts/lib/audit-alert.sh`).
- **Two hidden cards that a rebuild merged into one stopped the rebuild**
  (2026-11-10). A hide rule matches a card with exactly its recorded sources;
  it now also matches a card whose sources are exactly two or more hidden cards
  put together (slides aside). A card with any other paper or post that was not
  hidden is never dropped.
- **A large PDF could never download from Telegram.** The time allowed was 15
  seconds for any size. It now follows the file size (100 KB/s, at least a
  minute, 30 s with no data), and a network failure is tried twice more in the
  same run, until two files in a row fail that way (2026-12-30: two of ten PDFs missed their digest).

## [0.66.1] - 2026-12-20

### Fixed
- **The 1am run failed when the corpus rerun had pushed to main** (2026-12-16,
  12-20). Its fast-forward failed with git's message thrown away, then a
  two-dot diff counted the rerun's dates as this checkout's unpushed backlog,
  and the push of a branch that was only behind was rejected. Now the
  fast-forward tries 3 times and prints git's error; only this checkout's own
  commits count as unpushed; and a push that origin rejects as not a
  fast-forward merges origin/main (never a rebase) and pushes once more. A
  conflict aborts the merge and fails the run as before.
- **The corpus rerun left the night's last date unpushed for a day.** It now
  pushes before it waits for the next run day.

### Added
- **Search basics.** `/sitemap.xml` (every indexable page, from the built HTML),
  `/robots.txt`, a real 404 page served with HTTP 404 (the DO spec now uses
  `error_document`, not `catchall_document`), a descriptive home page title
  and description, and a footer link to the Oncology Toolkit calculators.

## [0.66.0] - 2026-12-10

Method release for the corpus rerun: the card says how strong its source is,
and a number keeps its meaning (arm, unit, endpoint, trial) from source to card.

### Added
- **Source basis** (`src/lib/source-basis.ts`). Each study is stamped from what
  the build actually read: full text, abstract, meeting abstract, news report,
  post with slides, post only, title only. The evidence label and the Phase 2
  input both carry it ("Seen in a post", "News report", "Title only").
- **Evidence caps** (`src/lib/evidence-caps.ts`). A methodology tag needs a
  design statement in the evidence (phase 3, randomised, RCT; a prior trial's
  design never counts), and the verdict is capped by basis and design: a post,
  news report or title-only record is capped at early signal; practice-changing
  needs a phase 3 RCT or a meta-analysis.
- **Meaning gate** (`src/lib/meaning-gate.ts`). On every grounded card item:
  the arm beside a number is the arm its quote gives it (order lists, tables
  under an arm header, "(A vs B)", "respectively", ± and "with or without"
  only when both sides are arms); the unit class is the same; a bound stays a
  bound; a non-significant ratio is never a gain; a chart label's endpoint and
  timepoint are in its own quote's sentence. Ratios, p values and CIs belong to
  the comparison, not to an arm. The longest arm name wins ("Chemoimmunotherapy"
  inside "Chemoimmunotherapy plus TRT"), "RT alone" is "RT", and a name broken
  at a PDF dash still binds.
- **Prose gate** (`src/lib/prose-gate.ts`). TL;DR, bullets, analysis sections,
  verdict rationale and open questions: a number must be in a source; a trial
  named with a number must own that number in a source sentence (the clause
  runs to the next trial name); a question may ask about a time but not claim a
  result.
- **Primary endpoint rows.** Primary, Follow-up and Safety rows; the Result line
  leads with the endpoint the sources call primary and owns its statistic.
- **Not for, from eligibility.** Exclusion anchors read the nearest eligibility
  heading, guideline scope, contraindications and patient history.
- **One repair pass** per card head with withheld items, with the gate notes as
  input; the repaired head is kept only when it withholds fewer items.
- **Raw answers kept** (`PHASE2_RAW_DIR`, default `data/.cache/phase2-raw`) so
  every gate change replays at no model cost; configurable build-cache TTL.
- **Corpus rerun runner** (`scripts/rerun-corpus.sh`, plan in
  `docs/plans/v0.66-corpus-rerun.md`): resumable, waits on the real usage-limit
  message, `RERUN_MAX_DATES` / `RERUN_NO_PUSH` checkpoints, and a PDF preflight
  that stops when the database or a filed PDF is missing.
- **PDF identity** (`src/lib/pdf-identity.ts`): a filed PDF whose first page is
  another paper is not used as that paper's full text.

### Changed
- Phase 2 prompt rewritten around source basis, one evidence ladder and the
  hard rules stated once, with examples that pass the gates.
- Slide OCR is redacted (emails, phone numbers by cue, US shape or +country
  code) before the model reads it, not only before publish.
- Vision OCR time limit: 2 minutes for the first image, 1 minute once warm.

### Fixed
- False rejects found by live samples and reviews (Fable r2, Codex r3-r4, Opus
  r4, the 11-date sample): true results on real papers and slides withheld by
  arm binding, unit, label and attribution rules. Each fix has a test that the
  swapped or unsupported form is still refused.

## [0.65.0] - 2026-12-09

### Added
- **The question-first card (`card_brief`).** Phase 2 now writes a clinic
  brief, and a study that has one rests at: evidence label ("Early
  follow-up", "Small study", "Weak design", "Expert opinion", "Methods paper",
  "Commentary"... built from the verdict and the card kind, never by the
  model), title, topic (the study-type tag plus a short subject), the paper
  link, ASKED (the question), ARMS or GROUPS (each arm with its regimen and n),
  WHO or PANEL, FITS, NOT FOR, one chart, NOT YET. Who the result fits and
  who it is not for come before the result; what is not known yet comes after
  it. The depth moves into three closed folds named as questions: What else
  did it find? · How sure can we be? · How does it compare, and how was it
  done? Every v0.64 section lands in one of them.
- **One grounded chart per card, from a closed set:** arm bars (a % per arm),
  dose rows (a dose per outcome level, with the no-data zone and a hollow
  dagger mark below it), range axis (a CI band, a bound drawn as an arrow, a
  cited reference line), ratio forest (OR/HR with a 95% CI on a log axis) and
  icon array (printed counts). A single value with no comparator abstains.
  The geometry is pure (`src/lib/card-chart.ts`) and every mark carries its
  value, so a test re-measures the drawing. New theme tokens `--arm-a`,
  `--arm-b`, `--ord`, `--fail`, `--warn`, `--band`, `--track`, `--grid`,
  `--zone`; a verdict hue never appears in a chart.
- **Copy result.** Under the chart, a button copies the grounded share line
  plus the paper link.
- **Paper link row (`src/lib/paper-link.ts`).** "Paper ↗" from the source's
  own DOI or PMID; a PubMed title search when the paper has no ID; a keyword
  search plus "Post on X" when the only source is a post. A curator flag
  (`record_mismatch` override) marks a source record that is another paper:
  the button becomes a keyword search and the record shows only in a warning
  line.
- **`design_brief` v2.** An arm is an object: its name exactly as the source
  prints it (the chart and the share line use the same string), aliases, a
  grounded regimen and n, and an n label. An n printed beside a randomised
  total must equal it or say "analysed". v1 string arms still parse and keep
  their shape. A missing n can come from a coherent CONSORT flow when that
  count is also a source number.

### Grounding
- Every value with a number is a grounded item: the text plus verbatim source
  quotes. The gate (`src/lib/card-brief.ts`, a port of the design loop's
  check.py) refuses a quote that is not a source span; a number not in its
  own quote (so "3 questions" from 26 of 29, 6.8 from 28.0 minus 21.3, and
  91% from 10/11 are all refused); a hedged source number ("such as
  p=0.002") stated firmly; an acronym beside a number that the sources never
  print (a registry line passes only for a trial the sources name); a model
  result that "needs" a dose; an exclusion with no stated anchor, a "scope"
  anchor taken from a result sentence, a built numeric range, an endpoint
  under Not for, a patient group under Not yet; a chart cell whose plotted
  value is not the first number of its label, a bound drawn as a point, a
  forest row with no CI, a value below the no-data edge not marked as
  outside; a share line that binds a value to an arm the chart does not give
  it. One failing chart cell makes the chart abstain; a failing item is
  dropped; a failing share line falls back to the title. An empty Not for
  list reads "None found in the paper." (an empty list does not prove the
  paper states none), and "Not available." when every listed item failed.
- The gate runs after the resume cache in buildDigest, beside the design
  brief. The comparator gate and the primary-claim relabel now scan every
  card_brief surface, and so does the eval (it runs buildDigest).
- **Publish boundary.** Quotes and anchors are source excerpts. buildDigest
  strips them before returning and writeArtifact strips again before disk, so
  no artifact, API file, search index, feed or Obsidian note carries one
  (`test/publish-boundary.test.ts`).

### Hardened (gate review rounds 4-6, holdout rounds 3-6)
Every round of adversarial review on these gates found new ways through, and
every tightening cost real content, so each round was measured both ways: the
reviewer's attacks must be refused AND the holdout cards' true lines must
still publish.
- Numbers: a quote may not start or end inside a number run; signs are kept
  ("-6.7" is not "6.7", a worded decrease may cite a negative change); a label
  heading a percentage travels with its number; a dose convention (EQD2, BED,
  Gy10) must sit beside the card's own number in the quote's sentence, in
  letters or words, so a physical dose cannot be relabelled.
- Exclusions: an anchor is read in its own clause of its own sentence
  (criteria headings and unpunctuated list lines start a sentence; "vs." and
  "e.g." do not end one); a negated exclusion does not count; the item must
  be mostly about its anchor (word-start stems, setting nouns ignored, so
  "Central tumours" no longer cites "tumors larger than 5 cm"); an exclusion
  of "only glioma" series does not exclude glioma; Applies-to runs with its
  clause and Not-for inverts only a restriction; Not-yet wording covers
  "unclear", "incomplete", "not well defined", "not incorporated" and similar.
- Arms: a share-line value binds to the nearest arm in its clause on either
  side, ties broken by the clause's label-first or value-first order;
  "respectively" lines and role-only arms do not bind; a chart row's own quote
  may not give its value to another arm, a "respectively" sentence is read by
  order across PDF line breaks; a bound is never drawn as a point; dropping a
  single-value group that is an arm withholds the chart.
- The TL;DR stands in for a withheld Result only when every number in it is
  already on the card and it binds to the original chart.
- The verdict rationale renders when the brief's caveats replace its group;
  the v0.64 layout tests skip card_brief cards.
- Charts no longer overprint at phone width (forest labels wrap around their
  value; stacked dose rows leave room for the value label).
- PDF identity comes from the PDF's own first page: a title and DOI the first
  page does not print (a reference's) are dropped and the title is read from
  the first page; a PMID needs its DOI, PMID or full title on page 1.
- Holdout grading (5 unseen HyTEC cards; two independent graders):
  round 3 6.8 -> round 6 7.2 mean, every card up, no invented number on any
  card; the round-3 overclaims in the longer read ("lower dose may be enough",
  "supports the 700 cm3 constraint") are gone.

### Data
- Paper 285 was the HyTEC prostate toxicity review (Wang et al., IJROBP 2021,
  PMID 33358229) recorded as Fuller 2018, a trial in its references; corrected
  from PubMed. Paper 271 (an NCCN 2023 talk deck) no longer carries the
  Z0011 JAMA DOI. Three PMIDs that pointed at another paper were removed
  earlier (2026-07-31, 09-20, 10-22). Paper 19's PDF is a CAN-2409 trial, not
  the MROQC paper it is recorded as; its card is grounded in the MROQC
  abstract and is unaffected, but the vault file is mislabelled.

### Unchanged
- A study without `card_brief` renders the v0.64 card. All 1558 built
  HTML/JSON/XML files matched the pre-change build after whitespace and
  asset-hash normalisation. The 314 published cards keep their layout until a
  date is rebuilt.

### Tests
- The 10 design-loop studies as fixtures with SYNTHETIC source text
  (`test/fixtures/card-brief-synthetic.json`: sentences invented for tests,
  same numbers and design facts, no copied full text), every negative case in
  the spec, chart geometry and colour
  tokens, and render tests through Astro's container API
  (`vitest.render.config.ts`, now part of `npm test`).

## [0.64.0] - 2026-12-08

### Changed
- **The card says what the trial compared, at the top.** A new `design_brief`
  field (Phase 2) gives the study type and size and the arms. The card head is
  now three short rows: For (who was enrolled), Compared (each arm on its own
  line with "vs"), Design (the study-type tag, e.g. "Phase 3 RCT", plus the
  size, e.g. "N=1166, 47 hospitals"). PACE-NODES named its population and a
  toxicity number but never said it compared prostate SBRT with and without
  pelvic nodal SBRT. The model writes no design words in this field: five
  review rounds (Codex and Claude) broke every attempt to ground free design
  words such as "randomised" or "double-blind" in the source text. The size
  line may hold only counts; an arm may hold no design word (placebo or sham
  only when the source assigns pts to it); every number must be a source
  number. One bad arm withholds every arm, because half a comparison reads as
  a single-arm study. Curators can fix either half (`--size`, `--arms`).
- **One resting prose line.** The bottom line (`monday_clinic`, now labeled
  "Bottom line") rests under the result; "Why it matters" opens the fold. Both
  used to rest, which with the endpoint block and the For line made five
  stacked blocks before the fold. A card with no bottom line keeps "Why it
  matters" in the open.
- **The fold has five headings, not fourteen.** Up to eleven analysis sections
  plus Enrolment, Rationale and Open questions each rendered as a ruled row.
  They are now grouped: Why it matters · Results · Methods · How it compares ·
  Caveats, with the old labels as run-in leads. The verdict rationale moves
  into Caveats. Detail tables get their captions back (three PACE-NODES tables
  had none). The fold summary names its groups instead of "6 details".
- **Plain English.** VOICE.md gains a Plain English section (one fact per
  sentence, 20 words or fewer; a real subject; the arm named beside every
  number; a table of analyst words to replace, from published cards) and the
  Phase 2 prompt applies it to every prose field. The TL;DR is labeled
  "Result" and names each arm beside its number. The bottom line is 35 words or
  fewer and does not restate the population. "Applies to" now reads "Applies
  to X. Does not apply to Y." (older "Represents" wording is normalized on
  render, split at the right sentence).
- A primary endpoint with no number ("Not yet mature") renders at body size.

### Rebuilt
- The ten latest cards (2026-11-19 to 2026-12-07) with the new prompt. Slugs
  held by slug persistence.

## [0.63.1] - 2026-10-26

### Fixed
- **A day is labelled with a meeting only when the meeting is most of it.**
  One #ESMO26 tweet (SARON) labelled all of 2026-10-25 "ESMO Congress 2026":
  page title, header badge, share preview and Obsidian note, above five
  skin-brachytherapy library papers. Now every tagged source must agree, and
  the meeting must hold a majority of all the day's sources, or, setting
  library PDFs from the drip aside, a majority of the rest with at least two
  tagged sources. Library papers never vote or veto, so they can't lend a lone
  tweet a majority or outvote a real meeting day; a one-source day keeps its
  source's meeting. Measured on
  every published date: 5 lose a label, all mislabels (06-04, 07-08, 07-09,
  08-10, 10-25); none gains or switches. `build/backfill-day-conference.ts`
  relabelled them (only the `conference` field changes).
- **Every meeting a card links to has its pages.** Conference pages, meeting
  tag labels and the tag namespace now read each card's own meeting as well as
  the day label (`meetingsOf`), so a meeting chip on an unlabelled day (an
  ASTRO 2024 card on 07-09) no longer links to a page that was never built.
  This also restores `/conferences/asco-2025/`, dead before this release. A
  conference page's "days" are still only the days it labels; a card from the
  meeting on another day is listed separately and linked to the card itself
  (SARON on 10-25, by the date page's own resolved anchor), and the homepage
  chips count labelled days only. The tag filter rail offers each card's own
  meeting, so 10-25 still has an ESMO filter for SARON.
- `build:day --conf=<slug>` selects every date with a source from that
  meeting (papers and slides included), not only the days it labels.
- **A relabelled date no longer keeps a stale twin note.** The Obsidian note is
  named after the day label, and a rebuild that changed the label left the old
  file behind (eight dates had two). The writer now removes it, but only a file
  whose own frontmatter marks it as this pipeline's digest for that date:
  data/obsidian is the curator's vault, and a hand-made note can share the
  date prefix.

## [0.63.0] - 2026-10-25

### Added
- **ESMO abstracts.** ESMO's presentation site (cslide.ctimeetingtech.com)
  answers a server fetch with an AWS bot challenge, so the pipeline cannot read
  it the way it reads ASTRO's portal. The curator's own browser can:
  `npm run conf:abstracts -- --meeting=esmo --fetch --numbers=<file|list>`
  drives it through Aside, reads each abstract's card once and saves it to
  `data/.cache/conference-abstracts/esmo<year>/<number>.json`. The new ESMO
  adapter is cache-only: enrichment parses that file and never touches the
  site, so the 1am run doesn't need a browser. An abstract is keyed by meeting
  and number (the same abstract under the oral and poster listings is one
  paper), filed on the day it was presented, tagged "ESMO Congress <year>",
  and keeps Background / Methods / Results / Conclusions / trial ID while
  dropping funding and disclosures. A forwarded ESMO link with nothing cached
  fails with the command to run. Published like the ASTRO portal abstracts
  (the v0.60 curator decision).
- **The drip takes URLs, with a priority.** `--stage` queues fetched
  abstracts on the ingest:local drip: late-breakers and orals first, then
  posters, then ePosters / trials in progress, all ahead of the PDF library.
  Re-staging with an explicit --priority updates a waiting item. A drip release files on its
  **release night**, never backdated to the presentation day: backdating a
  nightly batch onto already-published meeting days would rebuild the whole
  day each night (one ESMO day alone holds ~30 abstracts, past the claude-cli
  session limit). A forwarded ESMO link still files on its presentation date.
  Every drip release (library PDF, abstract or trade-press article) is
  announced by curator DM only (`isDripPaper`); only library PDFs are split
  one card per paper, so an abstract and its coverage can share a card.
  Trials in progress keep their "Trial design" section.
- "Clinical trial identification" (ESMO's label for a trial's own NCT) is a
  registration cue; no existing source uses the phrase.

## [0.62.5] - 2026-10-25

### Fixed
- **"ASCO 2026" in a tweet now tags the meeting.** Only ASTRO and ESTRO
  recognised the plain "acronym + year" form; ASCO, ESMO, AACR, SABCS and ASH
  needed a hashtag or the full meeting name, so the ROADS tweet ("ASCO 2026
  Final Results") arrived untagged and lost its ASCO tag once meetings became
  per-study (v0.62.2). For those five the form counts only as branding (at the
  start of a line, or "ESMO 2025:"), because mid-sentence it is usually a
  citation of another trial's meeting ("Positive phase III ASCO 2025,
  NIVOPOSTOP" on the slide of a 2026 review). All seven are guarded against a
  guideline/report/scale word just after the year, a year range (spaced,
  slashed or dashed), and a joined society name (GEC-ESTRO, GEC–ESTRO,
  AUA/ASTRO); ASH is case-sensitive. A colon is branding and beats the
  guideline guard: "ASTRO 2026: International Consensus Guideline…" was
  presented there. A review thread that brands two different meetings
  ("• ASCO 2024: KEYNOTE-689 / • ESMO 2025: NIVOPOSTOP") gets no meeting.
- **The earliest meeting mentioned wins a prose conflict.** Ties between text
  mentions went to whichever meeting is listed first in the registry, so
  "ASTRO 2026 oral; cf. CheckMate 77T at ESMO 2023" could tag ESMO 2023.
  Within one meeting, its earliest phrase is the one compared.
- Measured on all 246 sources, every text surface including slide OCR: 2
  detections change (ROADS, an "ESMO 2025:" UroToday report), both newly
  tagged and correct. Detection runs at ingest, so published tags don't move.
  A source-year rule was tried and rejected: it stripped five UroToday ASTRO
  2024/2025 reports sent months after the meeting.

## [0.62.4] - 2026-10-25

### Fixed
- **Each library PDF gets its own card.** Phase 1 grouped the five skin
  brachytherapy papers released on 2026-10-25 into one "surface mould and flap
  series" card. Grouping is right for several tweets about one trial and wrong
  for PDFs added one by one from the curator's library, each its own study, and
  the drip releases same-topic papers together because it follows folder order.
  After Phase 1, a card holding two or more `ingest:local` papers keeps the
  first (with any tweet, slide or Telegram paper that came with it) and every
  other drip paper becomes its own card (`splitDripClusters`). Each card is
  named from its own title, filed under the site enrichment gave that paper
  (drip nights mix sites), and typed per paper: Phase 1 calls a pile of
  studies a "review", and inheriting that would strip each study's verdict,
  NCT and DOI. A cluster that also holds tweets or Telegram papers is left
  whole, since nothing says which paper they belong to. Slugs stay within the
  64-character limit when a collision suffix is added.
- **Known limitation:** a split paper's type (study report / review / talk)
  comes from its curator note and title words, not a model call. A
  meta-analysis, retrospective review or systematic review stays a study card;
  an unusual title can still be misread. It only applies when Phase 1 merged
  library papers, which the split then undoes.

## [0.62.3] - 2026-10-25

### Fixed
- **A card calls an endpoint "primary" only when its source does.** The Phase 2
  output template opened every card with a `📊 1° EP: ...` bullet, so the model
  labelled the headline endpoint "primary" whether or not the source said which
  endpoint the trial was powered on. The eval judge capped three straight runs
  at 5.0 for it (ARANOTE: "1° EP rPFS" from a tweet that only reports rPFS),
  and 11 published cards carried the same unsourced claim (TALAPRO-3,
  OptiTROP-Lung05, EORTC 22033, ...). The template slot is now neutral, the
  prompt says "primary" is a design claim that needs a source, and a build-time
  check (`src/lib/primary-claim.ts`, inside `buildDigest`, so the eval runs it
  too) removes an unsourced label while keeping the content and numbers. A
  sentence saying the primary is unstated ("no stated primary endpoint", "not
  clear whether rPFS was primary") is the model being honest and is left alone.
- `build/backfill-primary-labels.ts` relabelled the 11 published cards; only
  the label words changed.
- Eval: 8.4 and 8.2 PASS (from 5.0, 5.0, 5.0), no hallucinations flagged.

## [0.62.2] - 2026-10-25

### Fixed
- **A card's meeting tag now comes from its own sources, not the day.** Every
  card on a date inherited the day's conference (the one conference any of its
  sources carried), so on 2026-10-24 five #ESMO26 tweets tagged all nine cards
  "ESMO Congress 2026": four decades-old drip papers and an untagged PEACE-1
  tweet showed an ESMO chip and were filed under the ESMO tag. Each study is
  now stamped at build with the one meeting its sources carry (none if they
  carry none or several), and the chips, filter tags, tag index and the study
  page's crumb use it. The day page header still names the day's conference.
- `build/backfill-meetings.ts` stamped the existing 71 digests from the DB (no
  LLM; only the new field). 28 cards changed: drip papers and journal papers
  on conference days lose a meeting they never had, several mis-dated tags are
  corrected (an ESTRO contouring guideline was tagged ASTRO 2025, the
  organs-at-risk paper ASCO GU 2022), and cards on 2026-05-31, a day with two
  ASCO years and therefore no day conference, gain ASCO 2026. Known gap: a
  tweet the ingest-time detector never tagged (ROADS, 05-30, "ASCO 2026" in
  the text) loses its meeting; re-tag the source to restore it.

## [0.62.1] - 2026-10-19

### Changed
- **Drip papers are announced by curator DM only.** A study built only from
  `ingest:local` PDFs (the downloaded reference library) is old literature
  being back-filled, not news, so `notify:channel` leaves it out of the
  reader post; a date that is all drip papers gets no channel post at all.
  A study with any other source (a tweet, a Telegram paper, a slide) still
  posts. `notify:curator` is unchanged.

### Fixed
- **The 1am push failed on 2026-10-18 and 10-19** with `bun: command not
  found`: the gstack pre-push hook runs `bun`, which was not on the launchd
  PATH. RT-CHARM (10-17) and the first two drip nights were built but stranded
  locally until pushed by hand. `~/.bun/bin` is now on the cron PATH, and the
  failure message points at git's error instead of guessing "auth?".

## [0.62.0] - 2026-10-17

### Changed
- **Vault PDFs are named so you can find them.** A filed PDF used to be the
  first 64 characters of its title, cut mid-word, with no year or author
  (`surgery-and-tile-based-radiation-therapy-versus-surgery-and-ster.pdf`). It
  is now `<year>-<first author>-<short title>`, stopwords dropped and cut at a
  word boundary (`2026-weinberg-surgery-tile-based-radiation-therapy-surgery.pdf`).
- **A different PDF never overwrites another.** Two papers whose names
  collided used to share one file, the second silently replacing the first.
  A different PDF on a taken name now gets `-2`; identical bytes still reuse
  the existing file, so re-sending a PDF stays idempotent.
- `build/rename-vault.ts [--dry-run]` renamed the existing vault (49 files,
  including the vault-only protocols, which get a cleaned version of their own
  name) and rewrote the paths recorded in `papers.pdf_path`, the Obsidian
  notes' wikilinks and the digest artifacts. Only the path strings changed.

## [0.61.0] - 2026-10-17

### Added
- **Local ingestion, no Telegram: `npm run ingest:local`.** For PDFs already
  on disk (a downloaded reference folder, a meeting's abstract book), where
  forwarding each one to the bot is impractical. Point it at files or folders
  (walked recursively) and the PDFs are staged; the nightly cron then releases
  `INGEST_LOCAL_NIGHTLY` of them (default **5**) into that night's inbox, so a
  hundred papers spread over three weeks instead of exhausting the
  subscription in one build. `--now` releases straight away; `--kind=talk`
  tells Phase 1 a PDF is a slide deck, so it publishes as a talk card;
  `--vault --site=<slug>` files a document into the private vault with no card
  (protocols, manuals). `--release`, `--list` and `--dry-run` round it out.
- Enrichment reads a staged PDF from disk instead of Telegram, and only a
  `.pdf` inside the project is accepted. The drip is quiet (no per-item
  "Got it" DM; the duplicate nudge still fires), and it skips the Opus
  figure-reconcile pass to protect the subscription. The free Apple Vision
  figure OCR still runs, and the structured pass can be backfilled later with
  `build/backfill-figure-structured.ts`.

### Fixed
- **The 1am publish failed for 13 nights (2026-10-05 to 10-17).** `astro
  build` died with "Unknown system error -11" (EDEADLK) because Dropbox's
  File Provider was syncing `dist/`. File Provider honours only
  `com.apple.fileprovider.ignore#P`; the legacy `com.dropbox.ignored` flag set
  in the first fix was not enough, which interactive builds hid because they
  usually win the race. `prebuild` now sets both on `dist/` and
  `node_modules/`. Verified by running the real launchd job.

## [0.60.1] - 2026-10-04

### Fixed
- **A randomized trial whose source prints only the arm counts now gets its
  CONSORT flow.** The Phase 2 prompt required an explicit randomized TOTAL as
  well as per-arm allocations, and forbade summing the arms, so the model
  correctly left `consort` empty for SWOG S1827/MAVERICK (the slide reads
  "Total accrual: 304" with "PCI + MRI (n=152)" and "MRI alone (n=151)") and
  for DeLLphi-304 (254 vs 255, no total). The total is now optional: the flow
  draws the arms under a bare "Randomized" node, and the total is never
  back-calculated. Of 57 randomized-trial cards, 22 carry no flow; these two
  were the misses, and the rest are correct abstentions (subgroup or secondary
  analyses, totals without arm counts). They pick it up on their next rebuild.
- **An impossible flow is no longer drawn.** STAR-TREC (2026-08-24) showed a
  non-randomized preference cohort ("40 randomised + 42 by preference") as a
  third arm, 426 allocated out of 384 randomized. A flow whose arms allocate
  more than the printed randomized total is withheld at parse AND at render
  (`src/lib/consort.ts`), so the published card stops drawing it without a
  rebuild. The prompt now also says an arm is a randomized group, never a
  preference cohort, subgroup or analysis population.

## [0.60.0] - 2026-10-04

### Added
- **Conference abstracts straight from the meeting portal.** A late-breaking
  or plenary abstract's journal-supplement DOI is often registered weeks before
  Crossref carries its text: the ASTRO 2026 Red Journal DOIs sat abstract-less
  for 8+ nights while `watch:doi` re-checked them. The meeting's own portal
  serves the full abstract, server-rendered, the day it is presented. Send an
  `amportal.astro.org/sessions/…` abstract link to the bot and it is ingested
  as a paper: title, abstract number, session, presentation date, presenter,
  authors, the Purpose/Methods/Results/Conclusion body and the NCT, tagged to
  the meeting. Send it as "`<link> <doi>`" to attach the supplement DOI, which
  also retires that DOI's watch so it can't be ingested twice. Pairing is
  strict: the message must be exactly one abstract link and one bare DOI from
  the meeting's journal, because `savePaper` matches on DOI first and a stray
  DOI would merge the abstract onto another paper. The abstract is filed on
  its presentation date (when that is within 60 days before the send), so it
  clusters with that day's tweets and slides. The body is located by its label
  text, not its markup, since abstracts on one portal wrap their section
  labels differently, and parsing fails closed if either end of the body is
  missing. A portal outage (5xx, 429, timeout, DNS) retries; a 404 or a page with no
  abstract body fails permanently with a reason.
- **Confirming a DOI after the fact.** Replying "`<link> <doi>`" for an
  abstract already on file attaches the DOI to that row, retires the watch,
  and queues the card's date for rebuild when it is already published, so the
  public card and JSON API pick the DOI up. The DOI token must be one bare DOI
  (`10.x/a,10.x/b` pairs nothing). A confirm naming a different DOI than the
  row already carries is refused with a reply saying so, never swapped
  silently; the watch stays open.
- **The trial's own registration only.** The abstract header names an NCT
  only when the portal marks it as the trial's ("Clinical Trial Number:"),
  never a comparator the body mentions. "clinical trial number" joins the
  registration cues; in the corpus it appears on one source, GI003's own.
- **Duplicate nudge measured from the filed date.** The "previously covered"
  nudge now asks what was covered before the date a source is FILED on, not
  the date it was sent. A portal abstract files on its presentation date, so
  measuring from the send date made the card it was joining look like an
  earlier duplicate and offered a one-reply drop of it. The same applied to
  any re-send that merges onto a row filed earlier.
- **Published like a PubMed abstract (curator decision).** The portal abstract
  text goes into `papers.abstract` and reaches the digest the same way a
  PubMed abstract does. Identity is the portal's numeric abstract id, so the
  same abstract under a second session or an edited title is one paper.
- **Known limitation:** the ASTRO portal renders "≤" as "=" in some
  abstracts. The ingested text carries what the portal serves.
- **`npm run conf:abstracts`**, confirm-only matching. `--index` crawls the
  portal's server-rendered abstract and poster listings (872 ASTRO 2026
  abstracts, retrying a failed page); `--match` ranks them against every
  still-watched DOI's label (trial identifiers and doses weigh most) and
  `--notify` DMs the curator each new top candidate with the exact line to
  reply with. Each DOI/candidate pair is offered at most once, a DOI whose
  confirm reply is already waiting in the inbox is skipped, and the crawl only
  runs when a watched DOI belongs to the meeting's journal (capped at 200
  pages a listing and 5 minutes; a partial index is not cached). Nothing is
  ingested without that reply. `--ingest --url=… --doi=… --date=… [--quiet]
  [--dry-run]` queues a confirmed abstract directly: a different DOI or date
  queues a new item (a DOI is added where none is attached, never replaced),
  an identical re-run is a no-op, and `--quiet` skips only
  the per-item "Got it" DM in a bulk backfill (never the prior-coverage
  nudge).
- **Nightly**: `daily-build.sh` runs `conf:abstracts --match --notify` after
  `watch:doi --check`, so a watched DOI that never gets a Crossref abstract
  still surfaces as a one-tap confirmation.
- One adapter per portal (`src/lib/conference-abstract.ts`); ASTRO's amportal
  is the first. A new meeting is a new adapter entry.

## [0.59.1] - 2026-10-04

### Fixed
- **The 1am Telegram pull can miss a message that is sitting in the queue.**
  On 2026-10-04 the cron's `getUpdates` came back empty while the talk link
  sent the evening before was pending (`pending_update_count: 1`); the same
  offset returned it fine 20 hours later. 2026-05-27 had the same miss. The
  pull short-polled (`timeout=0`), which Telegram documents as "for testing
  purposes only". `pollUpdates` now long-polls (10s) and, if the answer is
  empty while Telegram reports something pending, long-polls twice more.
  Every call keeps the stored offset, so nothing is consumed on a miss and the
  next run retries the same queue.
- **A flaky retry or an overlapping pull no longer fails the cron.** A failed
  retry, or a 409 from a second poller (likelier now that each poll holds the
  connection for 10s), ends the pull with nothing consumed instead of marking
  the run FAILED. A 409 is checked against `getWebhookInfo` first: Telegram
  also returns 409 when a webhook is set, which means every curator message is
  being delivered somewhere else, so that case (and any 409 that can't be
  classified) still fails loudly. Every Telegram call also has a hard client
  timeout, so a stalled connection can't hold the critical cron step for
  minutes. The pull summary now counts skipped non-message updates.
- **Edited messages are never ingested.** An edited link would have landed as
  a new source on the original send date, and an edited `drop <date>/<slug>`
  would have re-run a suppression. The bot's filter already excludes edits;
  `messageOf` now refuses them too.
- The "stale read" warning is now worded as a hint: `pending_update_count`
  also counts kinds the filter excludes (edits, reactions), which are never
  delivered and expire after 24h.

## [0.59.0] - 2026-10-03

### Added
- **Presentations: a third content type for a speaker's talk.** A post
  sharing a talk's slides (a speaker posting "some of my slides" from a
  session) argues a framework across the evidence rather than reporting one
  trial, and neither existing type fit it: `study_report` gave it a bogus
  verdict, `review` rendered it as a bare acronym list. Phase 1 now
  autodetects `content_type: presentation` from the shape of the content,
  and the card leads with a **presentation block**: the speaker (only when
  the sources print the name), a summary of what the talk argued, and an
  **adversarial read**, two to four points on where the argument is weakest
  (the evidence level under each recommendation, referral/selection bias,
  head-to-head data that doesn't exist, assumptions the framework makes).
  Takeaways land in the bullets, a slide's decision framework as a table,
  the slides as the figure gallery, and the cited trials in the same
  callout reviews use ("Trials cited"). 🎤 in the triage rail.
- Like a review, a presentation carries **no verdict, NCT, DOI, primary
  endpoint, CONSORT flow, or methodology tag**. All are forced off at parse,
  so a talk never draws an effect mark, never enters the compare tray, and
  never shows up on a tag landing beside real guidelines. The first real
  build tagged a talk `consensus-guideline`. `isNonStudyContent()` is now the
  one predicate for "review or presentation", so a new surface can't handle
  one and forget the other (verdict strip, DOI backstop, NCT collision
  warning, cross-date dedup).
- **Grounding covers the new prose.** The adversarial read is the surface
  most likely to reach past the slides, so `groundPresentation` withholds a
  summary or critique sentence when:
  - a number fails the same verifier the tables and primary endpoint use
    (decimal separators, `.65`/`0.65`, CI-bound adjacency);
  - a percentage isn't printed as a percentage in the source ("84 patients"
    does not ground "84%");
  - a magnitude is written in words ("ninety-nine percent", "halved",
    "threefold", "one in ten", "a third of"). Narrow on purpose: measured
    against the corpus, a broad version tripped on 1.6% of real prose
    ("twice daily", "grade 2 in 13").
  The speaker survives only as a contiguous name the sources print (accents,
  possessives and middle initials folded). The poster's own name counts only
  when the post says the talk is theirs ("my slides"); someone photographing
  another person's talk is not its speaker. A rejected speaker is replaced
  with "the speaker" on every field of the card, BEFORE synthesis, so the
  day's headline never sees the name; if any trace survives, the card is
  dropped (and the curator told) rather than publish an adversarial read
  under a misattributed physician's name. The comparator gate and the
  dropped-disease-state check audit the summary and the critique too.
- **Cited trials are grounded, on reviews too.** "Trials cited" (and a
  review's "Trials discussed") now keeps only acronyms the sources print as a
  whole token, separator-insensitive. A remembered acronym published as a
  citation is the same fabrication as a remembered hazard ratio, and reviews
  had the gap since v0.16.
- **Talks never enter trial lineage or the drop nudge.** A review or talk
  cites trials; it is never a reading of one. `toTrialReport` abstains on
  both, the acronym coverage index skips them, and the source-facet prompt
  abstains on a talk, so a talk can't supersede a trial card or be offered as
  a one-reply drop against one.
- **Overrides can't undo the invariants.** `enforcePresentationInvariants`
  re-clears NCT/DOI/endpoint/CONSORT/methodology after curator overrides, and
  `presentation` is itself overridable (shape-guarded by the Phase 2 parser),
  so a bad critique point is fixable without re-running Phase 2.
- **Local archive of post images.** Every image attached to a bookmarked
  post is downloaded at full resolution (`name=orig`) into
  `data/obsidian/media/tweets/<date>/` at enrich time, and again at build
  for anything missed. A talk's slides survive the post being deleted. The
  directory is gitignored, LOCAL-ONLY like `papers/`, and guarded by
  `test/publish-boundary.test.ts`. The site keeps rendering slides from
  Twitter's CDN through the embed, so we never re-host a speaker's deck.
  The Obsidian note embeds the archived slides on presentation cards. Kill
  switch: `TWEET_MEDIA_ARCHIVE=off`. The boundary is enforced at runtime
  too: the archiver refuses to write unless `git check-ignore` confirms the
  directory is ignored in this checkout, and `daily-build.sh` never stages
  `data/obsidian/{papers,media}` on either publish path. Downloads go through
  `ssrfSafeFetchBuffer` (host-pinned, size cap enforced while streaming),
  four at a time; a 404/410 leaves a `.miss` marker so a deleted post isn't
  re-fetched on every build. Skipped on `--backfill`, `--dry-run` and
  `--skip-fetch`.

## [0.58.3] - 2026-09-28

### Fixed
- **"The longer read" heading was smaller than its own body text.** A
  /design-review of the standalone study page (three studies, both
  viewports) found the mechanics sound — reading measure ~69ch, a real
  (if quiet) border-top anchoring it to the card above, the depth fold
  open by default — but the `<h2>` itself rendered at 12px against
  0.68-0.75rem for every other small-caps label on the card, AND against
  the 16-17px body prose it introduces: smaller than a caption, on the one
  block of content the whole page exists to deliver. Bumped to 0.875rem
  (14px), same quiet small-caps treatment otherwise.

## [0.58.2] - 2026-09-28

### Fixed
- **The "longer read" link, round three.** v0.58.1 moved it to close the
  "N details"/"Sources" toggle group instead of interrupting it — right, but
  that meant burying it under a fold most readers never open, on a card that
  can run past 1000 words at desktop width. It's now appended INLINE onto the
  end of whichever resting paragraph (why-it-matters, or Monday clinic when
  that's what's showing) actually renders last — the reader runs out of card
  and the offer is in the same sentence, the way a blog excerpt ends "Read
  more →". Built as one HTML string, not a JSX sibling, since the paragraph
  is `set:html` from `linkifyCitations` — a plain sibling anchor renders on
  its own line regardless of CSS `display`.
- **The standalone study page opened collapsed on mobile.** `/study/<slug>/`
  exists to read ONE study in full; its depth fold used to follow the same
  viewport-based auto-expand as a list page (collapsed under 1024px), so a
  phone visit needed an extra tap before showing any analysis. Now rendered
  `open` server-side on that page specifically (`data-standalone` on the
  card root), and `Base.astro`'s viewport sync — which runs on every page and
  would otherwise re-collapse it — is taught to leave a standalone card's
  fold alone.

## [0.58.1] - 2026-09-26

### Added
- **DOI watchlist** (`npm run watch:doi`). A DOI that resolves via Crossref but
  carries no abstract has nothing for the study agent to analyze — a title
  alone. The common trigger is an Elsevier/Red Journal conference-abstract
  supplement (ASTRO's IJROBP supplement, e.g.): those publishers don't submit
  abstract text to Crossref, and `resolveFromDoi` never falls back to fetching
  the publisher page (deliberate — that's what keeps it immune to Elsevier's
  bot-blocking). Rather than publish an empty stub, `--check` re-tries nightly
  (wired into `daily-build.sh`, right after `pull:telegram`) for the SAME doi's
  Crossref record gaining an abstract, and promotes it into a normal inbox item
  when it does — `enrich:inbox` does the real fetch+save through the same
  tested path a live Telegram submission uses.

  `--add-file=<path>` bulk-registers from a citation list (paragraphs
  separated by a blank line: a trial-name line, then a line with the paper's
  URL or bare DOI, hashtag and all — kept verbatim so conference auto-tagging
  still fires once promoted). `--list` / `--remove=<doi>` round it out.

  A title-search fallback (paper-suggest.ts's title-overlap-gated PubMed
  search, reused as-is) was tried and NOT wired to auto-promote: measured
  against 22 real ASTRO 2026 abstracts, searching on the curator's short
  trial-name note false-matched 7 of 9 hits to a plainly unrelated paper (too
  few distinctive tokens for the gate paper-suggest.ts was calibrated for — a
  page's own recovered title, not a 6-word paraphrase). Switching the query to
  Crossref's own (longer, real) title cut that to 3 candidates, all plausible
  on inspection — but a title match still only DMs the curator to confirm
  (the exact suggest-and-forward flow a blocked publisher page already uses),
  never auto-publishes: the worst failure mode here is a wrong trial's numbers
  under the right trial's name.

  Honest caveat, stated in the module header: for an Elsevier abstract
  supplement specifically, waiting on Crossref may be a long shot rather than
  a lag — withholding that content class's abstract text reads as standing
  editorial practice, not a temporary indexing delay. Still worth having for
  the general case (a real transient Crossref gap, a different publisher
  backfilling later).

## [0.58.0] - 2026-09-26

### Added
- **Bare-DOI ingestion.** A Telegram message consisting of a plain DOI with no
  URL wrapper ("10.1016/j.ijrobp.2026.02.001", exactly how a conference
  abstract booklet or a citation-manager export lists one) was silently
  dropped: `extractPaperUrls` needs a scheme, `extractPaperPmids` needs a
  "PMID:" label (a DOI isn't digits-only anyway), and `looksLikeAttemptedShare`
  — the gate for the "couldn't recognize that" reply — also requires an
  http(s) link. No inbox row, no reply, nothing.

  `extractPaperDois` (`src/lib/paper-url.ts`) fills the gap, reusing
  `extractDois`/`isBareDoi` from `doi.ts` — already the enrichment-time
  classifier's own definition of a DOI, just never wired to ingestion. No
  label required: unlike a bare PMID (any random number), a DOI's
  `10.NNNN/...` shape is unambiguous on its own. Several DOIs, one per line,
  in a single message inbox as separate items; a DOI already captured as a
  `doi.org` URL in the same message is excluded so it doesn't inbox twice.

  Nothing changed on the resolution side — `classifyPaperTarget`'s `'doi'`
  branch already existed and already routes to Crossref (there's no PMID to
  key on). This was purely a missing wire between ingestion and a capability
  enrichment already had.

## [0.57.6] - 2026-09-14

### Fixed
- **Lancet decimals read as two integers.** The Lancet family prints "OR 2·80
  (0·75–10·41); p=0·079", and every grounding tokenizer reads `\d+\.\d+`, so
  "2·80" became "2" and "80". A card quoting the paper's own "2.80" was judged
  ungrounded: TORPEdO (2026-09-09) lost its primary endpoint and two results
  tables to numbers printed verbatim in its source.

  `effect-size.ts` and `figure-extract.ts` already normalized middle dots, each
  for its own inputs. Instead of a fourth local fix, source text is normalized
  once at `buildDigest`'s door, so the study agent, the table and endpoint gates
  and the comparator gate read one spelling (the eval calls `buildDigest`, so it
  sees the same). `source-tier.ts` gets the same treatment because the builder
  feeds it raw DB rows. Only a dot BETWEEN TWO DIGITS is rewritten; " · "
  separators and bullets are left alone.

  Measured before writing the rule: 1447 digit·digit occurrences across the 11
  stored papers that use the convention, none of them anything but a decimal
  ("D0·1 cc" is D0.1 cc).

- **The same gate was looser, not only stricter.** A model that echoed "HR 0·53"
  was checked as "0" and "53", two integers that appear somewhere in almost any
  paper. The cell gate now normalizes the card side too, so the value is checked
  as the number it is.

### Notes
- TORPEdO rebuilt with the fix: primary endpoint and the co-primary/exploratory
  table kept, no table dropped, significance no longer withheld, and every
  headline number traceable (the first build flagged five that were not).
- Ten other published cards were built from middle-dot papers. Six carry no
  primary endpoint and are the likeliest to have lost numbers: 05-20
  china-hyperfractionated-sib-ls-sclc, 05-31 can-2409, 06-04 mroqc-adt-patterns,
  06-18 primary2, 07-01 hnscc-reirradiation-consensus, 08-24 star-trec. Not
  rebuilt here: a bulk rebuild exhausts the claude-cli session window.

## [0.57.5] - 2026-09-14

### Fixed
- **A failed nightly build stranded its date.** The cron builds only today and
  yesterday. When one of those builds failed, the run logged it, the window moved
  past the date, and nothing put it on `rebuild_queue`: enrichment queues a date
  for richer data or an out-of-window source, never for a build that broke.
  TORPEdO (2026-09-09) sat unpublished for five days after its one build hit the
  claude-cli session limit, while every later run exited 0 with nothing to do.

  `daily-build.sh` now records each failed `build:day` date and queues it with
  the new `npm run queue:rebuild`, so the drain retries it under its existing
  three-attempt cap. The queueing runs AFTER the drain, not before it. Queued
  first, the drain fails open on the missing artifact and retries in the same
  run, into the same session limit, spending an attempt for nothing.

### Notes
- One pre-existing failure, not from this change:
  `digest-schema-migration` flags 2026-08-29, whose PROTEUS card carries no
  modality/intent/methodology tag. Tests: 2488 across 124 files.

## [0.57.4] - 2026-08-25

### Added
- **A population blocker, one level below the cohort blocker.** v0.57.0 stopped a
  basket trial's lung cohort from superseding its breast cohort by blocking on
  differing `disease_site`. That does not catch two cohorts of the SAME site that
  differ by biomarker or stage — HER2-positive vs HER2-low, node-positive vs
  node-negative, muscle-invasive vs not. Those are exactly the axes
  `conflictingState` already encodes, so lineage now asks it about the two
  readings themselves.

  Evidence stated plainly: the corpus holds exactly **one** cross-date same-NCT
  pair, so it cannot show this guard is NEEDED. What it can show is what the
  guard COSTS — it fires on none of the published pairs — and that is the basis
  for adding it, rather than a story about basket trials. It inherits the
  deliberate hormone-sensitivity exception (mCRPC vs mCSPC is not an axis, so
  TALAPRO-2 survives as TALAPRO-3's sibling), pinned by its own test.

### Notes
- Gate round four still cannot run — the codex usage limit resets 2026-08-30.
- `TRIAL_LINEAGE_AUTOSUPPRESS` stays OFF. Tests: 2481 across 123 files.

## [0.57.3] - 2026-08-25

Working round four's question list by hand, since that round still cannot run.

### Fixed
- **The keyless-casualty rule re-created the bug it replaced.** v0.56.1 made the
  legacy re-point refusal per-identity instead of date-global, then fell back to
  "any casualty without a dedup key blocks everything". Measured:
  `studyDedupKey` returns null for **48 of 126** published studies — "APBI-IMRT
  Florence", "NRG/RTOG 1005", "Tumour bed boost after BCS+WBRT (Dutch cohort)" —
  so that fallback fires on more than a third of drops, which is the date-global
  behaviour wearing a different hat, and its failure mode is a fatal build.

  Names discriminate where keys do not: across all **1128 pairs** of distinct
  keyless published names, zero resemble each other. The refusal now consults the
  recorded name, and blanket-refuses only when there is nothing comparable on
  either side. The residual gap — a target both renamed AND failed, whose new
  name matches neither — is stated in the code rather than papered over; closing
  it wants provenance on `meta.dropped`.

- **Three more writers of override sidecars and digest artifacts were not
  atomic.** v0.56.1 fixed `saveOverrides` and the builder and left
  `npm run override` (the curator's primary way to suppress a card) plus both
  digest backfills on a plain `writeFileSync`. Sixth instance of securing a
  mechanism and leaving another caller open, so this one gets an invariant test
  over all five modules rather than three separate fixes.

### Checked and deliberately NOT changed
- `nct-coverage` builds the cross-day index from the published card's `study.nct`
  rather than re-deriving it from sources, which looked like the same
  uncorroborated-identity defect fixed in v0.57.0. Measuring says otherwise: of
  126 published cards, 33 carry an NCT and exactly **one** disagrees with its
  sources — RADIOSA, where the card is right and the paper misprints ORIOLE's
  registration. Re-deriving from sources there would make it worse. Verified
  separately that the acronym-conflict veto still keeps RADIOSA and ORIOLE apart
  after v0.57.0 stopped unioning `study.nct` into identity.

### Notes
- Gate round four still cannot run — the codex usage limit resets 2026-08-30.
- `TRIAL_LINEAGE_AUTOSUPPRESS` stays OFF. Tests: 2476 across 123 files.

## [0.57.2] - 2026-08-25

### Fixed
- **A merge masked by a new card passed both publish checks.** v0.57.0's guard
  catches a Phase 1 merge through a study-count shortfall, but only when nothing
  else changed. Add one new study the same night and the arithmetic balances —
  two cards became one, one card appeared, total unchanged — while the retired
  slug sits in `slug_aliases` looking like an ordinary rename. Reproduced: `lost`
  empty, `countShortfall` zero, publish allowed, one previously independent card
  gone.

  From slugs and counts alone a merge and a rename are genuinely
  indistinguishable, which is why the first version could not see it. Provenance
  tells them apart: a merged card carries BOTH originals' `source_ids`, a renamed
  card carries only its own, and every study in the corpus records them. A
  baseline study is now reported when its whole source set is absorbed into one
  incoming card that also absorbed another — never for a rename, never for the
  card that survived the merge, and never when provenance is missing on either
  side. Slides are non-substantive on both sides, so a late conference photo
  landing on the surviving card does not read as a merge.

  Measured against `data/digests/`: 45 published dates diffed against their
  state six commits earlier, zero flagged.

### Notes
- Found by self-review against round four's own question list, because that round
  still cannot run: the codex usage limit is exhausted until 2026-08-30. This is
  the second finding recovered from that list by inspection.
- `TRIAL_LINEAGE_AUTOSUPPRESS` stays OFF. Tests: 2469 across 123 files.

## [0.57.1] - 2026-08-25

### Fixed
- **A withheld date shipped main's artifact next to the rejected build's prose.**
  v0.57.0's publish guard restores the digest JSON when a publish would remove a
  live card, but a date publishes as a SET: the artifact and its Obsidian twin
  (`<date>.md`, or `<date>-<conference>.md`) are committed in the same push.
  Reverting only the JSON left the twin from the build that was just rejected —
  prose describing cards the artifact does not contain, which is a worse state
  than either version alone. A withheld date is now reverted as a unit, with a
  companion HEAD never had unstaged rather than shipped on its own. The companion
  sweep is derived from the staged set rather than a hardcoded list, so a future
  per-date committed file is caught by it instead of quietly half-shipping.

### Notes
- Found by inspection, not by review: gate round four could NOT be run — the codex
  usage limit is exhausted until 2026-08-30. Three rounds have each answered both
  gate questions "yes", so `TRIAL_LINEAGE_AUTOSUPPRESS` stays OFF and round four
  remains owed against v0.57.x.
- Tests: 2462 across 123 files.

## [0.57.0] - 2026-08-25

The seven findings round three left open, plus the root cause of the failure that
motivated the whole guard.

### Fixed
- **A publish can no longer remove a card main already has.** Three of round
  three's findings were three mechanisms with one symptom, and none of them goes
  through `meta.dropped`, so the in-builder guard could not see any of them: a
  cron running on a FEATURE BRANCH rebuilds against that branch's stale artifact
  and copies the result over main; Phase 1 MERGES two published cards into one
  cluster, which partition validation accepts and which records no casualty; a
  Phase 1 rename plus a Phase 2 failure where both names yield a null dedup key
  matches neither slug nor key.

  So the question is now also asked at the publish boundary, where it is
  answerable without knowing how the loss happened — compare the artifact about
  to reach main against the one main has (`publish-diff.ts`, run by
  `build/verify-publish.ts` from `daily-build.sh`). Mechanism-independent by
  construction, which also covers the fourth route nobody has found yet. A
  withheld date is restored to main's copy and reported; the rest of the run
  publishes, because the common case is one past date going wrong while today's
  digest is fine.

- **Destructive Telegram authorization identifies the sender, not just the
  chat.** A chat is a room. The allowlist can legitimately hold a private group
  the curator forwards sources into, and every other member of that room had
  inherited the power to unpublish any card. A channel post carries no `from` at
  all, so there is no actor to hold responsible, and that no longer authorises a
  removal either. In a 1:1 DM Telegram gives `chat.id === from.id`, so the
  curator's existing single allowlist entry keeps working unchanged.

- **Auto-suppress now requires a locked-down ingest path.** With
  `TELEGRAM_ALLOWED_CHAT_IDS` unset, `pull:telegram` accepts a source from any
  Telegram user and the 1am cron runs pull → enrich → build with no human between
  inboxing and lineage. A forged source claiming a published card's NCT, with a
  registration cue and the same facet and endpoint, would satisfy an evidence
  gate that reads only what the source says about itself. The gate's inputs are
  attacker-controlled exactly when ingestion is open, so the two settings are one
  decision; `TRIAL_LINEAGE_AUTOSUPPRESS=on` is now ignored, loudly, without the
  allowlist.

- **Trial identity comes from the sources, not from Phase 2.** `study.nct` is
  whatever the model wrote in the card's nct field; the parser checks its shape
  and not that the trial it names is the one the card reports. Unioning it into
  the identity set handed the card a second identity no source claims, and that
  defeats the guard it appears to strengthen: the NCT-conflict check looks for
  disagreement, and a set containing both trials' numbers agrees with everyone.
  Identity is now `ownRegistrations` over the sources alone. The card's nct still
  drives its clinicaltrials.gov link; it no longer gets a vote on what may be
  unpublished.

- **A shared registration is not a shared result.** One NCT covers many cohorts —
  a basket trial registers once and reports breast and lung separately, a
  platform trial does the same per arm. `TrialReport` records no cohort, so to
  every other check those two readings were the same trial, same endpoint, longer
  follow-up: an `update`, and the lung result would have removed the perfectly
  valid breast one. Different disease sites are now a suppression blocker.
  Deliberately a blocker and not an identity rule, so the pair is still detected,
  still linked and still reaches the curator DM; and deliberately not an identity
  gap, so the DM does not offer a one-reply drop for it.

### Fixed — the root cause, not just the blast radius
- **Phase 2 answered the tweets instead of summarising them.** The flake behind
  finding #1 turned out to be reproducible, not random: it hit the same cluster
  four times out of four. That cluster contains a tweet posing a genuine clinical
  question ("Discussion: where does this fit relative to docetaxel and triplet
  therapy? Sequencing questions remain open"), and the model answered it —
  responses opening "Good call " and "This looks" — which is not JSON, so the
  parse failed, the retry failed the same way, and the card was dropped. Each
  time it removed the day's practice-changing trial, silently.

  The prompt already had a trust boundary, but it only anticipated hostile input
  ("ignore previous instructions"). The failure was benign: a colleague's
  question, captured as data. The boundary now says so, names the cost, and the
  final instruction pins the first character of the response. Eval went 5.0 → 9.0
  with all five studies produced.

### Notes
- `TRIAL_LINEAGE_AUTOSUPPRESS` remains OFF. Three rounds have each answered both
  gate questions "yes"; it should stay off until one comes back clean.
- Eval 9.0 PASS. Tests: 2458 across 123 files.

## [0.56.1] - 2026-08-24

The six findings still open from the FIRST gate round, plus two defects that
round three found in the guards v0.56.0 itself added.

### Fixed
- **The prior-coverage nudge took any NCT in the text, not the source's own.**
  Same defect the lineage path fixed in v0.56.0, on the other caller: an ASTRO
  abstract naming RTOG 9408 would match that trial's earlier card and offer a
  `drop` token for it, and `executeDedupDrop` honours a well-formed token without
  consulting the evidence gate. Now uses `ownRegistrations`.
- **The DM header could promise a drop the body never offered.** `anyDroppable`
  was computed from the raw `decisions` map while the lines were computed from
  the DEDUPED prior list, so a droppable prior removed as a duplicate still set
  the header — leaving "Both will publish unless you drop one:" above a list
  where nothing carried a token, which invites the curator to hand-write one.
  Both sides now derive from the same rendered text.
- **The empty-date guard is re-checked at commit time.** Plan time runs it
  against a snapshot taken before Phase 2 and before every other suppression the
  build planned; a curator `drop` landing mid-build, a concurrent build, or the
  build's own earlier iterations can each independently see a survivor and
  together take the last one.
- **`executeDedupDrop` wrote the override before queueing the rebuild.**
  `commitLineageSuppressions` had already been fixed to the opposite order and
  this caller was left as it was. An orphaned queue entry is harmless; an
  orphaned override leaves the card marked suppressed with nothing scheduled to
  remove it, so it comes down silently on some unrelated later rebuild.
- **`conflictingState` did not run on the degraded rerank paths.** The
  clinical-state check was enforced on the LLM's picks and absent from the three
  fallbacks that run when the LLM throws or returns unparseable output — so it
  was strongest when the model worked and gone when it failed. The deliberate
  hormone-sensitivity exception is pinned by a test so it cannot be reinstated
  by accident.
- **Artifact and override writes are atomic.** A torn sidecar fails JSON.parse,
  and `loadOverrides` reads that as "no overrides" — every suppression on the
  date stops applying and hidden cards republish. A torn artifact reads as "no
  prior coverage", which is the input state that makes lineage treat a returning
  trial as brand new. Write to a sibling temp file, fsync, rename.

### Fixed — in v0.56.0's own new guards
- **The publish-regression guard cried wolf on a sibling.** A brand-new
  quality-of-life cluster failing Phase 2 shares an acronym key with the
  already-published efficacy card, so the key fallback reported that card as
  removed while it sat untouched in the output — aborting a healthy publish. The
  guard now also receives what the build DID produce, and abstains when the key
  is ambiguous across two published cards.
- **The legacy re-point refusal was date-global.** Any unrelated cluster failing
  Phase 2 refused every legacy identity re-point on that date, turning a routine
  rename into a fatal unmatched suppress. The question is now asked per identity:
  could one of these casualties BE this override's target.

### Notes
- Round three answered both gate questions "yes" and returned nine findings; the
  seven not fixed here are filed in TODOS.md. `TRIAL_LINEAGE_AUTOSUPPRESS` stays
  OFF.
- Eval 8.8 PASS. Tests: 2428 across 120 files.

## [0.56.0] - 2026-08-24

A second adversarial gate round over the destructive path, run because the first
one's findings 1 and 2 were lost to a capture error. It answered both its gate
questions "yes" again and returned four findings, three of them able to remove a
published card with `TRIAL_LINEAGE_AUTOSUPPRESS` OFF. All four are fixed here.

### Fixed
- **A partial rebuild published a deletion.** `buildDigest` survives a Phase 2
  failure by design — it records the casualty in `meta.dropped` and ships what
  succeeded, which is right for a FIRST build. On a REBUILD it silently
  unpublished a live card: the artifact was overwritten without it,
  `rebuild:queued` saw exit 0 and dequeued, `daily-build.sh` keeps rebuilt past
  dates out of ANNOUNCE_DATES so no DM went out, and `catchall_document` turned
  the dead permalink into a 200 home page rather than a 404. Every layer that
  could have reported it stayed quiet. A rebuild that would lose an
  already-published study now FAILS before the write (`publish-regression.ts`),
  which the queue drain already handles: it retries, then dead-letters loudly.
  Not hypothetical — the triggering flake (Phase 2 returning prose instead of
  JSON) happened during an eval run in this same cycle.

- **The destructive Telegram command had no authentication by default.**
  `isChatAuthorized` treats an unset allowlist as accept-all. That is defensible
  for INGESTION, where the worst case is queue junk a human reviews. It is not
  defensible for `drop <date>/<slug>`, which unpublishes a live card with no
  review using a slug printed on the public site — and `.env.example` documented
  the bot token while omitting the allowlist, so a fresh setup was open to any
  Telegram user who found the bot. Destructive commands now fail CLOSED via
  `isDestructiveCommandAuthorized`: no allowlist means disabled, not permitted.
  Refusals are logged and NOT replied to, since acknowledging confirms the bot
  understood the command. `.env.example` now documents the key.

- **A legacy suppress identity could migrate onto a sibling card.** An identity
  with no `source_ids` matches on NCT and acronym key — exactly the fields an
  efficacy card and its quality-of-life sibling SHARE. When the intended card
  failed Phase 2, the NCT pass resolved to the surviving sibling and suppressed
  that instead. Five committed sidecars are legacy-shaped today, all
  suppressions. A legacy identity may still re-point across an ordinary rename
  (what the mechanism is for) but not across a Phase 2 casualty, which is the
  only signal that separates "renamed" from "vanished".

- **A lone comparator NCT still satisfied registered identity.** v0.55.6 closed
  the multi-NCT cue-bleed and left `if (distinct.length <= 1) return distinct`,
  so a source citing exactly one NCT claimed it unconditionally. The exemption
  rested on a stale measurement ("every one of the 15 NCT-bearing papers"). Over
  all 35: 30 cite one NCT and 10 of those are UNCUED — including an ASTRO 2024
  SBRT abstract whose only NCT is RTOG 9408's (NCT00002597, named as historical
  context) and a hormone-duration paper whose only NCT is NRG GU006's
  (NCT03371719). Both cards were carrying another trial's identity, which is the
  evidence that authorises an automatic unpublish. Every registration must now be
  cued. The cue list was widened to the phrasings the corpus actually uses
  (singular "Clinicaltrial.gov", "Clinical trial information:", and the ﬁ
  ligature `pdftotext` emits for "identifier"), which recovered three real
  registrations; the eight wrong ones now abstain, and abstaining is the safe
  direction.

- **A published DOI was lowercased.** `normalizeDoi` is the single
  canonicalization and it lowercases, correctly, for the `lower(doi)` dedup
  index — but the Phase 2 parse ran the citation through it too, so NEJM's
  "10.1056/NEJMoa2406909" published as "10.1056/nejmoa2406909". The regex
  backstop already preserved casing, so the field's spelling depended on which
  path filled it. `doiAsWritten` shares normalizeDoi's pipeline minus the
  lowercasing; `doiSpellingIn` recovers the source spelling for a DOI read out of
  the normalized column. Pre-existing since v0.55.0 on the parse path; v0.55.6's
  column preference would have added a second route to it. Caught by the eval
  judge (citation correctness 7.0 → 10.0).

### Notes
- `TRIAL_LINEAGE_AUTOSUPPRESS` remains **OFF**. Six findings from the first round
  are still open (TODOS.md), and the flag should not be enabled until a gate
  round comes back clean.
- Eval: 8.4 PASS. Tests: 2403 across 119 files.

## [0.55.6] - 2026-08-24

### Fixed
- **The grounding pass handed a study another source's text.** Papers, bookmarks
  and slide_uploads are separate tables with independent autoincrement ids, so
  paper 1, tweet 1 and slide 1 all exist — and the source-text map was keyed by
  the raw numeric id, aliasing all three. Reproduced by the reviewer: a
  tweet-sourced study received a paper's DOI. One typo producing both failures
  the gate exists to prevent, since the wrong source text can withhold grounded
  prose AND pass ungrounded prose. Keyed by type and id now.

  Introduced in v0.55.0 when the pass moved from build/digest-builder.ts into
  buildDigest. `syntheticIdToSourceRef` had been returning `{type, id}` all
  along; the move dropped the type.

- **A registration cue claimed the comparator after it.** `ownRegistrations`
  scanned each NCT's own preceding window independently, so
  "Trial registration: NCT11111111; comparator NCT22222222" returned BOTH — and
  the comparator then satisfied registered identity, which is the one thing that
  authorises an automatic unpublish. Exactly the failure the function was added
  in v0.55.5 to prevent. A cue now governs the FIRST registration after it: the
  lookback stops at the end of the previous NCT, and a comparator introduced
  afterwards has to earn its own cue.

- **The DOI backstop ignored a paper's own `doi` column.** A paper ingested by
  DOI carries it as a field and may never repeat it in title or abstract, so a
  text-only search left the card at `doi:null` with the identifier sitting right
  there on the source. The v0.54 version consulted the column; the move to
  buildDigest dropped that. The same move also dropped `figure_structured_md`
  from the grounding text, so a number read only from a structured figure looked
  ungrounded.

### Notes
- All three were introduced by this release's own fixes, found by an adversarial
  gate round over the destructive path. `TRIAL_LINEAGE_AUTOSUPPRESS` stays OFF:
  that round returned 11 findings and answered its two gate questions "yes" —
  with the flag on, cards can still be wrongly unpublished. These are the two
  most severe plus one regression alongside them, not the whole list.

## [0.55.5] - 2026-08-24

### Fixed
- **A comparator's trial number could become part of a card's identity.** Trial
  identity is the strongest signal lineage has — a shared NCT authorises an
  automatic unpublish where a matching acronym never can — and it was harvested
  from every NCT appearing in a source's title and abstract. An abstract that
  cites a comparator's registration therefore put that trial's identity onto this
  card, and a later paper about the comparator would have shared an NCT with it.

  A source's registrations are now only the ones it claims as its OWN: a lone NCT
  (nothing to confuse it with), or the ones introduced by a registration cue
  ("Trial registration", "ClinicalTrials.gov", "identifier", "registered"). When
  several are cited and none is claimed, it abstains — guessing which belongs to
  the subject is how a comparator's identity gets adopted, and identity is
  precisely what this must not get wrong.

### Notes
- Measured before writing: of 80 papers, 65 state no NCT, 15 state exactly one,
  and NONE states more than one. The failure was real but had not yet occurred,
  and 0 of 80 papers change identity under the new rule. This is insurance, and
  the last of the two P2s standing between `TRIAL_LINEAGE_AUTOSUPPRESS` and a
  defensible switch-on.
- The registration cues were taken from the corpus, not guessed:
  "ClinicalTrials.gov" (12 occurrences), "identifier" (7), "registered" (4),
  "number" (1).
- A structured source would be better still — PubMed publishes the registration
  in a DataBank field — but it would cover only PubMed-sourced papers, leaving
  tweets, PDFs and trade press on the text path anyway.

## [0.55.4] - 2026-08-24

### Fixed
- **A failed publish could take the predecessor down with it.** Trial lineage
  wrote the suppress override and queued the rebuild BEFORE the successor
  artifact reached disk. If that write threw, the earlier card was suppressed and
  the replacement never published: both cards gone, which is the one outcome
  worse than either alone.

  The pass now STAGES its destructive work and the caller commits it only after
  `writeArtifact` returns. The worst case becomes a successor whose `supersedes`
  line claims a drop that has not happened yet — stale, but nothing is lost.

- **An override could be written with no rebuild to enforce it.** Inside the
  commit, `queueRebuild` now runs BEFORE `saveOverrides`. A queued rebuild with no
  override is a wasted build; an override with no queued rebuild is a card that
  stays live until something else happens to rebuild that date.

- **And that state was permanent.** The commit skipped any slug already present
  in `suppress`, so a run that wrote the override and then failed to queue would
  be skipped forever after — the card live, nothing scheduled to remove it. The
  commit now self-heals: if the prior date STILL publishes a slug its override
  already suppresses, the rebuild is still owed and is re-queued.

### Notes
- `commitLineageSuppressions` never throws. It runs after a publish that has
  already succeeded, and a lineage bookkeeping failure must not fail it.
- This is bookkeeping ordering, not a new guard. `TRIAL_LINEAGE_AUTOSUPPRESS`
  stays OFF; one P2 (count only a paper's OWN registration as corroborating)
  remains before the destructive path is worth enabling.

## [0.55.3] - 2026-08-23

### Fixed
- **A study that failed to build was invisible to the curator.** When Phase 2
  cannot produce a study after its retries, the pipeline records it in
  `meta.dropped` and publishes the day without it — correct, and the artifact has
  carried that list for releases. But `notify:curator` reported only a study
  COUNT, so the DM read "4 studies" and never said WHICH one was missing.

  Observed live: a Phase 2 response opened with prose instead of JSON, dropped
  PRESTIGE-PSMA after two attempts — the day's only tweet-flagged
  practice-changing readout — and the curator would have had no way to know from
  the message.

  The DM now names every dropped study FIRST, above the moved-magnitude and
  supersession lines: those are things the build DID, a drop is something it
  FAILED to do. The internal diagnostic is translated into something actionable
  ("Phase 2 returned unparseable output", "the model call timed out", "rate
  limited") and followed by the re-run command, because this class of failure is
  usually transient and the re-run IS the message.

  The end-of-build summary repeats it too. The pipeline already warned once
  mid-Phase-2, which is one line inside a very long cron log; it now appears in
  the summary block beside "magnitude moved" and "self-consistency", where a
  skim will catch it.

### Notes
- The reader-facing channel post deliberately says nothing about a dropped study.
  A build failure is a curator concern, and "we failed to produce a study" is
  noise to a subspecialist reading the digest.

## [0.55.2] - 2026-08-23

### Changed
- **A trial may be watched across the hormone-sensitivity boundary again.**
  v0.55.1 treated castration-resistant and castration-sensitive as contradictory
  populations and dropped the pick. They ARE different patients, but crossing
  that boundary is what a sibling watch is: TALAPRO-2 (mCRPC) is the direct
  sibling of TALAPRO-3 (mCSPC) on the same drug combination, carrying the mature
  OS readout the newer study has not reached, and dropping it took TALAPRO-3's
  entire related-trials block with it. Losing the sibling is a worse failure than
  the imprecision it prevented.

  The other axes stay, because their crossings are not sibling readouts: a
  HER2-positive trial is not the long-term arm of a HER2-low study, and an nmCRPC
  trial is not the mature reading of an mCRPC one. Metastatic burden, HER2
  status, MMR status, nodal status and muscle invasion still block a pick.

### Notes
- The deterministic state check now drops 0 of 298 published picks (was 3). It
  is insurance for classes that have not occurred in the corpus yet; the
  question-population and design-shape rules in the rerank prompt are what caught
  the pick that motivated v0.55.1.
- `npm rebuild better-sqlite3` was needed after a Node upgrade to 26.7
  (NODE_MODULE_VERSION 141 → 147). 180 tests failed on the native module, not on
  any code change. Worth knowing the next time a full suite fails at once.
- Eval across four runs of near-identical code: 9.2, 8.4, 5.0, 8.2. The 5.0 was a
  Phase 2 response that opened with prose instead of JSON, dropping PRESTIGE-PSMA
  after its retries — an LLM flake the pipeline recorded correctly in
  `meta.dropped`. It is the sharpest evidence yet for the single-fixture variance
  already filed as P3.

## [0.55.1] - 2026-08-21

### Fixed
- **A watched trial could answer a question for a different patient.** The eval
  judge found a pick "whose population doesn't match the open question it claims
  to answer": a phase 1 docetaxel + Lu-PSMA COMBINATION trial in 1L mCRPC
  surfaced under PRESTIGE-PSMA's "sequencing vs docetaxel and triplet therapy".
  A reader clicks a watched trial expecting it to resolve the question for the
  patient the study was about, and an adjacent-population trial quietly wastes
  the click.

  The rerank prompt already required a matching disease SITE and exact drug
  IDENTITY. Two finer rules now sit beside them: the pick must match the
  QUESTION's population — line of therapy, imaging state and hormone-sensitivity
  state each define a different patient, so "mCRPC" on both sides is not enough —
  and the trial's DESIGN must be able to answer the question's shape. A
  sequencing question needs a trial that sequences; a combination trial giving
  both drugs together does not answer it however well the drugs match, and a
  phase 1 dose-finding study cannot settle where a practice-changing result fits.

  A third deterministic invariant enforces the part that can be enforced, beside
  the two already in `parseRelatedTrials` (nct in the candidate pool, question
  byte-identical): a pick whose clinical state CONTRADICTS the study's is
  dropped. Measured against the published corpus, 3 of 293 picks (1%).

### Notes
- The state check is axis-and-synonym based, not a flat exclusive list. The first
  version treated mHSPC and mCSPC as opposites and would have dropped a
  legitimate A-DREAM watch — hormone-sensitive and castration-sensitive are the
  same state, written two ways by two literatures. It now distinguishes a
  different VALUE on an axis (mCSPC vs mCRPC) from a different SPELLING of one.
- This buys precision with recall. On the eval fixture the rerank now ABSTAINS
  where it previously made a weak pick, which raises the score and also trips the
  low-population warning. All 3 corpus drops fall on one card (talapro-3), which
  loses its whole related-trials block: TALAPRO-2 in mCRPC is a defensible watch
  from TALAPRO-3 in mCSPC. If sibling-population watches are wanted, the hormone
  -sensitivity axis is the one entry to relax.
- Eval: 8.5 -> 9.2 on the run that motivated this, 8.4 on a re-run of identical
  code. Both PASS; the spread is the single-fixture variance already filed as P3,
  and neither number should be read as precise.

## [0.55.0] - 2026-08-20

### Fixed
- **The eval passes for the first time: 5.0 → 8.5 against a threshold of 8.**
  Factual accuracy 4.0 → 9.0, citation correctness → 10.0, clinical relevance
  → 9.0. The judge's read: "Ship-quality digest — accurate, well-cited, cleanly
  clustered."

- **The day's headline led with the wrong study.** A confirmatory OS update
  outranked a practice-changing readout sitting beside it. The cause was not
  Phase 3's story selection: EVERY study came back `confirmatory`, because the
  Phase 2 prompt says "prefer `early-signal` or `confirmatory` over
  `practice-changing`" — and the source tweet said "Practice-changing." in so
  many words. Conservatism is right when the source is silent on impact; it was
  overriding explicit evidence. The prompt now treats the source's own
  characterisation as the signal it is, and Phase 3 orders the top line by
  verdict rather than by recency.

- **A population qualifier could be genericised away.** "enzalutamide +
  leuprolide in nmCRPC with rising PSA" became "biochemical recurrence with
  rising PSA after primary therapy" — the hormone-sensitivity state deleted from
  every surface. In oncology the disease-state prefix IS the finding, and a
  prostate reader cannot tell from the generic phrasing whether the study applies
  to their patient. The rule now binds every field in BOTH phases: the study
  name, tldr, bullets, sections, significance, monday_clinic, interpretation,
  verdict.audience, and the cross-site tldr Phase 3 writes.

- **A DOI the source supplied was dropped.** `DigestStudy` had no `doi` field at
  all, so a DOI arriving in tweet text had nowhere to go — `nct` survived only
  because the prompt asks for it by name. Studies now carry `doi`, with a regex
  backstop under the model (exactly one DOI in the sources, or nothing) mirroring
  pdf-meta.ts. Returned verbatim, not normalised: normalizeDoi lowercases, which
  is right for identity and wrong for a quoted citation.

- **Trial design could be asserted without a source.** A `Design` section reading
  "Randomized, N=400" when no source said "randomized" is a fabricated
  methodology claim, the same class as a fabricated number — and it slips in
  precisely because most trials reported that way are randomised.

### Notes
- **The comparator grounding gate was never running in the eval.** It shipped in
  v0.54 inside build/digest-builder.ts, and the eval calls buildDigest from
  llm-pipeline.ts directly — so the quality gate was scoring an artifact
  production does not ship, and v0.54's factual-accuracy movement came from the
  prompt alone while the gate sat untested. Both the gate and the DOI backstop
  now live in buildDigest, so the eval, build:day and the rebuild drain all
  exercise them. A protection the measurement cannot see is a protection you
  cannot claim.
- A new warning names any disease state the sources state that the card never
  carries. It WARNS, never repairs: the fix is a rewrite of clinical prose, which
  no deterministic pass can do safely.
- Disease-state matching is token-aware. Plain substring search inverts the
  meaning: "nmCRPC" contains "mCRPC", so a source naming only the non-metastatic
  state would have reported the metastatic one as dropped.
- Remaining eval gap at 8.5: one related-trials pick whose population does not
  match the open question it claims to answer. A different subsystem (v0.13).

## [0.54.0] - 2026-08-20

### Fixed
- **The digest invented comparator trials and gave them effect sizes.** The eval
  judge found cards citing "VISION (NEJM 2021): Lu-PSMA-617 monotherapy rPFS
  HR 0.40 vs SOC in post-taxane mCRPC" and characterising DESTINY-Breast04 as
  established prior art — a trial, a publication, a setting and a hazard ratio
  that appear in no input. On a digest whose whole premise is that every number
  traces to a source, that is the failure mode the product rules out.

  The prompt was asking for it. `vs leading data` is defined as "how this result
  sits against the trials that currently define practice (name them)" and marked
  EXPECTED, not optional — and the trials that define practice are, by
  construction, not in the day's sources. So the model was being told to reach
  into training memory. The prompt now permits NAMING a prior trial as context
  and forbids attaching any figure to it (N, HR, median, %, p, year, journal)
  unless a source states that figure.

  A build-time gate enforces it, because a prompt is a request and a gate is a
  guarantee — the same posture as the figure grounding gate. Any sentence that
  attaches a number to a trial the card's own sources never mention is WITHHELD,
  at the finest unit that contains the claim: the offending bullet, not the
  bullet list; the offending section, not the fold. Every long-form surface is
  audited, not only the comparative one.

  Eval on the recorded fixture: **factual accuracy 4.0 → 8.0**, citation
  correctness 6.0 → 8.0, overall 5.0 → 6.5, and the hallucinations block is
  empty. The judge's read is now "Grounded and cleanly clustered with no
  fabricated numbers."

### Notes
- The gate's scope was MEASURED against the published corpus, not assumed.
  Requiring every named trial to be sourced withheld 105 of 124 cards (85%) —
  naming prior trials as context is what the comparative sections are for, and
  CLAUDE.md asks for it. Narrowing to a number ATTACHED to an unsourced trial
  brings that to 4 cards (3%), all four of which assert a named trial's statistic
  that no source contains: POP-RT, SABR-COMET, TALAPRO-2, SWOG S8814.
- Every false positive removed was measured, not guessed: staging descriptors
  (N0M0), trial phases (III), modalities (SRS), dosing schedules (BID), journals
  (NEJM) and bolded English (BEFORE) were each read as trial names first.
- Still open, and now the eval's cap: the top line can pick the less urgent story
  of the day, a population qualifier can be dropped in summarisation, and a
  source DOI can go unrecorded. Editorial problems, not fabricated ones.

## [0.53.2] - 2026-08-20

### Fixed
- **The enrich-time "previously covered" DM offered to delete a card it had no
  evidence to delete.** Since v0.26 that nudge has attached a one-reply
  `drop <date>/<slug>` to EVERY raw NCT or acronym match, with no check on what
  the two sources actually report. It predates trial lineage and knew nothing
  about it, so it was the ungated twin of the build-time DM: `executeDedupDrop`
  applies the structural guards (never empty a date, record the target's
  identity) but deliberately NOT the evidence gate, which means a removal the
  message PROPOSES is a removal the curator can act on. Offering one for a
  trial's quality-of-life paper against its efficacy card invites deleting a
  finding the new source never reported.

  The offer is now opt-in per prior, cleared only when the two readings report
  the same objective — or a long-term report maturing the primary-efficacy
  reading it extends, forward only. A prior that does not clear still gets the
  heads-up, with the mismatch named, and no token.

  The header is gated on the same decision. Gating only the per-prior lines left
  the invitation standing: each line prints its own date and slug, so a curator
  reading "Both will publish unless you drop one" could hand-write the command
  from the line itself. The whole message is now composed in one pure function,
  because the header is part of the offer.

  The FULL evidence gate deliberately does not run here and cannot: a source has
  no `primary_endpoint` until Phase 2, so the endpoint, estimate and
  maturity-regression preconditions are unavailable at enrichment time. This is a
  narrowing of what gets proposed, not a claim of completeness.

## [0.53.1] - 2026-08-16

### Fixed
- **The effect-size mark drew no error bar when the interval was written without
  a "95% CI" label.** `HR 1.40 (0.91-2.13)` parsed to a bare point: the estimate
  rendered, the interval did not. It surfaced on NRG-GU005, where the interval
  crossing 1.0 IS the finding — SBRT was not superior, and the mark showed a dot
  with nothing around it.

  An unlabelled bracket is now read, but ONLY where it directly follows the ratio
  and contains it. Elsewhere it stays ignored: without the "CI" token this is
  just two numbers in brackets, which equally matches a dose range, an IQR or a
  date span. A dose range beside a ratio still draws a point alone.

  A failed check now means different things depending on the label. A LABELLED
  interval that cannot contain its estimate is corrupt or mis-paired data and the
  whole mark still abstains. An UNLABELLED one is simply evidence the bracket was
  never an interval, so the point is drawn rather than the mark deleted.

- **The mark's accessible label announced "95% CI" for intervals whose source
  never stated a level.** `describeEffect` defaulted a missing level to 95 —
  harmless while every parsed interval carried a label, a fabrication as soon as
  unlabelled ones were readable. It now says "interval 0.91 to 2.13" when the
  level is unknown, and carries a stated 90% through as 90%.

## [0.53.0] - 2026-08-16

### Added
- **A trial that comes back is now classified, not just flagged.** The pipeline
  had exactly one response to a trial the digest already covered — a "previously
  covered" DM offering to drop one card — which collapsed three different
  situations into one. The build now tells them apart:

  - **update** — the same objective, matured. An ASTRO abstract becomes a JAMA
    paper; follow-up doubles; the estimate moves. The newer reading publishes
    today with a `supersedes` line back to the earlier one.
  - **new card** — a different objective. NRG-GU005 published its quality-of-life
    results and its co-primary efficacy results as two papers. Those are two
    findings a subspecialist reads differently, and folding them into one card
    splices two headline numbers together. Phase 1 now splits them.
  - **duplicate** — the same reading again, nothing new.

  An LLM extracts a closed enum (`report_facet`, `maturity`, `followup_months`,
  the trial's own acronyms) at enrichment; every branch downstream is plain code,
  so the verdict is testable and a model returning nonsense abstains rather than
  acting. Same split as the figure grounding gate.

- **Auto-suppression is DEFAULT OFF** (`TRIAL_LINEAGE_AUTOSUPPRESS=on` enables).
  Lineage detects, links and asks; a human authorizes removal. Evidence and
  permission are separate: `gateAuthorized` says the evidence sufficed,
  `autoSuppress` says whether the build may act. A flag grants permission, never
  evidence — an evidence refusal stays refused with the flag on.

  Off by default because five adversarial review rounds each found a new route to
  a wrongful unpublish, and the guards that closed them (shared registration,
  named and equal endpoints, known and non-regressing maturity AND follow-up, one
  substantive source per card, full facet classification) leave the path so
  narrow it rarely fires anyway. Better a stated policy than "safe because six
  preconditions rarely align."

- **The curator DM names anything that was removed or proposed for removal**, and
  offers a one-reply `drop` ONLY where a human can legitimately authorize it: an
  identity gap they can resolve by reading both cards, or a policy hold where the
  evidence already passed. Never for an evidence refusal.

### Fixed
- **A source could enrich successfully and never publish.** The rebuild queue
  fired only when a collision merged content into an ALREADY-PUBLISHED date, and
  the real failure misses on both counts: a paper whose enrichment finally
  succeeds days after ingestion keeps its original `bookmark_date`, so it is
  created fresh on a date the two-day build window has passed. The organs-at-risk
  dose-constraints paper survived three submissions this way — sent 08-09 (the
  URL 403'd), re-sent 08-10 as a PDF whose enrichment failed twice and only
  landed on 08-13, by which point no build would target 2026-08-10 again.
  Enrichment now queues any source landing outside the build window, on all three
  paths (papers, slides, and tweets, which had no queueing at all). Publishing
  2026-08-10 recovered two stranded studies.

- **`savePaper` reported no date for a row it had just inserted**, silently
  disabling that queue guard for exactly the newly-created papers it was for.

- **The drain could delete a rebuild request it should have honoured.** The cron
  builds yesterday, then today — and today's lineage pass can queue yesterday
  AFTER yesterday was built. `--skip` treated that as "already rebuilt".

- **A hand-edited override could abort the nightly build.** `'source_ids' in id`
  throws a TypeError on a primitive, so `identity: { slug: "corrupt" }` killed
  `build:day` outright. Malformed identity now fails closed instead.

- **A `drop` reply skipped every guard.** Suppression grew an elaborate gate and
  all of it sat upstream of `executeDedupDrop`, which wrote the override
  directly. Manual drops now refuse to empty a date (counting cards a previous
  override already hid) and record the target's identity, so the override
  survives the rename that suppressing causes. The evidence gate deliberately
  does NOT apply — a curator sees what the classifier cannot.

- **An override could hide the wrong card.** Suppressing removes it from the
  artifact, so the next rebuild renames the survivors and a vacated slug can be
  inherited by a sibling. Overrides now record source rows, and provenance
  filters every match rather than breaking ties — a live slug is not proof of
  identity. Slides are excluded from the comparison, so a late conference photo
  cannot invalidate an override and fail the publish.

- **A suppression could orphan the day's headline.** Phase 3 writes `top_line`
  over every study Phase 2 produced and overrides apply afterwards by design, so
  dropping a card can leave the day led by a number no surviving card carries.
  The build now warns and names the orphaned figures.

### Notes
- Every destructive path consults one function, `suppressionBlockers()`, which
  reports ALL failing preconditions rather than the first. Short-circuiting meant
  a pair that also failed on maturity was labelled an identity gap — and that is
  the label the DM treats as human-resolvable, so mislabelling one blocker as
  another was a hole through the whole gate.
- The endpoint is compared before maturity or follow-up can call something an
  update. An overall-survival hazard ratio is not an update of a
  progression-free-survival one, and no amount of added maturity makes it one.
- Unknown is never treated as equal: an unnamed endpoint, an unknown maturity or
  an unknown follow-up each block a removal on their own.
- Phase 1 splits a trial's separate REPORTS, not details within one report. A
  subgroup discussed inside a single report stays with its parent card; the
  eval's clustering axis holds at 9.0.

## [0.52.0] - 2026-08-11

### Changed
- **The Monday-clinic line now rests on the card instead of folding into the
  depth.** Measured over the built corpus, **105 of 117 cards buried it** — the
  one sentence naming which patient in front of you tomorrow the study moves,
  and which it does NOT — behind a disclosure, while ~59 words of "why it
  matters" sat in the open. For a reader scanning at 90 seconds that is the
  wrong sentence to hide.

  Showing both is not redundant. `significance` and `monday_clinic` have
  essentially ZERO textual overlap (median Jaccard **0.000** across the corpus,
  p90 0.04) because the Phase 2 rules force them onto different angles:
  significance is what is ADDITIVE to the literature, monday_clinic is WHICH
  PATIENT. The v0.26 rule that only one long-form surface may rest was written
  when significance was the only such field; keeping both costs **+37 words**
  at rest against a fold that now runs past 1000.

  Still exactly one render. When significance is absent the clinic line already
  occupies the resting slot, so the new block requires significance to be
  present, and the guard against a clinic line that merely restates the verdict
  rationale is unchanged. Verified 111 of 111 studies with a clinic line render
  it, none twice.

  Styled as a decision rather than more analysis: a left rule and a small
  sans-serif kicker, not another tinted box on a card that already has several.

## [0.51.0] - 2026-08-11

### Added
- **The card now offers "The longer read →".** The long-form `interpretation`
  shipped in v0.45 and NOTHING advertised it: 109 study pages carried a ~550
  word analysis while the DATE page — the primary daily surface — had no `href`
  to a study page at all, only a share URL. The analysis was generated,
  grounded, deployed, and invisible. It now reaches **236 pages**.

  Placed directly after the at-rest prose, which is where a reader who wants
  more has just run out of card. Styled quiet on purpose: sans-serif, muted,
  hairline rule. It is an offer, not a call to action, and it sits inside the
  90-second scan the card exists to protect.

  Rendered only when an interpretation actually exists, so it never promises a
  page that merely repeats the card, and suppressed on `/study/<slug>/` itself
  via a `standalone` prop — `shareUrl` is set on every surface INCLUDING the
  study page, so it could not be used to detect "already here".

### Notes
- The regression test reads `dist/` and asserts the anchor specifically, not the
  share URL that was present all along. This was a wiring bug of the kind a
  component unit test cannot catch: every piece worked, nothing connected them.

## [0.50.1] - 2026-08-11

### Content
- **Unpublished 2026-07-20**, a duplicate of 2026-06-10. Both dates carried a
  single study — RTOG 0848 — built from the SAME JCO paper (same pub date
  2026-06-09), ingested twice as two paper rows. Removed the later one, because
  2026-06-10 is the paper's natural home; `find:dups` had suggested the
  opposite on a plain later-date-wins rule.

  Removed as a whole date rather than suppressed: the study was that date's
  only content, and suppressing a day's only study leaves an orphaned headline.
  Verified no dangling internal links (0 date links, 0 study links in `dist`);
  the only other mention of the string was an unrelated `pub_date` field.

- **Two of the three flagged "duplicates" were kept, deliberately.** Acting on
  `find:dups` output unreviewed would have deleted real content:
  - **SUPREMO** 07-07 is the trial result (10yr OS 81.4% vs 81.9%, PMRT omission
    safe); 07-09 is an editorial CRITIQUE of it (chest-wall-only RT cut CW
    recurrence 1.1% vs 2.5%, RNI prohibited). Different cards, different verdicts.
  - **ARTO** 06-12 is the primary biochemical-response readout (92% vs 68.3%);
    07-07 is the OS update (median NR vs 50 mo, HR 0.55) — exactly the case the
    tool's own header warns is intentional.

### Notes
- Audited the 8 studies carrying no `interpretation`: every one is a tweet-only
  source (179-4284 chars, no full text) and three are `review` content type.
  That is precisely what the Phase 2 rules say to abstain on, so no action was
  taken. The abstention rule is working as specified.

## [0.50.0] - 2026-08-11

### Fixed
- **Overrides now survive the study being renamed.** Every override key is a
  slug, and a slug is derived from the name Phase 1 writes — so a rebuild
  renames studies and the override silently stops matching. This failed TWICE in
  one cycle: an edit no-op'd (v0.45.1) and three suppressions republished hidden
  duplicates (v0.49.0), putting RADIOSA, EXTEND and PEACE-2 on the live site
  twice each. v0.49.0 made the suppress case fatal, which stops the silent
  republication but still leaves the curator to repair it by hand every time.

  The sidecar now records an `identity` for each target — the study's `nct` and
  `name` — written by the CLI when the override is created. When a key no longer
  matches, `applyOverrides` re-points it: NCT first, because a registration is
  exact, then the acronym key (`studyDedupKey`, shared with the cross-date
  duplicate finder) for the many studies with no NCT. The build log names the
  move, e.g. `re-pointed peace2-old-name → peace-2`, so a rename is visible
  rather than absorbed.

  **A match must be UNIQUE.** Two studies answering to one identity leaves the
  key unresolved and the suppress fatal, because guessing would either delete a
  card the curator wants or republish one they hid — both silent. An exact slug
  match always wins over an identity match, so a live key is never re-pointed.

  Identity is also read from `digest.meta.dropped` when the target is ALREADY
  suppressed and therefore absent from `sites` — without that, re-adding a
  suppression for a hidden study recorded nothing and stayed as fragile as
  before.

  Backfilled into the 5 existing override sidecars (7 identities). Legacy
  sidecars with no identity block keep working by slug exactly as before.

## [0.49.0] - 2026-08-11

The back catalogue is current: **0 of 41 dates stale**, 110 of 118 studies carry
an `interpretation`, 73 per-arm CONSORT outcomes.

### Fixed
- **An unmatched SUPPRESS override now fails the build instead of warning.**
  This bit for real on the final rebuild. A suppress override is the curator's
  explicit decision to hide a card — almost always a cross-date duplicate — and
  the slug is its only handle. Rebuilding renamed three studies, so three
  overrides silently stopped applying and three deliberately-hidden duplicates
  went live, announced by nothing but a `WARN` inside a summary line:
  `radiosa` → `radiosa-mfs-posthoc`, `extend` → `extend-trial`,
  `peace2-pelvic-rt` → `peace-2`. RADIOSA, EXTEND and PEACE-2 each rendered
  twice.

  It fails rather than guesses. Resolving the intended study by acronym was
  considered and rejected: `studyDedupKey` derives from the study NAME while an
  override stores a SLUG, so any fallback is inference — and over-suppressing
  (silently deleting a card the curator wants) is as bad as under-suppressing.
  A failed build is loud and one CLI call to fix; a silent republication is
  invisible. Operationally cheap: a fresh date cannot carry a stale override, so
  this can only fire on a rebuild of a past date, which is precisely the hazard.

  Note this is the SECOND failure mode of slug-keyed overrides found this
  cycle, after v0.46's edit-override no-op. Slug persistence (v0.46) does not
  cover it, because a suppressed study is absent from the published artifact and
  therefore has no previous slug to hold.

### Content
- **2026-05-17 and 2026-05-18 rebuilt** — the last two stale dates, and the
  oldest artifacts in the corpus (built 2026-07-19). 13 more per-arm outcomes,
  all grounded. IMPORT HIGH carries THREE arms with three outcomes, a shape no
  positional value-pairing could have expressed.
- The three restored suppressions take cross-date duplicate groups from **6 to
  3**; the remaining three (RTOG-0848, SUPREMO, ARTO) are pre-existing curator
  decisions, listed by `npm run find:dups`.

## [0.48.2] - 2026-08-11

Rebuilds 23 more dates. 39 of 41 dates are now current.

### Content
- **23 dates rebuilt.** Every date except 2026-05-17 and 2026-05-18 (the two
  largest, 18 and 10 studies) is now on v0.48.
- **42 per-arm CONSORT outcomes** across 21 studies, all audited: **42/42
  grounded in their own source, and every attribution spot-checked against the
  source sentence.** Sources state arms in whatever order they like — "82% S vs
  80% AS", "61.0% (Experimental) vs 28.6% (Control)", "64.5% and 62.3% in TNT
  and CRT groups, respectively" — and the model followed the wording each time.
- **3 studies correctly ABSTAINED** (STAMPEDE abi-enza, RAVES QoL, NCT04273893):
  their sources report a combined effect size with no per-arm figures, which is
  exactly the case the v0.48 rules say to emit nothing for.
- **Slug persistence held 19 published slugs across these two batches with zero
  retirements**, including on the oldest dates — the ones that had accumulated
  the most historical churn (2026-05-18 alone has 39 retired slugs on record).

### Notes
- No code changes. The three "ungrounded number" classes reported during
  verification were all defects in the ad-hoc audit script, not in the data:
  it read `image_ocr_text` (the column is `image_ocr_texts`), it did not decode
  the HTML-entity middle dot, and it keyed `source_ids` on `bookmark` when the
  artifact writes `tweet`. That last one blanked the source text entirely for
  tweet-sourced studies and produced 14 false "ungrounded" verdicts. Recorded
  because the same three traps will bite the next person who audits this corpus
  by hand.

## [0.48.1] - 2026-08-10

Rebuilds 21 more dates onto v0.48, plus the two defects that batch surfaced.

### Content
- **21 dates rebuilt** (2026-05-27 through 2026-07-26). 24 of 41 dates now carry
  `interpretation`. **18 per-arm CONSORT outcomes** landed across 9 studies.
- Audited: **18/18 arm outcomes grounded in their source, 18/18 attributed to
  the correct arm.** RADIOSA is the case that justifies the v0.48 design — its
  source states the CONTROL arm first ("15.1 months ... for the SBRT group
  versus 32.2 months ... for the SBRT with ADT group") while its CONSORT lists
  the experimental arm first, so positional inference would have printed the ADT
  benefit under SBRT-alone.

### Fixed
- **The content publish-boundary guard false-positived on standard
  terminology.** It flagged "Eastern Cooperative Oncology Group (ECOG)
  performance status score" from paper 67 as leaked full text. It was not: the
  phrase reached dist on the pages of `arto`, `rtog9804` and `radiosa` — three
  studies that do NOT cite paper 67 — and paper 67's own study page never
  contained it. The model wrote a standard scale name.

  The guard now scopes each probe to the pages of studies that actually CITE
  that paper, which is where a quote could physically come from (Phase 2 runs
  per-study and sees only that study's sources), and additionally ignores lines
  appearing in more than one paper's local-only text (189 of 5839 probes: CC
  license blocks, scale names, and our own injected
  `[row association uncertain: ...]` markers, which are not source text at all).
  A sentence unique to one paper appearing on that paper's own study page still
  fails the guard, which is the case it exists for.

- **A catch-all endpoint family was being given a shared ruler.** `corpusDomains`
  bucketed `other::HR` like a real family, so unrelated endpoints pooled onto one
  axis and narrowed it. An HR of 5.34 against the resulting 0.33-3 window goes
  off-scale, and `markGeometry` then reports `pointOffScale` so `EffectMark`
  refuses to draw — the mark silently vanishes rather than lying, but it
  vanishes. `other` is the ABSENCE of a family, not a family, so those data now
  fall through to a per-datum domain that always contains their estimate.
  Affects 1 of 36 current corpus marks; the value is in what it stops.

### Notes
- The middle dot also occurs HTML-entity-encoded (`15&#xb7;1`) in stored
  abstracts, which `normalizeNumericText` does not decode. No production
  grounding path compares against entity-encoded text today (figure grounding
  uses OCR, self-consistency uses rendered card text), so this is recorded
  rather than fixed — it cost two false positives in a manual audit.

## [0.48.0] - 2026-08-10

### Added
- **The CONSORT flow carries the RESULT as its last link.** Each arm now ends in
  its primary-endpoint outcome, so the diagram runs enrolled → randomized →
  allocated → *result* and the two arms' numbers sit directly under each other
  for comparison instead of the flow stopping at allocation.

  **The outcome is emitted by Phase 2 and attached to the arm — never inferred
  here from the order of `primary_endpoint.stat_value`.** That inference was
  built as a hypothesis, measured, and rejected: of the 36 studies carrying a
  consort object, 15 have two parseable endpoint values but **zero** carry arm
  labels, **zero** have a detail table that passes `armColumns`, and **zero**
  can have labels matched to arms. The ordering convention is not stable either
  — DBCG-HYPO states its CONTROL arm first (`24.7% vs 19.5%` against arms
  `[50 Gy/25 fr, 40 Gy/15 fr]`) while bladder-adjuvant-rt states the
  experimental arm first, and IMPORT-HIGH has three arms against three values.
  Positional matching would eventually print the experimental result under the
  control arm, which is a clinical error rather than a layout bug.

  Guards, because this is the one consort field that ATTRIBUTES a number to a
  patient group: the prompt requires the same endpoint across arms, verbatim
  values, source-stated attribution (explicitly NOT the left-to-right order of
  an "X vs Y" phrase), and abstention for ALL arms when any of that is
  uncertain. The parser caps the label at 48 chars and drops prose rather than
  truncating it mid-number, and the renderer shows the outcome row only when
  EVERY arm has one — a result under one arm and a blank under the other reads
  as "the other arm had no result", a different and wrong claim.

  The field is OMITTED when absent rather than written as null, matching how
  `content_type` omits its default: 74 of the corpus's 76 arms have no outcome
  and emitting a null on each would rewrite every consort object for no gain.

  Verified on a real rebuild (2026-05-27, SENOMAC): sentinel-node-biopsy-only
  → `5yr RFS 89.7%`, completion-axillary-dissection → `5yr RFS 88.7%`, matching
  the source sentence "89.7% ... in the sentinel-node biopsy-only group and
  88.7%" — attribution read from the text, not from position.

## [0.47.0] - 2026-08-10

### Fixed
- **CONSORT diagrams rendered nowhere, and had not since v0.30.** StudyCard has
  TWO mutually exclusive fold renderers: the v0.30 structured `analysis_sections`
  fold and the legacy emoji-IMRD `depthSections` fold, the latter gated behind
  `!hasAnalysisSections`. The CONSORT markup lived ONLY in the legacy branch, so
  when v0.30 (fbfa55e) made Phase 2 emit `analysis_sections` for 94% of cards,
  that branch — and the only CONSORT render path with it — switched off.

  **36 of 122 studies carry renderable consort data (>=2 arms). All 36 were
  suppressed. Zero diagrams rendered, for eight releases.**

  Nothing failed loudly, which is why it survived: `parseConsort` still parsed,
  the field still shipped in every artifact, `consort` stayed in
  `EDITABLE_STUDY_KEYS`, and the scoped CSS still shipped in every page's bundle
  with no markup to match. That orphaned CSS was the tell — `.consort-flow`
  styles present in `dist`, `class="consort-flow"` count zero.

  The diagram now lives in its own component (`ConsortFlow.astro`) used by BOTH
  folds, so the two paths cannot drift again, and the structured fold renders it
  as its own `Enrolment` row (mirroring the Results-table fallback beside it).
  Removed 54 lines of CSS that were duplicated into StudyCard.

  Verified: 0 -> 36 study pages, 208 pages total. STELLAR now draws
  629 enrolled -> 30 excluded -> 599 randomized -> 302 / 297.

### Notes
- The regression test asserts the END of the chain — markup present in `dist`,
  checked across the structured and legacy fold populations SEPARATELY. A unit
  test on `parseConsort` would have stayed green through the entire outage. It
  was verified meaningful by reverting the fix: it fails listing all 36 studies.

## [0.46.0] - 2026-08-10

Slug instability, fixed at the cause and repaired for what it already broke.

### Fixed
- **A rebuild no longer renames a study's URL.** `study.slug` came from Phase 1,
  derived from the NAME the LLM had just written, so rebuilding a date silently
  moved permalinks: `stellar-tnt-larc` → `stellar`, `larc-sib-crt` →
  `nct02195141`, `irock` → `irock-rcc-sabr-contouring`. Identity now comes from
  PROVENANCE instead of the name — the same study is assembled from the same
  source rows, which the LLM cannot rewrite — and the previously published slug
  is held across the rebuild.

  Matching is deliberately conservative, because reusing a slug WRONGLY (a
  published URL pointing at a different study) is worse than the breakage it
  fixes. An unchanged slug ranks first, then NCT equality, then source overlap;
  matching is strictly one-to-one so a cluster split hands the published slug to
  one half and mints a fresh one for the other; and **a stated NCT
  disagreement vetoes the match outright** even when the two share every source,
  mirroring `prior-estimate.ts` (one source can legitimately cover two trials).

  Runs BEFORE overrides are applied, which is required rather than incidental: a
  curator sidecar is keyed to the slug on the live site, so the persisted slug is
  the one it has to match. Running it after would reintroduce the silent no-op.

- **Retired per-study paths now redirect instead of silently serving the home
  page.** `.do/app.yaml` sets `catchall_document: index.html`, so a dead
  `/study/<date>-<slug>/` returned **HTTP 200 with the home page** — never a
  404, no error anywhere, a shared link just quietly decaying into "the site".
  Each retired path now renders a `noindex` redirect to its date, which is
  always truthful: the study is either on that page under its current name, or
  the curator suppressed it.

  **181 retired paths across 29 dates** were recovered from git history — every
  slug any date has ever published that it no longer carries. The scale is the
  finding: this was not the 7 paths the v0.45.1 rebuild broke, it has been
  happening on every rebuild for the life of the project.

  Aliases ACCUMULATE (merged forward from the previous artifact, never
  recomputed) or a second rebuild would forget the first one's rename, and an
  alias colliding with a live study is dropped so a redirect can never shadow
  real content.

### Notes
- Verified end-to-end by renaming a published slug and rebuilding: Phase 1
  emitted `beacon-hcc`, the build held the published name, and no spurious alias
  was recorded. The 29 seeded artifacts are a byte-exact additive edit (239
  insertions, 0 deletions) — the round-trip was checked against the builder's own
  serialization before touching a published file.

## [0.45.1] - 2026-08-10

Rebuilds the five most recent dates onto v0.45, plus the two fixes that rebuild
surfaced.

### Content
- **12 studies across 2026-07-29 / 07-31 / 08-01 / 08-07 / 08-08 rebuilt.**
  Every one now carries an `interpretation` (12/12), median 542 words (497-606).
  Audited against their own sources: **99 distinct numbers, 0 ungrounded**, and
  no prose run shared with the licensed full text.

- **The v0.45 coverage rule is now VERIFIED**, which the release itself could not
  claim. Over these 12 studies `vs leading data` went **41% → 100%** and
  `Discussion` **66% → 100%**, while the source-dependent sections correctly did
  NOT inflate (`Results` 75% → 75%, `Safety` 41% → 41%). The rule moved the
  interpretive sections and left the descriptive ones alone.

### Fixed
- **`interpretation` could carry a DERIVED number.** A real emission wrote "MDA
  under 1.6mm" over source values of 1.55 and 1.42: the claim was true, the
  threshold was invented, and "1.6" appears nowhere in the paper. The prompt now
  forbids computing, rounding or synthesising a new number to summarise several
  source values — quote the source's own. This is the one grounding miss in 117
  numbers across the first audited build.
- **`npm run override` had no `--interpretation` flag**, so v0.45's claim that
  the field is curator-editable was only half true: the key was accepted from a
  sidecar but nothing could write one. Added, with an empty value clearing it.

### Notes
- **A rebuild changes slugs, and slugs are the per-study permalink AND the
  override target.** These five dates kept 5 per-study URLs and broke 7. It also
  broke an override mid-session: a sidecar written against `irock` silently
  became a no-op when the next build renamed the study to
  `irock-rcc-sabr-contouring`, reported only as a WARN. Pre-existing behavior,
  not from this release, but it makes a full backfill materially more expensive
  than it looks. See TODOS.
- One rebuild dropped all three tags from an already-correct study
  (DBCG SKAGEN-1), caught by `digest-schema-migration` and restored via the tag
  overrides. Rebuild output is not monotonic; the test suite is what makes that
  safe to notice.

## [0.45.0] - 2026-08-10

The long read. Ingestion is the expensive part of a study-agent call and it is
already paid: prompt 9,150 tokens + VOICE 4,030 + excerpt ~2,935 median is ~16k
input against ~1,100 output tokens for everything a card shows. Generated
analysis is ~7% on top. And the material is there — across the 51 cards backed
by a full-text excerpt, the excerpts hold 2,183 distinct measure-anchored
quantities and the cards use 943 of them (43%).

### Added
- **`interpretation`: a 350-600 word interpretive read, rendered ONLY on the
  standalone `/study/<slug>/` page.** Not on the date or site pages, which stay
  a 90-second scan. That page previously rendered the identical StudyCard,
  duplicating the date page and earning nothing; it is now the depth
  destination. Curator-editable and clearable via `npm run override`.

  **Scoped to interpretation, not reportage**, and the boundary is deliberate
  rather than stylistic: how the result sits against the trials that define
  practice, which methodological choices should move confidence and in which
  direction, which decision it changes and which it leaves untouched. NOT a
  fuller retelling of the paper. The site is commentary on a copyrighted
  literature, not a substitute for it — a comprehensive retelling would be both
  the weakest thing to publish and the least useful to a subspecialist who can
  read the paper. `test/publish-boundary-content.test.ts` is the mechanical
  backstop; the prompt additionally forbids close paraphrase of consecutive
  source sentences.

  The parser abstains below a 600-char floor. Its failure mode is the inverse of
  `significance`: a short interpretation means the model padded or abstained
  badly, and half a section is worse than none.

  Verified end-to-end on a real rebuild (2026-07-15, STAMPEDE): 567 words in 4
  paragraphs, **all 15 distinct numbers verbatim in the source**, and **zero
  12-word runs shared with the source text** (no quotation). Renders on exactly
  1 of 122 study pages — the one date rebuilt — and on no date page.

### Changed
- **`vs leading data` and `Discussion` are now EXPECTED sections, not optional.**
  Measured over the corpus they appeared on 54% and 45% of cards while `Design`
  reached 93%: the descriptive sections got written and the interpretive ones
  got skipped, which is backwards for the reader who cannot reconstruct them
  from an abstract. NOTE: this rule is shipped but NOT yet verified — the single
  date rebuilt already carried both sections before the change, so it is no
  evidence either way. Coverage needs a multi-date rebuild to measure.

### Notes
- **A rebuild can change a study's slug, and therefore its permalink.** The
  2026-07-15 rebuild renamed the study, moving it from
  `/study/2026-07-15-stampede-abi-enza/` to
  `…-stampede-abi-enza-nonmet/`. Pre-existing rebuild behavior, unrelated to
  this release, but it means a backfill silently breaks previously shared
  per-study links. No content artifact ships in this release for that reason.

## [0.44.0] - 2026-08-10

At-rest card reconciliation: the two prose caps that actually bind now match
what the model needs, and the headline number stops being bolded twice.

### Changed
- **`significance` 55 → 65 words (hard ceiling 75); `monday_clinic` bounded at
  50.** Measured over the 122 published cards, these are the ONLY at-rest caps
  that bind: 62% of `significance` values sit within 10% of the cap and 28
  exceed it, and `monday_clinic` had no numeric cap at all while running to a
  53-word maximum. The instruction now matches the artifact instead of being
  routinely overrun. The TL;DR (median 19 of 25 words) and verdict `rationale`
  (median 23 of 30) caps were deliberately left alone: nothing presses on them,
  so raising them would buy nothing.

### Fixed
- **The endpoint statistic was hero-bolded twice, one line apart.** Since v0.30
  the card leads with `primary_endpoint.stat_value` and renders the TL;DR
  directly beneath it; both ran through `emphasizeStats`, and both promoted
  their first effect-size token to the same `.stat-key` hero class. On 52% of
  the cards carrying an endpoint (27/52) the reader's eye landed on the
  identical bolded number twice. The card now paints a TL;DR token that
  restates a quantity already shown above as PLAIN TEXT. Across the corpus this
  takes duplicate hero emphasis from 27 cards to **0**, with no card losing a
  number and no other emphasis touched (a `p=0.021` the endpoint does not carry
  keeps its own).

  Done at the DISPLAY layer, not in the prompt, deliberately: the TL;DR renders
  ALONE — with no endpoint block beside it — in the RSS feed, the search index,
  the flat RecentFeed on the home and /studies pages, and the Obsidian export.
  Telling Phase 2 to drop the statistic from the field would have silently
  stripped it from four surfaces to de-duplicate one. The stored `tldr` is
  unchanged; only the painting differs.

  Matching compares MEASURE-ANCHORED ATOMS ("hr 0.48", "64.5%", "20.4 mo"), not
  whole strings. String containment was implemented first and failed on the two
  shapes the corpus actually contains: a compound endpoint stat whose component
  the TL;DR restates (`35.8 vs 20.4 mo, HR 0.48` against `HR 0.48 (0.25-0.91)`),
  and the journal `v` / `vs` abbreviation (`64.5% v 62.3%` against
  `64.5% vs 62.3%`). Atoms also make it safe in the direction that matters:
  `HR 0.6` and `HR 0.62` are simply different atoms, so a shorter decimal can
  never swallow a longer one's emphasis, and an unanchored number (a bare
  `0.62`, a lone p-value) is never matched at all.

## [0.43.2] - 2026-08-10

Three defects found by adversarial + codex review of the v0.41-v0.43 excerpting
work, plus the correction of a measurement claim that work rested on.

### Fixed
- **A drop-kind heading matched on its FIRST WORD, so prose that opened with one
  deleted the section beneath it.** `classifyHeading` treated any line starting
  with a keyword like "funding", "summary", "disclosure" or "author" as a
  section to discard — and everything under it, to the next heading, went too.
  A real consensus paper (EANO) lost 2,611 characters of its recommendation
  votes to a line reading `Summary of cohort and radiation planning`. The fix
  asks a different question: does the line have the SHAPE of a label
  (short, or punctuated, or title-case) rather than merely start like one, and
  an email address or URL is never a heading. A flat word-count cap was tried
  first and failed both ways — it rejected the real
  `AUTHORS' DISCLOSURES OF POTENTIAL CONFLICTS` heading and still let the
  prose through. Across the 54-paper corpus this recovers **11,093 characters**
  with the table count unchanged at 69.
- **`verdict.audience` was truncated at 80 characters while its own contract
  said 120.** 15 of 104 published cards shipped an eligibility gate cut
  mid-phrase — the one line that tells a reader whether a study applies to
  their patient. The cap now matches the documented contract.

### Changed
- **Excerpt budget 50,000 → 40,000 characters.** Measurement showed 40k → 50k
  buys ZERO additional tables and zero additional Results characters, and the
  median stored excerpt is 11,740 chars (only 8 of 54 papers reach 49k). 40k
  keeps the one thing the step above 24k does buy — truncated table blocks drop
  from 6 to 1 — at ~15% less prompt.

### Documentation
- **`npm run quality-eval` must not be used to A/B two build configurations.**
  Six runs over a byte-identical artifact scored 6.4/6.6/6.8/6.9/6.9/6.9, so
  run-to-run noise exceeds every config difference measured during v0.41-v0.43;
  the personas do not correlate with each other (r ~ +0.13) and the judge reads
  the digest JSON, not the rendered card. **Several quality claims recorded in
  the v0.41.0 and v0.42.0 notes rest on single runs and are hereby marked
  UNMEASURED** — including the 6.7 → 7.4 result that motivated the 50k budget.
  The excerpting work's DETERMINISTIC gains are unaffected and stand: tables,
  grounded-number counts, and figure/table reach are exact counts.
- **TODOS: the richer excerpt is landing behind the fold.** Grounded numbers per
  card roughly doubled (594 → 1226) while the share visible AT REST fell
  20.6% → 12.9%, because at-rest surfaces are hard-capped by prompt design.
  Converting richer source into a better 90-second read is a card at-rest budget
  decision, not another prompt or validator change.

## [0.43.1] - 2026-08-10

### Fixed
- **The self-consistency audit read a Lancet middle dot as a different number.**
  Found by running it on a real rebuild: PEACE V-STORM's TL;DR wrote
  `HR 0.62 ... p=0.063` while its own table wrote `0·62` and `0·063` — the same
  values, two typographies — and the audit reported the headline as untraceable.
  Now normalised through the same character class `figure-extract` already uses
  for exactly this reason. Corpus flags stay at 1 of 122 (CAN-2409, real).

## [0.43.0] - 2026-08-09

Every number on a card was grounded. The card still disagreed with itself.

### Added
- **A self-consistency audit.** `validateStudyTables` grounds every table cell
  against source content, so no cell carries a number the paper doesn't contain.
  Nothing checked the card against ITSELF, and the multi-date quality-eval kept
  finding the gap: *"contradicts its own table's 92% whole-group value — the
  single most visible number on that card isn't the one in its table"*, *"a table
  that contradicts its own headline number"*, *"fix the 92%→90% RFS slip"*. Both
  numbers are grounded, so every existing guard passed.

  The invariant: when a card renders a table, every value in its TL;DR should
  appear somewhere in the card's own body. Advisory — it logs for the curator the
  way tag emissions and magnitude moves do, and can never block the 1am build.

### Why it is shaped this way
- **Label matching was built first and thrown away.** Prose and tables name the
  same quantity differently ("RFS" vs "Freedom from biochemical/clinical
  relapse", "overall" vs "Whole group"), so anchoring on a row label missed the
  real slips entirely; loosening it to proximity produced 200 flags over 122
  cards, essentially all spurious, because a label like "Tamoxifen" appears in
  prose in a dozen unrelated contexts. Traceability needs no synonym dictionary.
- **Calibrated on the corpus, not guessed.** Over the 41 published digests (122
  cards, 61 with a table) it flags 1 — CAN-2409, whose TL;DR headline
  `DFS HR 0.70 (0.52-0.94, p=0.016)` appears nowhere else on a card whose only
  table is a safety table. Against the experimental rebuilds where the eval found
  contradictions it flags 3 of 3, including a fabricated POSEIDON subgroup HR
  that a separate eval had independently called out.
- **Scoped to cards that render a table.** Without one, a headline number
  legitimately appears only in the TL;DR, and the same rule flags 11 of 122.
- Bare integers are excluded: years, doses, fraction counts and arm sizes are not
  claims, and matching them adds noise without signal.

## [0.42.0] - 2026-08-09

Everything v0.41 left open, closed.

### Fixed
- **Phase 1 grouping was handed the full excerpt for every paper of the day.**
  The v0.41 sizing analysis modelled Phase 2, which is per-study; Phase 1 is
  per-day and scales with N. Measured on 2026-08-07: 71,421 chars into a single
  clustering call, heading for ~250-300k once the back catalogue is backfilled,
  on the claude-cli subscription window that is the binding constraint.
  Clustering needs identity (title, journal, abstract, NCT), which
  `itemToTweetShape` emits before the excerpt, so a 4,000-char head cap keeps all
  of it: 71,421 → 19,864 chars, 28%.
- **A guideline no longer gets an efficacy verdict it cannot earn.** New
  `consensus` verdict (🧭). Across five builds of the same BEACON-HCC document
  the analyst returned `unclear`, `challenges-soc`, `confirmatory`,
  `confirmatory`, `challenges-soc` — run-to-run variance, which both quality-eval
  personas flagged independently. Adding the enum to VOICE.md and to the prompt
  was NOT enough: the next build still chose `challenges-soc`. It is now assigned
  deterministically at build time from the `consensus-guideline` methodology tag,
  the same posture as `stripReviewVerdicts`. The rationale is preserved, which is
  where "what it changes" belongs.
- **`isSectionComposed` claimed section-selection over an unsegmented body.**
  Europe PMC collapses whitespace, so an OA body arrives as one line, became a
  single `## Body` block, and the study agent was told references and disclosures
  had been omitted when nothing had been. One unheaded body block with nothing
  dropped now reports as the fallback it is.
- **`captionKey` truncated at 60 characters**, so an ITT table and a
  per-protocol table whose captions diverge only after that collided and both
  received the longer block's body while each reported `aligned: true`.
- **A source document could forge a `## ` section label**, inventing a boundary
  the composer never created and flipping a legacy row's provenance. Both
  forgeable control strings are now defused where a body is emitted.

### Added
- Tests for every branch the v0.41 audit found uncovered: `looksTabular`'s gutter
  path and `LAYOUT_MAX_RATIO` (the two guards that keep prose out of the table
  tier, which had zero execution because every fixture was under four lines),
  `truncateCleanly` via its already-exported seam, `CHROME_HEADING`, the
  trade-press call site with a realistic sectioned article, the backfill CLI's
  guards, and the grouping cap. 2,069 tests, up from 2,041.

## [0.41.0] - 2026-08-09

The analyst was reading the title page. Now it reads the tables.

### Fixed
- **`fulltext_excerpt_md` was the first 8,000 characters of the PDF, which for a
  text-layer paper is the title page, the author affiliations and the
  conflict-of-interest block.** `llm-pipeline` labelled that block
  "Methods/Results excerpt" while it contained neither. Measured across the 31
  filed PDFs: 30 were truncated, the median analyst saw ~10% of the document,
  and the leading slice reached **zero** table blocks and **zero** figure
  captions. BEACON-HCC was cut mid-word inside its abstract at `framewor`, so
  the four tables carrying the consensus — at offsets 17,888 through 71,000 —
  were never seen, and the published card correctly reported the allocation
  rules as "not in source text". Trials survived the bug only because
  `papers.abstract` is a separate column carrying the primary endpoint;
  guidelines and consensus statements, whose payload is back-matter tables, did
  not.

### Added
- **`src/lib/fulltext-sections.ts`** — segments a document at its own headings,
  drops references, disclosures and front matter, then spends the character
  budget in priority order: tables and figure captions first, then Results, then
  the article body. Pure functions, no LLM: the structure is recoverable by rule
  from poppler output, so paying a model to find it would be slower and less
  repeatable than a regex.
- **A second `pdftotext -layout` pass, used for table blocks only.**
  Reading-order extraction detaches a table's column from its rows — BEACON's
  Table 1 emitted nine class definitions and then a loose run of `17/18 (94.4%)`
  and `15/18 (83.3%)` with nothing tying a percentage to a class. Layout mode
  keeps the row intact. Prose stays on reading-order, where `-layout`
  interleaves a two-column page into nonsense.
- **`npm run backfill:fulltext`** (`--id` / `--date` / `--all` / `--dry-run`) to
  re-extract already-filed PDFs. No LLM, no network. Deliberately does not
  rebuild any digest: a backfill must not silently change what a published day
  says.

### Changed
- Excerpt budget 8,000 → 50,000 characters, overridable with
  `FULLTEXT_EXCERPT_CHARS` (drop it to 8,000 for a mass rebuild). The floor
  matters more than the ceiling: at the *old* 8,000 the section-aware fill
  already reaches 46 table blocks where the head slice reached none, for the
  same token spend.
- The Phase 2 prompt label now states what the row actually holds. A composed
  excerpt is self-identifying (it emits `## ` block labels); a legacy head slice
  gets the honest "may be front matter rather than Methods/Results" wording
  instead of a claim that its omissions were deliberate.

### Artifacts
- **The table tier now has a share FLOOR, not just a ceiling.** Tables led the
  excerpt but shrank proportionally as the budget grew: on BEACON-HCC the same
  four tables (byte-identical, 7,859 chars) were 33% of a 24,000-char excerpt and
  19% of a 50,000-char one, and the rendered class-by-framework grid disappeared
  from the card. Nothing was dropped from the input; it was diluted out of
  attention. Prose is now capped once tables are placed.
- **A grid no longer needs numbers in its cells to be a required table.** The
  Phase 2 must-table list was entirely numeric-outcome shaped, so it never
  covered the thing a guideline actually carries: stage or class by modality with
  a recommendation strength, this framework versus the one it competes with,
  scenario by appropriateness rating, per-class panel agreement.
- Measured with `quality-eval` on 2026-08-08, 24,000 vs 50,000: overall
  **6.7 → 7.4**, accuracy **6.0 → 7.7**, oncologist persona **5.0 → 7.8**.

### Row association
- **A table whose values cannot be tied to its rows is now refused, not
  rendered.** `pdftotext -layout` restores row association only for rows whose
  cell text fits one line; where a cell wraps, the label and its value land on
  separate lines. The analyst guessed, and BEACON's panel-agreement table reached
  the card with real published percentages against the wrong classes — which the
  quality-eval oncologist flagged as "don't screenshot that table for tumor board
  without checking the PDF first." Such blocks are now marked
  `[row association uncertain: ...]` and the Phase 2 prompt forbids rendering
  them as a table or attributing their values to rows; an unattributed range is
  still allowed. 24 of 56 table blocks in the corpus are marked.
- **Detection only. A forced-mapping repair was written and then removed**,
  because review showed it reproduced the corruption it was meant to fix: it
  folded values in indent order rather than document order (a right-aligned
  numeric column scrambles every row), it counted column headers and publisher
  footers as rows, and the fold was destructive. All three repairs it produced on
  the corpus were wrong, one attaching a real `cT4a` row to a download stamp.
  Refusing costs nothing measurable — the repair branch fired on 0 of 25 aligned
  blocks at the shipped default.
- The marker is our own instruction channel written into untrusted PDF text, so
  a forged `[row association ...]` in a source document is defused before ours is
  added.

### Guards worth knowing about
Each of these exists because it was measured failing, not anticipated:
- Watermark stripping is gated on **repetition and on being a slice of a real
  watermark word**. A frequency-only gate deleted `ENRT`/`MDT` (both PEACE
  V-STORM arms), `TNT`/`CRT` (both STELLAR arms) and `SOC` (STAMPEDE's control);
  matching single letters deleted `G3`, `T2`, `N0` off their own table rows.
- A `-layout` block replaces its reading-order twin only if it is within 3× the
  size **and** looks like a grid (≥2 column gutters per line). Without the shape
  test, ~7,000 characters of two-column Discussion prose entered one excerpt
  under `## Table 1: Baseline characteristics`.
- The leading block is treated as droppable front matter only when it is under a
  quarter of the document **and** the document is over 15,000 characters. A
  trade-press PDF whose first heading was "Background and Study Design"
  otherwise lost its entire numbers-bearing lede — the DFS hazard ratio, the
  pCR, and the NCT — while reporting success.
- The backfill CLI honours `savePaper`'s OCR-downgrade rule and skips scanned
  PDFs, so `--all` cannot overwrite a clean PMC excerpt with noisy Vision OCR.

## [0.40.0] - 2026-08-03

The channel post said the same thing three times. Now it says it once.

### Changed
- **The Telegram post and the card it previews no longer repeat each other.**
  The card carries the day's finding; the message carries what the card cannot,
  which is the list of trials and the link. On a day with a single study the
  message shrinks to the disease site and the verdict, because the card headline
  has already named the trial.
- **The date card reads as a composition instead of a paragraph.** The headline
  now breaks at the writer's own punctuation, so the result leads and the caveat
  follows in smaller, quieter type. A headline with nothing beneath it sits in
  the middle of the card rather than at the top with an empty half below.
- Fewer trials are listed before the post says "and N more", because a long
  message pushes the card off the bottom of a phone screen, and the card is the
  part people actually look at.

### Notes
- Nothing on the card is rewritten or summarised. The sentence is the one the
  curator wrote; only the point where it breaks is chosen. Splitting it into
  invented fields was considered and rejected, because effect sizes are quoted
  verbatim here and a paraphrase would put an unsourced clinical claim on the
  most-shared surface the project has.
- Per-study cards are untouched: their headline stays at the top so the
  effect-size mark can sit directly beneath the number it draws.

### Fixed
- The check that copyrighted paper text never reaches the site could time out
  under load and fail as though it had found a breach. A guard that cries wolf
  teaches you to ignore it.

## [0.39.2] - 2026-08-01

### Added
- A check that copyrighted paper text never reaches the published site. The
  existing guards confirm the site's *structure* carries no full-text fields;
  this one reads the words, because the analysis step is given the full text as
  background and could in principle quote a sentence of it into a summary. That
  would leave the structure perfectly correct and publish the sentence anyway.
  Ordinary bibliographic material is allowed through by name: titles, abstracts,
  author lists (including society authors, which read like prose), and the
  curator's own conference-slide photographs.

### Notes
- Audited the live corpus while adding it: 380 samples of local-only paper text
  checked against every published page, and nothing published traces to anything
  other than a title, an abstract, an author list, or a slide the curator
  photographed. The boundary holds.

## [0.39.1] - 2026-08-01

### Fixed
- The public channel announcement could be triggered just by loading its code.
  The private curator message was protected against this in v0.39 and the
  channel post was not, which is precisely the kind of gap that appears when two
  near-identical pieces of code are edited one at a time. Both now share the
  protection, so it cannot be fixed in one and forgotten in the other.

### Changed
- The two notification commands now share their common plumbing (argument
  parsing, site address, loading the day's digest, and the rule that a
  notification failure never aborts the nightly run). Their genuinely different
  behaviour is untouched: the private message still sends even when the page
  is not yet confirmed live, and the public post still holds back.

## [0.39.0] - 2026-08-01

### Fixed
- **A digest that failed to publish is no longer deployed in silence.** When the
  nightly push failed, the day's work stayed on the laptop and was correctly not
  announced. The next night's push carried it to the site, but that run only
  knew about its own work, so the earlier day went live without ever being
  announced. Each run now also accounts for anything an earlier run left
  unpushed, and pushes it even on a night that produced nothing new.
- The nightly run no longer announces a day when the commit itself failed. A
  failed commit could leave the day staged but uncommitted while the push still
  reported success, which was enough to send a message about a page that was
  never published.
- Pushes now name the branch explicitly, so the nightly run cannot push
  somewhere other than the branch the site deploys from.

### Notes
- A day that was later withdrawn or reverted before it reached the site is not
  announced: what gets announced is the net effect of the push, not every file
  it touched along the way.
- A multi-day outage still announces only the most recent day or two. Older days
  deploy silently, because telling them apart from a routine rebuild of an old
  day needs a record of what has already been announced. Tracked in TODOS.

## [0.38.0] - 2026-08-01

Compare trials side by side instead of scrolling between them.

### Added
- **Compare selected studies.** Where a page carries two or more trials
  reporting the same kind of endpoint, each offers a `compare` control. Pick
  two or more and they stack on one axis at the bottom of the screen, trial
  name and effect size above each, so the one with the biggest effect is
  obvious at a glance. On the breast page that is four overall-survival hazard
  ratios that were previously scattered down a long page.

### Notes
- Only like can be compared with like. Choosing the first trial locks the set
  to its endpoint and ratio type, and anything that cannot honestly be read on
  the same scale is switched off rather than quietly allowed. A shared axis is
  not enough on its own: survival, recurrence and toxicity hazard ratios can
  all be drawn on the same scale and still are not comparable.
- The tray carries the standing caveat that effect sizes from different trials
  are not freely comparable, since populations, follow-up and comparator arms
  differ.
- Pages where nothing has a comparable partner show no compare control at all.

## [0.37.0] - 2026-07-31

When a trial comes back with a different number, the digest now says so instead of
dropping one of the two cards.

### Added
- **Longitudinal magnitude.** A study whose trial the digest has covered before,
  and which now reports a *different* effect size for the same endpoint, carries
  an `updated from HR 0.92 (95% CI 0.71-1.19) · 2026-05-17` line linking back to
  the earlier card, plus a hollow dot at the old estimate on the same axis. An
  interim result that matures, or a confidence interval that tightens across the
  no-difference line, is now visible instead of lost.
- **The build tells you when a number moved.** The build log and the curator's
  build-done message both name any trial whose magnitude changed since it was
  last covered. Previously the duplicate-detection flow would suggest suppressing
  the second card, and any change in the number went with it.

### Notes
- Nothing in the current archive triggers this: of four trials covered on more
  than one date, only one carries a comparable estimate on both, and that one is
  unchanged. The detection runs on every build, so the first genuine update will
  surface on the day it happens.
- Matching is deliberately strict, because attributing one trial's estimate to
  another would be a clinical error. A disagreement on either the registration
  number or the trial acronym vetoes a match even when the other agrees, and an
  unchanged estimate never produces a note.

## [0.36.0] - 2026-07-31

A shared study link now carries its effect size, not just its name.

### Added
- **The effect-size mark travels with a shared link.** The card that unfurls when
  you send a study into a text thread or a chat now shows the same forest dot the
  site does: the estimate's position against the no-difference line, with the
  confidence interval drawn to scale. Someone who never opens the link still sees
  how big the effect was and how certain it is.
- A clipped interval says so. When the interval runs past the end of the scale,
  the card marks that end as continuing, so a truncated interval is never read as
  a precise one.

### Changed
- The share card and the site now resolve the axis through one shared function,
  so the same study cannot be drawn against two different rulers.
- Paired-value studies (two percentages, two medians) show no mark on the share
  card by design: the headline already carries both numbers verbatim, and at the
  size the card is viewed a small bar is a few pixels.

### Fixed
- One study can no longer take down the whole day. If the mark fails to render
  for any single study, that card falls back to its previous markless form and
  the build carries on, instead of failing the nightly publish for everything.

### Notes
- Telegram channel posts still carry no mark, and can't: they link to a whole
  day, which has no single study to draw.

## [0.35.0] - 2026-07-31

Effect-size marks are now comparable across the whole site, not just within a day.

### Changed
- **One scale per endpoint type, used everywhere.** A study's mark is now drawn
  identically wherever it appears, and two studies measuring the same kind of
  endpoint can be read against each other on any page. Browsing a disease site,
  the trial with the biggest effect is visibly the one reaching furthest from
  the no-difference line.
- The previous per-day scale mostly did nothing: across the archive only three
  days ever carry two comparable marks, while twenty-four carry one, where a
  shared scale is the same as no scale. The comparisons readers would actually
  make sit on the disease-site pages.

### Notes
- **Scales are grouped by endpoint family, not by broad category.** Progression-
  free survival, metastasis-free survival and disease-free survival each get
  their own scale rather than sharing one, because they measure different
  things even though they are reported the same way. Different assessment
  methods for the same endpoint do share a scale.
- A hazard ratio and an odds ratio never share a scale. When two cards are on
  different scales, the tick labels show it.
- Scale bounds snap to round values, so adding a study does not quietly redraw
  every older card, and the labels read cleanly.

## [0.34.0] - 2026-07-31

Effect-size marks now cover studies that report two numbers instead of a ratio.

### Added
- **Paired bars.** A study reporting "28% vs 21%" or "15.8 vs 12.3 months" now
  gets two bars instead of nothing. They start at zero, so bar length is
  proportional to the value, and percentages are drawn against a 100 ceiling so
  two cards can be compared. Arm names are shown when the source states them.
- **Marks now appear on 36 of the 44 studies** that report a headline statistic,
  up from 31.

### Notes
- **Neither bar is marked better.** The endpoint type cannot tell us which
  direction is good: the same category covers "local control 95% vs 88%" (higher
  is better) and "local recurrence 5% vs 12%" (lower is better). The mark shows
  the magnitudes and leaves the meaning to the reader, the same way the ratio
  form carries no "favours" labels.
- **Comparison tables are read only when they can be positively identified as a
  two-arm result.** Of the 75 tables in the archive, exactly one has a column
  called "Arm", while 23 compare something else entirely: different trials,
  disease-stage cohorts, subgroups, anatomic sites. Drawing any of those as the
  two arms of one trial would be wrong, so a table has to prove what it is
  before a single number is read from it. Six qualify today.
- It still abstains rather than guess: three or more arms, "not reached", a
  stated difference rather than two values, or two values in different units all
  produce no mark.

## [0.33.0] - 2026-07-31

Effect sizes you can see. A hazard ratio is precise as text but not comparable
at a glance; now the magnitude has a shape.

### Added
- **Effect-size mark on study cards.** Where a study reports a hazard, odds or
  risk ratio, the card draws it as a dot with its confidence interval on a log
  scale, directly under the number. Position relative to the null line carries
  the direction, and the interval is drawn to scale, so an imprecise result
  looks imprecise rather than merely reading that way.
- **A shared scale per day.** On a date page, every mark of the same endpoint
  type and ratio type shares one ruler, so the biggest result of the day is
  visibly the longest reach from the null instead of each dot sitting on its own
  private scale. Tick labels are always shown, so it is clear when the ruler
  changes between pages.

### Notes
- The mark appears on 31 of the 44 studies that report a headline statistic. It
  abstains whenever there is no clean ratio to draw, which is most often because
  the study reported percentages or median months instead. A card without a mark
  is the normal case, not a defect, so nothing is shown in its place.
- It abstains rather than guess: a confidence interval it cannot confidently
  match to the right estimate is dropped, and an estimate that would fall off
  the scale is not drawn at all.
- Deliberately colorless. The card already uses color for the standard-of-care
  verdict, and a green dot sitting on the harm side of the null would contradict
  it.

## [0.32.1] - 2026-07-31

### Fixed
- **Ingest failure replies now say which source failed.** "Couldn't ingest that
  paper: fetch refused" didn't name the paper, so forwarding a batch produced a
  batch of interchangeable failures. Every failure reply now leads with the link
  (or the PDF's filename) and puts the reason underneath. The
  found-an-accessible-copy reply needed it most: it carries a second link, so
  without naming the first you couldn't tell which was rejected and which to
  forward back.
- **Bot replies no longer generate link previews.** Now that a reply can contain
  the URL that just failed, a preview would make Telegram re-fetch the page that
  refused us and staple a broken card to the message.
- **A PDF whose filename is blank or unprintable** no longer produces a reply
  that names nothing.

## [0.32.0] - 2026-07-31

Your specialty pick now changes what the analysis *says*, not just which cards
stand out. Plus the daily Telegram announcement finally shows the right card.

### Added
- **Per-specialty "why it matters."** Picking a subspecialty now rewrites each
  study's "why it matters" prose to that reader's decision lens — radiation gets
  dose, target and local control; medical gets regimen and biomarker; surgical
  gets resectability and margin. The specialty bar used to only dim off-target
  cards; now it reframes the ones that stay. Studies with nothing
  specialty-specific to add keep their single default read.
- **A build stamp on every date page.** Each digest page now names the build that
  produced it, so you can tell at a glance whether what you're looking at is the
  latest render.

### Changed
- **The specialty filter announces itself.** It shipped as a muted divider that
  read as chrome and nobody noticed it was theirs to use. It's now a labeled
  panel — "Focus on your specialty" — with a one-line explanation.
- **Search moved onto the header's title row**, so the first screenful starts
  with content instead of chrome.
- **The verdict chip sits above the trial name** rather than beside it. A long
  name used to wrap into it.

### Fixed
- **The daily Telegram announcement showed the generic site card instead of the
  day's own.** Notifications were sent the instant the digest was pushed, but the
  site takes about 40 seconds to deploy — so Telegram fetched a page that wasn't
  live yet and cached the wrong preview, permanently, for that link. Compounding
  it: the site returns "200 OK" with the home page for any address that doesn't
  exist yet (including missing images), so nothing looked wrong. Announcements
  now wait until the page, its preview card, and the matching build stamp are all
  genuinely live. If the deploy is slow, the private build notice still arrives
  but without a preview (so it can't poison the link), and the public post is
  held back rather than published with a wrong card.
- **A failed push no longer produces announcements.** If publishing failed, the
  run could still announce dates that never left the laptop, linking pages that
  don't exist.
- **ESTRO meetings are recognized**, along with the "ASTRO 2025" style of
  branding that real abstracts actually use, so those days get their conference
  badge.
- **Disease-site navigation is a grid on phones** instead of a side-scrolling
  strip that hid half the sites.

## [0.31.0] - 2026-07-18

Reader-selectable specialty relevance. A reader can mark which subspecialties
matter to them and have low-relevance studies recede, saved across visits.

### Added
- **`relevant_specialties`** field (radonc / medonc / surgonc), emitted by Phase 2
  from a study's actual clinical implications (not its modality tag), judged
  neutrally across subspecialties. Shape-guarded, alias-tolerant parser; every
  oncology study gets at least one. Optional, so older artifacts render unchanged.
- **"Relevant to my specialty" bar** (SpecialtyBar). Picking one or more
  subspecialties dims studies relevant to none of them (kept in flow, recessed),
  shows an "N relevant" count, and persists the pick to localStorage (auto-applied
  each visit). OR-logic; independent of the tag filter rail (re-applies on its
  changes); self-hides on pages with no tagged studies or fewer than two.

### Notes
- The bar stays invisible until a date carries the field; the corpus gains it as
  the rebuild loop reprocesses dates.

## [0.30.0] - 2026-07-17

The "endpoint-forward card" release: the study card leads with the primary
endpoint TYPE beside the number (whether the benefit is survival, a surrogate, or
local control is as decision-relevant as the effect size), carries a fuller folded
spec sheet, and ships a dark theme.

### Added
- **Endpoint-forward glance.** New `primary_endpoint` field `{name, klass, stat_value, stat_detail}`
  from Phase 2. The card head shows the endpoint name plus a class chip (hard
  survival / surrogate / local control / safety, each a distinct legible fill)
  next to the big headline number, with a muted CI/p sub-line. Falls back to the
  TL;DR hero when a study has no stated primary.
- **Structured fold.** New `analysis_sections` field `[{label, body}]` renders the
  fold as a left-labeled spec sheet (Design, Population, Endpoints, Results, vs
  leading data, Applies to, Limitations) with bold key terms, results tables, and
  ✓/✕ "represents / does not represent" markers. Falls back to the IMRD buckets
  when absent, so old digests render unchanged.
- **Dark theme.** Default dark with a light toggle (persisted, pre-paint, no flash).
- **Resume cache** (`build:day`). Content-addressed, TTL-scoped per-phase cache so
  a session-limited multi-study rebuild finishes across windows. Keyed on inputs,
  model, prompt fingerprint, image URLs, conference stamp, and prior context.
- **Verbose pipeline logging.** Per-phase markers, which study/paper each Phase 2
  agent is on, and every Apple Vision OCR / local Qwen / Opus figure-reconcile call.

### Changed
- The card resting layer leads with endpoint plus verdict; the Monday-clinic block
  moved below the evidence sections.

### Safety
- `validatePrimaryEndpoint` grounds every published endpoint number against source,
  reusing the detail-table gate: token membership plus CI/range adjacency, with the
  whole field withheld to null if any number is unverified. A fabricated effect size
  cannot reach the card head.
- The publish-boundary test now walks the full artifact recursively, so a local-only
  figure/fulltext field can never leak through a newly published field.

## [0.29.0] - 2026-07-14

The "forward loop" release: make each study card carry more of its own provenance
and decision context, and give the human curator a first-class voice on the card.

### Added

- **Figure-sourced citation mark on study bullets.** A bullet whose figure-locked
  number was read from a figure (KM curve, forest plot, image-rendered table)
  rather than the abstract now carries a superscript † ("Read from a figure, not
  the abstract"). Driven by a new `source_tier` field on the detail shape
  (`src/lib/source-tier.ts`); the Phase 2 study agent tags figure-grounded
  bullets. The detail union gains a plain `{ text, source_tier? }` variant.
- **Monday-clinic decision line + text-ready share payload.** Each card gets a
  grounded one-sentence clinic decision line (which patient it moves, which it
  does not), promoted to the resting long-form slot when there is no
  perspective-framed significance. The share button now copies a decision-first
  text payload (name-led headline + verdict + clinic line) instead of a bare
  title + URL.
- **OG figure-sourced trust mark + "do this for your field" footer.** The OG
  share image marks figure-sourced numbers and invites cross-field reuse.
- **Curator's-note callout on study cards.** A study-level curator note — the
  human editor's voice, distinct from the AI analysis and from the per-source
  caption notes. Set durably via the override CLI
  (`npm run override -- --date=<d> --edit=<slug> --curator-note="…"`, empty value
  clears) and rendered as its own warm, italic margin-note callout below the "why
  it matters" block. Not LLM-generated; survives rebuilds via the overrides
  sidecar.

### Fixed

- **Obsidian export no longer crashes on `{ text, source_tier }` bullets.** The
  detail loop assumed every non-string, non-table bullet carried a `subdetails[]`
  array, so a plain source-tier bullet threw `d.subdetails is not iterable` in
  `renderBody` — failing `build:day` and blocking the cron's publish for any day
  with figure-sourced bullets. Guarded with `'subdetails' in d`
  (`src/lib/obsidian-export.ts`), mirroring StudyCard.

## [0.28.0] - 2026-07-11

### Added

- **Cross-day trial history on the study card (visible entity resolution).** Each
  study card now shows a thin "Also covered · Jun 12 · Jul 7" line linking to the
  SAME trial's coverage on other dates, so a reader sees a trial's longitudinal
  thread across the digest. `buildTrialHistory` (`tag-index.ts`) resolves identity
  by shared NCT (authoritative, cross-site) or a discriminating `studyDedupKey`
  gated to the same disease site, with a group-level guard that never links an
  acronym whose group holds ≥2 distinct registered NCTs (mirrors the v0.26
  duplicate detector, so a null-NCT card can't bridge two different trials).
  Cross-DATE only; cached once per build. Rendered as thin wayfinding in the card
  head (identity, distinct from the "Studies like this" similarity footer), with
  year-aware dates (`"Jan 9 '25"` across a year boundary), a same-year-restrained
  cap of 4, and per-link aria-labels. Threaded through all four StudyCard
  surfaces (date / site / tag / standalone study pages).

## [0.27.0] - 2026-07-11

### Added

- **Cross-day entity resolution via curator-declared dossier aliases.** A study's
  per-date slug drifts (`prestige-psma` → `prestige-psma-2` on a same-name
  collision; `PRESTIGE` vs `prestige-psma` across days), so an exact-slug lookup
  silently lost the curator's prior-context dossier (`data/studies/<slug>.md`, read
  at Phase 2). A dossier now opts into the slugs it covers via YAML frontmatter
  (`aliases: [prestige-psma, prestige-psma-2, prestige]`); `loadStudyContext`
  resolves exact slug first, then an alias index. The index is built once per
  build (memoized on the studies-dir signature), never a directory scan per study.
  Returned bodies have their frontmatter stripped so the LLM never sees the
  `aliases:` line. Deliberately NOT auto-stemming a trailing `-\d+` suffix — that
  cross-links distinct trials whose number is identity (`rtog-0539` ↔ `rtog-0848`);
  resolution stays authoritative and curator-owned. `parseDossierAliases` /
  `stripFrontmatter` are pure + tested (flow and block YAML forms, the rtog
  non-collision, traversal-unsafe aliases dropped, back-compat with
  frontmatter-free dossiers).

## [0.26.0] - 2026-07-11

### Added

- **Cross-day duplicate detection (`npm run find:dups`).** The same trial could
  get two study cards on two dates — a conference-tweet preview (no NCT) then a
  full-paper card weeks later — because the NCT-only cross-day nudge couldn't
  link them. `src/lib/study-dedup.ts` derives a discriminating acronym key from a
  curated study name (cooperative-group and society guarded: bare EORTC/NRG/ARS
  yield no key, `EORTC 22922` ≠ `EORTC 22033`, `PEACE-2` ≠ `PEACE-V`) and
  `findCrossDateDuplicates` groups published cards by shared NCT and by key
  across dates. The CLI is read-only: it prints suggested `--suppress` commands
  (`--json` for tooling) and never edits; an OS update or a flagged review is
  legitimate re-coverage, so the curator decides. On the back catalog it surfaced
  RADIOSA / EXTEND / PEACE-2 duplicates (since cleaned) and caught a
  Titlecase-capital-grab bug that had collided two distinct NRG trials.
- **Acronym duplicate nudge + reply-to-drop.** The enrich-time nudge
  (`notifyPriorCoverage`) now also fires on an acronym match
  (`src/lib/acronym-coverage.ts`), so the heads-up lands even when neither the
  tweet preview nor the paper carries an NCT. Both cards publish by default (no
  silent auto-suppress); the DM names the earlier card and the curator can reply
  `drop <date>/<slug>` in Telegram to suppress it — `src/lib/dedup-command.ts`
  writes a durable suppress override and queues a rebuild. The drop takes effect
  on the next rebuild (enrich and build run in the same nightly pass, so a reply
  changes the next build, not the one that sent the nudge).

## [0.25.0] - 2026-07-03

### Added

- **DOI-only papers now reach the PMC open-access figure path.** A DOI-only
  ingest never resolved a PMCID, so the v0.24 OA-figure path never fired for it.
  `resolvePmcIdForDoi` now resolves DOI → PMCID via NCBI's ID converter
  (host-pinned, DOI-verified) in `resolveFromDoi`, so a DOI-only open-access
  paper flows into the figure OCR automatically (and gains a "full text (PMC)"
  link). Best-effort; default on.
- **Opt-in figure OCR for trade-press articles (`HTML_FIGURE_OCR=on`).**
  Conference coverage from UroToday / ASCO Post / OncLive embeds figure/slide
  images. When enabled, `html-figures.ts` extracts figure-candidate images from
  the (already-fetched) article HTML and grounded-OCRs them, so figure-locked
  numbers reach the study agent. **Default OFF** and deliberately narrow because
  the source is copyrighted:
  - **trade-press hosts only** (the curated 2-label allowlist), so the image
    domain-pin can't be defeated by a multi-part public suffix;
  - image fetches are **pinned to the article's own domain** (SSRF-safe, every
    redirect hop re-validated), figure-heuristic filtered, size-bounded;
  - **grounded-only**: emits ONLY the v0.20 grounded, per-panel structured
    extract (numbers verified against the image's own OCR, via the Qwen+Opus
    reconciliation) — never raw OCR, so no copyrighted figure/table prose can be
    paraphrased into the digest. No Qwen stack → no HTML figures, by design.
  - output stays in the local-only `figure_structured_md` field (guarded out of
    the published artifact + JSON API); images never leave the machine.

### Notes

- Both features reviewed (adversarial + codex). The trade-press restriction +
  a multi-part-public-suffix guard in `registrableDomain` close a host-pin bypass
  the last-2-labels heuristic would otherwise have on `.co.uk` / `.com.au` pages;
  the grounded-only design enforces the "numbers only" IP posture that a raw-OCR
  path could not.

## [0.24.0] - 2026-07-03

### Added

- **Figures from PMC open-access articles, no forwarded PDF needed.** Previously,
  figure OCR (the numbers printed *inside* KM curves, forest plots, image-rendered
  tables) ran only on a forwarded PDF, so a paper ingested via a PMID / DOI / PMC
  link got text only. Two tiers now close that gap for PMC papers:
  - **Tier A (figure + table captions).** The PMC full-text nxml we already fetch
    for Methods/Results has `<fig>` / `<table-wrap>` captions that authors often
    load with the numbers we want (KM medians, HRs, n-at-risk). We used to drop
    them; now they're parsed and appended to the study agent's input
    (`extractFigureCaptions`). Text-only, no extra fetch, works for **any** PMC
    full text.
  - **Tier B (figure-image OCR, open-access subset).** For a PMC **open-access**
    article, `pmc-oa.ts` queries the OA service, downloads + unpacks the OA
    package, picks the figure images from the nxml, and runs them through the
    **existing** Vision + grounded-structuring pipeline (`ocrFile` /
    `extractFigure`, same v0.20 grounding gate that withholds any number not in
    the figure's own OCR). Output lands in the local-only `figure_ocr_md` /
    `figure_structured_md` fields. Wired into paper enrichment (best-effort,
    gated on the OA subset + macOS Vision + `PMC_OA_FIGURES`), and backfillable
    with **`npm run backfill:pmc-oa-figures`**.
- Composes with v0.23: a later forwarded PDF still upgrades over PMC-OA figures.

### Notes

- **Coverage is the OA subset only.** JCO / Lancet Onc / NEJM are usually paywalled
  and *not* in the PMC OA subset, so they still need the forwarded PDF (a non-OA
  article is skipped cleanly, verified live against NCBI). This is additive
  coverage, not a general figures-without-PDF path.
- New SSRF-safe **binary** fetch (`ssrfSafeFetchBuffer`) for the OA package
  download (private-IP guard + per-hop revalidation, throws rather than truncating
  a partial tarball); untar via the system `tar` (no npm dep). Local-only figure
  fields stay guarded out of the published artifact + JSON API.

## [0.23.0] - 2026-07-02

### Added

- **Richness-aware collision upgrade: a re-sent full paper now enriches a study
  already on file.** Previously, forwarding the full-text PDF of a study first
  ingested as an abstract (a PMID / DOI) was a silent no-op, so the paper's
  figures (KM curves, cosmesis / toxicity tables) never reached the digest. Now
  a collision on DOI / PMID / content-hash **merges the richer data**: it fills
  missing figures (`figure_ocr_md`, `figure_structured_md`) and abstract, and
  **upgrades** `fulltext_excerpt_md` when a clean text-layer PDF carries a fuller
  body than the stored PMC excerpt. When that upgrade lands on an
  already-published past date, the date is queued for rebuild so the richer input
  reaches the card, and the curator gets a specific reply ("Already on file: X.
  This adds figures and full text · merged, and queued 2026-05-18 for rebuild")
  instead of nothing. Conference slides are additive the same way: a slide for a
  past published date queues that date. `savePaper()` returns
  `{id, created, mergedFields, bookmarkDate}`; new `rebuild_queue` table +
  `npm run rebuild:queued` drains it (wired into the daily cron between the
  today/yesterday build and the Astro build).
- **New command `npm run rebuild:queued`** — rebuilds every date the enrichment
  layer flagged as needing regeneration after a richer re-send, then dequeues.

### Guardrails (from adversarial + codex review)

- The full-text **upgrade never overwrites a clean excerpt with OCR noise**: it
  fires only for a `fetched_via === 'pdf'` (text-layer) source that is >15%
  longer, never for a scanned `pdf_ocr` body or a non-PDF re-fetch.
- Merge + rebuild-enqueue are **one transaction**, so a crash can't persist the
  merge yet lose the rebuild. The rebuild queue is generation-tracked
  (`queued_at`), so a richer re-send that lands mid-drain survives the dequeue;
  a date that can never build is **dead-lettered** after 3 attempts instead of
  burning an LLM build nightly. Fulltext / figure fields stay local-only (never
  published). A rebuilt PAST date is committed + deployed but **not**
  re-announced to the curator or the public channel (only fresh today/yesterday
  digests are).

## [0.22.0] - 2026-06-26

### Added

- **"Why it matters" per-study significance callout, framed by the specialty
  lens.** Each study card now carries one long-form prose surface, an
  always-visible callout under the verdict that answers "why does this matter and
  what do I do with it?" for the reader of the active `DIGEST_PERSPECTIVE` lens
  (radiation oncology by default). Where the bullets are a terse 90-second scan,
  this is 2 to 4 sentences that surface the subtle, additive detail the bullets
  drop, the kind that lives in a table cell, a forest-plot row, a KM subgroup, or
  a figure's small print: a node-positive in-field control benefit under an
  OS-negative headline, the dose/fractionation/target-volume parameter that gates
  whether the result transfers, the local-regional endpoint behind a systemic
  primary, and the single decision the study moves (omit vs add, escalate vs
  de-escalate, cover nodes or not, sequence). The heading carries the lens, e.g.
  **WHY IT MATTERS · RADIATION ONCOLOGY**; swap `DIGEST_PERSPECTIVE` (e.g.
  `medonc`) and the framing and label follow. The Phase 2 study agent generates
  it under the same hard rules as the bullets: every number verbatim from source
  (no-fabrication outranks the lens, a figure-locked magnitude not in the source
  text is flagged missing, never guessed), no em dashes, no banned vocabulary,
  and it **abstains** (renders nothing) when there is no specialty-specific "so
  what" beyond the bullets, so the angle is never forced. New `significance` +
  `significance_perspective` fields on `DigestStudy` (mirrored across
  `llm-pipeline.ts` and `digest-data.ts`); shipped in the artifact JSON, the
  `/api/v1` payloads, and the Obsidian twin (a `> [!info] Why it matters` callout).
  The pre-0.22 corpus has no significance and renders unchanged; rebuild a date to
  populate it.

## [0.21.0] - 2026-06-17

### Added

- **Shareable per-study pages with study-specific link previews.** Every study
  now has its own page at `/study/<date>-<slug>/` and its own social-preview card
  at `/og/study/<date>-<slug>.png`. Share a study from anywhere (a digest day, a
  disease-site page, a tag page, or the home feed) and the link a recipient
  receives now unfurls with the **study's name and headline number** plus a
  study-specific card showing the study's SOC verdict in its color (e.g.
  CONFIRMATORY, PRACTICE-CHANGING; a review carries no verdict, so it shows no
  tag) — not the section header and a generic site card.

### Fixed

- **Shared study links showed the section header, not the study.** The share
  button pointed at the disease-site page with a `#<date>-<slug>` URL fragment.
  Link unfurlers (iMessage, Slack, X, WhatsApp, Discord, LinkedIn) strip URL
  fragments before fetching a page for its preview, so a shared study fell back to
  the disease-site page's Open Graph card (site label + study count). Study share
  links now target a real per-study page that carries the study's own `og:title`
  and `og:image`, so the preview is always the study. In-page jump anchors on the
  date/site/tag pages are unchanged.

### Changed

- The per-study pages (NetworkFirst) and their OG cards (served on demand) are
  both excluded from the PWA precache, the same treatment as the per-date,
  per-site, per-conference, and per-tag archive pages, so the offline footprint
  stays bounded as the corpus grows.

## [0.20.2] - 2026-06-17

### Added

- **Conference backfill CLI.** `npm run backfill:conference`
  (`build/backfill-conference.ts`) re-runs the conference auto-detector
  (`detectAndEnsureConference`) over stored bookmarks / papers / slides whose
  `conference_slug` is NULL and stamps the year-specific meeting slug
  (`asco-2026`, `astro-2025`, …) wherever a real meeting signal exists, so the
  `meeting` tag-filter namespace, `/tags/<meeting>` pages, and per-day conference
  badges light up for content ingested before auto-detect (v0.14.9). Mirrors the
  per-type detection fields used at enrichment (papers: title/journal/source_url/
  note — not the body; slides: note + OCR; tweets: text + url + image OCR).
  Read-only `--dry-run`, plus `--date` / `--force`; idempotent, never throws.
  Journal-only content with no meeting signal stays untagged, by design. (On the
  back catalog this tagged 36 bookmarks across the ASCO 2026 / ESMO 2025 windows;
  surfacing the tags then requires a `build:day` rebuild of the affected dates so
  the digest artifacts carry the conference.)

## [0.20.1] - 2026-06-17

### Added

- **Back-catalog backfill for grounded figure extraction.** `npm run
  backfill:figure-structured` (`build/backfill-figure-structured.ts`) re-runs the
  v0.20 Vision + Qwen → Opus pipeline over every filed PDF whose
  `figure_structured_md` is still NULL, so papers ingested before v0.20 (or before
  a local Ollama was up) get the grounded per-panel extraction. Mirrors
  `backfill-figure-ocr.ts`: gated on `isQwenAvailable()`, best-effort per paper
  (PDF-missing / vector-figure / gate-withheld rows are skipped, not failed),
  idempotent, with `--date` / `--id` / `--force` / `--dry-run`.

## [0.20.0] - 2026-06-17

### Added

- **Grounded figure extraction (Vision + Qwen → Opus).** Reads the numbers printed
  inside trial figures (Kaplan-Meier, cumulative-incidence, forest plots,
  image-rendered tables) into a per-panel structured extraction where **every
  number is grounded against the Apple Vision OCR token stream**. Established by a
  spike comparing Qwen2.5-VL vs the existing Vision OCR on a real KM figure: the
  two are complementary (Vision = high recall, Qwen = clean per-panel structure +
  honest "not legible"), reconciled by Opus.
  - `src/lib/qwen-client.ts`: local Qwen2.5-VL via an Ollama HTTP server (base64
    image, `num_ctx` raised for full-page figures). Guards against placeholder /
    oversized image files; `isQwenAvailable()` probe; `FIGURE_STRUCTURED=off` kill
    switch. Graceful-degrade, never throws.
  - `src/lib/figure-extract.ts`: Vision (recall) + Qwen (structure) → Opus merge,
    with a deterministic **grounding gate**. The gate audits the WHOLE merged
    output (no spoofable heading boundary) and, if any number is absent from the
    OCR, **withholds the entire merge and falls back to raw OCR** so a fabricated
    magnitude can never reach the digest. Grounding is **role-aware** for
    percentage/CI labels (a "95% CI" claim must match a printed "95%", so a "95"
    that exists only as a number-at-risk count can't ground a fabricated CI), with
    a magnitude fallback when the OCR captured no percent tokens.
  - `prompts/figure-reconcile-v1.txt`: Opus merge prompt (treat-input-as-data +
    the grounding rule; omit any number not in the OCR).
  - New local-only `papers.figure_structured_md` column (idempotent migration,
    carried forward through both table rebuilds). Fed to the Phase 2 study agent
    as the **preferred** figure-number source; guarded out of the published
    artifact + JSON API (`test/publish-boundary.test.ts`), same IP boundary as
    `figure_ocr_md`.
  - Wired into PDF enrichment: computed when a paper has figure pages **and** a
    local Qwen/Ollama is reachable (otherwise the existing `figure_ocr_md` is
    unaffected — a machine without Ollama loses nothing).
  - `npm run figure-extract` CLI (image or PDF+page) for manual runs / spikes.
  - Verified end-to-end on a real Lancet Oncology KM figure: the gate passes
    correct Opus output (grounds the genuine 80% CI) and catches a live Opus
    hallucination (a fabricated "95% CI" → withheld to raw OCR). 34 new tests
    across `test/figure-extract.test.ts` + `test/qwen-client.test.ts`; all 1485
    tests pass.
  - Shipped after a full `/ship` review: pre-landing specialists + cross-model
    adversarial review (Claude + Codex) caught a gate-bypass (heading-spoofable
    audit boundary), a flags-but-doesn't-block leak, context-free percent
    grounding, a `String.replace` `$`-pattern corruption, and a temp-dir leak —
    all fixed with regression tests before merge.

## [0.19.7] - 2026-06-16

### Added

- **Accessible-source suggester for papers that can't be ingested.** When a paper
  URL fails permanently (a publisher page that 403s, e.g. ScienceDirect / Elsevier
  journals like the Red Journal, or a fetched page that has a title but no DOI /
  PMID to key on), the bot now tries to find an accessible copy of the SAME paper
  and replies with a clean re-ingest link instead of only telling the curator to
  go find a DOI themselves. The curator confirms by forwarding that link back,
  which re-runs ingestion through the reliable id path (PubMed efetch / Crossref
  by DOI, never a second publisher fetch). No new reply-tracking state: the
  suggestion IS a `pubmed.ncbi.nlm.nih.gov/<pmid>` or `doi.org/<doi>` link the
  existing pipeline already handles on forward-back.
  - Title recovery: from the page itself when it parsed but lacked an id
    (`MetaNotFoundError` now carries `pageTitle`), or from the curator's message
    text on a hard 403 (mobile shares commonly prepend "Title - Publisher").
  - Two sources, in order: PubMed (`searchPubMed` + `summarizePmids`, covers the
    MEDLINE-indexed journals that are nearly every blocked-publisher case) then a
    new Crossref bibliographic search (`searchCrossrefByTitle`, catches preprints
    / non-MEDLINE journals PubMed lacks).
  - Safety: never auto-ingests a fuzzy match. A candidate is suggested only when
    its title clears an overlap-coefficient gate (>= 0.6) AND shares >= 3
    significant tokens with the recovered query; the reply is framed "likely the
    same paper, forward to confirm" so a near-miss is caught by the curator's eye.
    Entirely best-effort: any lookup failure degrades to the prior canned reply,
    and it never blocks or fails enrichment.
  - New `src/lib/paper-suggest.ts`; `test/paper-suggest.test.ts` (11 tests) plus
    Crossref search tests. All 1442 tests pass.

## [0.19.6] - 2026-06-16

### Changed

- **PWA update prompt promoted to a top banner.** The "New version available"
  service-worker update notice was a small dismissible toast pinned bottom-center;
  it now renders as a prominent full-width accent banner pinned across the top of
  the screen (slide-down entrance, notch-safe, white Refresh button). Trigger
  logic is unchanged — it still appears only on an actual SW update and nothing
  reloads until the reader taps Refresh.

## [0.19.5] - 2026-06-15

Deferred Low-severity items from the v0.19.4 audit (the bounded ones; the
DNS-rebinding TOCTOU stays a documented residual — its fix risks TLS breakage on
the live fetch path and is out of the single-curator threat model).

### Fixed

- **Trials-to-watch rerank honors the configured model.** The rerank LLM call ran
  on the client default regardless of `DIGEST_MODEL` / `DIGEST_STUDY_MODEL` (a
  once-per-eligible-study cost/quality drift). It now uses the Phase 2 model at
  `temperature=0`.
- **Cluster-collision detection catches spaced/lowercase NCTs.** `NCT 04855643`
  and `nct04855643` are normalized before keying, so the split/over-cluster
  warning net no longer misses them (a bare 8-digit id stays excluded — too
  false-positive-prone in free tweet text).
- **Synthetic-id namespace invariant enforced.** A paper/slide rowid at or past
  the 1e9 offset now throws instead of silently reverse-mapping to the wrong
  source (a mis-attributed clinical citation).
- **Source-association ignores staging/grade shorthand.** `FIGO3` / `PHASE3` /
  `GRADE3` / `WHO2` / `ECOG1` / `COVID19` are pattern-blacklisted so two
  unrelated items sharing one don't seed a spurious merge hint.
- **Rerank-prompt dedup.** Candidates concatenated under the same open question
  are deduped by NCT (no double-serialization).
- **Extended-thinking determinism warning.** `DIGEST_THINKING` logs a one-line
  notice that Phase 2 runs at `temperature=1` (non-deterministic) instead of
  silently breaking build reproducibility.

## [0.19.4] - 2026-06-15

Full-codebase security + correctness audit (6 parallel subsystem reviewers plus
two independent Codex adversarial passes). No new features; hardening, bug fixes,
and ~80 new regression tests. The Codex pre-landing review caught five regressions
in the fixes themselves; all are resolved and tested.

### Security

- **Telegram ingestion can be locked to the curator.** `pull:telegram` had no
  sender check, so anyone who found the bot could submit content the 6am cron
  then enriched and auto-published. New `TELEGRAM_ALLOWED_CHAT_IDS` (comma-
  separated chat ids) restricts ingestion; a non-matching update is skipped and
  the offset still advances past it. Unset keeps prior behavior but logs a
  warning plus the chat ids seen, so locking down is one copy-paste. A
  configured-but-invalid value fails closed (deny-all), never open.
- **Admin server binds loopback.** `@hono/node-server` defaults to `0.0.0.0`, so
  the unauthenticated bookmark/conference mutation endpoints were reachable from
  the LAN despite the "localhost only" intent. It now binds `127.0.0.1`.
- **SSRF guard hardened.** IPv6 link-local detection now covers the full
  `fe80::/10` range (was only `fe80`, missing `fe90..febf`) and decodes hex-form
  IPv4-mapped addresses (`::ffff:a9fe:a9fe` = the `169.254.169.254` metadata IP).
  The response body is read incrementally and capped instead of buffered whole
  via `res.text()`, so a chunked / no-Content-Length response can't exhaust
  memory; the timeout now also spans the body read.
- **Poppler shell-outs bounded.** `pdftotext`/`pdftoppm` output is capped (64MB)
  and termination escalates SIGTERM to SIGKILL, so a malicious PDF that floods
  stdout or ignores SIGTERM can't exhaust memory or keep running.

### Fixed

- **IP boundary: PDF full text can no longer leak via the abstract.** A PDF's
  abstract is LLM-extracted from the copyrighted full text and was published to
  the site + JSON API. The LLM-from-PDF abstract is now dropped at ingestion, so
  `papers.abstract` only ever holds an authoritative provider abstract
  (Crossref/PubMed/page meta) or null; a PDF-with-DOI keeps its publishable
  Crossref abstract. A one-time backfill (`build/backfill-pdf-abstracts.ts`)
  scrubbed the back catalog: 10 already-ingested PDF papers were re-derived from
  Crossref, removing 7 published LLM-from-PDF abstracts (no Crossref equivalent
  exists for those publishers) and keeping the 3 that were genuinely Crossref-
  sourced.
- **`build:day --dry-run` no longer clobbers the committed digest.** Dry-run
  fabricated a placeholder and fell through to the same write, overwriting the
  real `data/digests/<date>.json` and Obsidian note. It now logs what it would
  do and returns before any write.
- **6am cron is safer.** The auto-commit is scoped to `data/` (a stray staged
  source file could otherwise ride to production), and commit/push is skipped
  when a `build:day` stage failed (no auto-publish of a partial/stale day).
- **Reviews never render an inferred trial link.** A `content_type: review` study
  could carry an `nct` that the shared card head rendered as a ClinicalTrials.gov
  link; `nct` is now forced null for reviews at parse.
- **Telegram messages aren't lost on a transient write failure.** The poll offset
  is held at the first failed inbox write so the message re-fetches next run
  (idempotent via the unique index) instead of being skipped.
- **Robustness + correctness:** `getFile` now has a timeout spanning its body
  read; slug disambiguation no longer emits a duplicate id when an explicit
  `-N` slug precedes a colliding base; `/sites/<site>` anchors and curator
  override matching use the collision-resolved slug; the per-study verdict
  normalizes its value and drops (rather than mislabels as "unclear") an
  off-taxonomy one; malformed/prose-wrapped LLM JSON is recovered via a
  balanced-span fallback before a study is dropped; CT.gov ids are validated
  (`NCT\d{8}`, non-negative enrollment, month 01-12); the review-to-trial
  resolver quotes the verbatim acronym in its PubMed query; the papers-table
  migrations carry `figure_ocr_md` forward.

### Performance

- **Digest-corpus loaders are memoized.** `listDigests`/`listDigestsStrict`
  re-read and re-parsed every artifact on every per-page render (an
  O(pages x files) build cliff); they now cache by a cheap directory
  (name, mtime, size) signature that auto-invalidates when a file changes. The
  LLM schema-repair retry also no longer re-sends (re-bills) image blocks.

## [0.19.3] - 2026-06-15

### Removed

- **Dropped the orphaned per-study share image.** The v0.19.1 switch to URL-first
  sharing stopped reading `data-share-image`, which left the whole per-study OG
  path dead: the `/og/study/<date>/<slug>.png` endpoint (74 unused PNGs rendered
  on every build), the `studyShareCard` builder that fed it, and the
  `data-share-image` attribute emitted by StudyCard + the recent feed (plus the
  `shareImageUrl` prop threaded through the date and site pages). Removed all of
  it. The page-level OG cards (`/og/<date>.png`, `/og/sites/<site>.png`) are
  unchanged and still drive the link-unfurl previews, so there is no behavior
  change — just a smaller, faster build.

## [0.19.2] - 2026-06-15

### Fixed

- **The installed PWA now picks up new deploys on its own.** A home-screen PWA is
  resumed, not reloaded, so the service-worker registration's one-shot update
  check (wired to the `load` event) never re-fired. The old worker kept serving
  its frozen cache, so a new deploy stayed invisible until a rare full reload or
  the browser's infrequent ~24h background check — the root cause behind several
  "I shipped it but don't see it in the app" reports. The registration now
  re-checks for a new worker on every foreground (`visibilitychange`) and hourly
  while open, and registers with `updateViaCache: 'none'` so the worker script
  bypasses the HTTP/CDN cache (it ships with `s-maxage=86400` at the edge). Both
  feed the existing "New version · Refresh" toast; nothing reloads mid-scroll
  until the reader taps. (One manual hard-refresh is still needed for an existing
  install to load this registration change the first time.)

## [0.19.1] - 2026-06-15

### Fixed

- **Share copies the link, not a linkless image.** The share button attached the
  per-study card PNG via `navigator.share({files})`, and many share targets keep
  the image and drop the URL, so a pasted "copied link" was an image with no link
  back to the digest. Sharing is URL-first now: the link always travels, and
  link-unfurling apps (iMessage, Slack, X) render the page's OG card as the rich
  preview, so you still get a visual plus a working link. (Found by /qa.)
- **Share card keeps the date and reads top-down.** The card eyebrow led with the
  trial name, so a long name chopped the date to `20…` under the 72-char limit;
  it now leads with `site · date` (which always survive) and the name truncates
  instead. The headline was vertically centered, leaving dead space above and
  below; it is top-aligned now so the card fills from the eyebrow down.

## [0.19.0] - 2026-06-14

### Added

- **Studio: "Build + publish a day".** A new menu option that builds a date
  (build:day + astro) and then commits + pushes just that date's artifacts to
  main, so DigitalOcean redeploys it. Closes the gap where studio's plain "Build
  a day" left the digest sitting locally, unpublished, until the 6am cron (which
  only rebuilds yesterday + today). That was the failure mode where a same-day
  source silently never reached the live site. Guards make the publish safe: it refuses
  to publish a 0-study (hollow/interrupted) digest, refuses unless on main (the
  only branch DO deploys), stages explicit per-date paths and commits only those
  (`git commit -- <paths>`, never `git add -A`, so an unrelated staged file can't
  ride along), aborts on a git error instead of committing blind, and on a
  rejected push tells the curator how to recover. Confirms before pushing, since
  it goes public.

## [0.18.0] - 2026-06-14

### Added

- **Studio shows what it's doing under the hood.** The TUI ran builds and ingests
  by shelling out silently, so a long `build:day` (the 2-5 min 3-phase LLM step)
  or a hollow/interrupted build looked like a hang with no indication of which
  phase was running. Each shelled step now prints a labeled header before its
  output streams (`pull:telegram (drain bot DMs into the inbox)`,
  `build:day 2026-06-03 (3-phase LLM digest)`, `astro build (static site)`), and
  the daily-build date loop is numbered `[i/N]` so a multi-date run is legible.
  A new `runStep()` wrapper keeps `stdio: 'inherit'`, so the child's own output
  still streams right below the header. Studio-only (local dev tool).

### Fixed

- **Studio's "Daily build" no longer flags every date as stale.** The staleness
  detector multiplied each date's newest source `created_at` by 1000, treating
  it as Unix seconds. But `created_at` is written as `Date.now()` (milliseconds),
  so every date with sources came out ~1000x newer than its digest's
  `generated_at` and was rebuilt on every run, needlessly re-analyzing the whole
  back catalog. The fix drops the rescale (both sides are already milliseconds),
  so a date is only rebuilt when a source genuinely arrived after the digest was
  last generated, plus the always-rebuilt yesterday + today. The decision logic
  is extracted into a pure, exported `classifyBuildDates()` with a regression
  test pinning the milliseconds-on-both-sides semantics, and the TUI entrypoint
  is guarded so importing the module for the test does not launch the prompt.
  Studio-only (the 6am cron already rebuilds just yesterday + today).

## [0.17.5] - 2026-06-14

### Changed

- **The "Got it" ingest reply now says how much text was captured.** A
  successfully-ingested paper reply reports `full text available` (a PMC /
  open-access / PDF excerpt was captured, so the study agent can ground
  specifics), `abstract only` (Crossref/PubMed gave an abstract but no full
  text), or `no abstract or full text` (title + metadata only). Replaces the
  bare `(no abstract available)` suffix. Lets the curator see up front how deep
  the digest analysis can go. Local-only (the enrichment bot runs locally).

## [0.17.4] - 2026-06-14

### Changed

- **A rejected journal-URL ingest now tells the curator how to integrate it.**
  When a publisher/journal URL fails permanently (ScienceDirect / Elsevier
  journals like the Red Journal block automated fetching and return a 403 with
  no DOI in the page), the Telegram reply now says to send the DOI or the PubMed
  link / PMID instead, which resolve via the Crossref / PubMed APIs without
  fetching the publisher page. The hint only fires for journal-URL targets; a
  DOI or PMID that itself failed keeps the plain message. Local-only (the
  enrichment bot runs locally).

## [0.17.3] - 2026-06-14

### Added

- **Double-click launchers for the studio TUI.** `studio.command` (opens the
  full studio TUI) and `review.command` (jumps straight into the curator
  review/approval queue for review-discussed trials) at the repo root — runnable
  from Finder, no terminal needed. Both local-only dev tooling.
- **Dedicated "Review resolved trials" option in the studio TUI.** The curator
  approve/reject step is now its own top-level menu entry (the recurring
  action), separate from "Resolve review trials" (the PubMed search step). The
  approve sub-option was removed from the resolve submenu to avoid two paths to
  the same action.

## [0.17.2] - 2026-06-14

### Fixed

- **`resolve:review-trials` CLI loads `.env`.** The standalone resolver CLI was
  the only LLM/NCBI build script missing `import 'dotenv/config'`, so run on its
  own (or via the new studio menu) it never loaded `LLM_BACKEND` /
  `ANTHROPIC_API_KEY` / `NCBI_API_KEY` — every rerank failed auth ("Could not
  resolve authentication method") and the run produced only transient errors.
  The v0.17 transient-freeze handling did the right thing (wrote nothing rather
  than poisoning the manifest), so no bad data resulted; the CLI just couldn't
  do useful work. Adding the import (matching every sibling script) fixes it.
  Local-only: the resolve CLI is never part of the deployed static build.

## [0.17.1] - 2026-06-14

Completes the two v0.17 deferred-scope (P3) follow-ups.

### Added

- **Cross-date review-trial surfacing.** A review can now surface a discussed
  trial as a card on its OWN date even when that trial's primary paper is already
  a source on an earlier date. `papers.pmid` is UNIQUE (one row = one date), so
  the row can't be duplicated; instead the manifest is the many-to-many
  review-date↔paper link, and the builder injects a date's approved-resolution
  papers into that date's build inputs (`crossDateResolvedPapers`), de-duped
  against the date's own sources. Such a card carries the "Surfaced from a
  review's discussed trials" provenance pill even though the underlying paper's
  stored `fetched_via` reflects its original date. Replaces the prior
  loud-skip-with-no-card behavior; nothing changes for existing dates (the
  injection only fires for curator-approved cross-date resolutions).
- **Studio entry for review-trial resolution.** `npm run studio` gains a
  "Resolve review trials" menu (resolve a date / review + approve the queue /
  list the manifest), calling the `resolve:review-trials` CLI's run-functions
  directly. The CLI's `main()` is now script-guarded so it can be imported
  without executing.

## [0.17.0] - 2026-06-14

### Added

- **Trials a review names can now be surfaced as their own study cards, curator-gated.**
  When a trade-press review names trials it doesn't carry as primary sources
  (the v0.16 "Trials discussed" list: STOMP, ORIOLE, RADIOSA, ARTO, ...), a new
  resolver searches PubMed for each acronym (esearch/esummary, then an
  advisory rerank-LLM that must pick a candidate from the returned set or NONE),
  and records its pick to a `review_trial_resolutions` manifest as `pending`.
  Nothing publishes automatically: the curator reviews the queue
  (`npm run resolve:review-trials -- --review`), and only `approved` PMIDs are
  ingested into the next build as ordinary same-date paper sources, so the
  existing 3-phase pipeline clusters them into normal study cards. A resolved
  card shows a "Surfaced from a review's discussed trials" provenance pill, and
  the review's discussed-trial acronyms link to the resolved card by PMID join.
  Many trials (ARTO, RADIOSA, ...) are not on ClinicalTrials.gov, so resolution
  is by literature search, not NCT lookup. The manifest freezes each
  `(review, acronym)` resolution (UNIQUE), preserves curator decisions across
  rebuilds, and re-opens only un-decided rows on a resolver-version bump (scoped
  to the date being resolved). PubMed calls share an rps throttle. A
  precision-first eval (`npm run eval:resolver`) gates the rerank: zero
  collision false-positives required, recall above threshold. The curator gate
  means an unapproved or wrongly-matched trial never reaches the published site.

## [0.16.0] - 2026-06-13

### Added

- **Trade-press topic reviews now render as reviews, not bogus single-study cards.**
  A trade-press round-up that surveys multiple trials (e.g. a UroToday
  conference-highlights piece on the oligometastatic-prostate SBRT landscape) is
  classified `content_type: review` at the grouping phase and rendered as a press
  round-up: a "🗞️ Reported via {outlet}" provenance line, a plain-text "Trials
  discussed" list of the acronyms it names (STOMP, ORIOLE, RADIOSA, ARTO,
  WOLVERINE, ...), and NO standard-of-care verdict, because a multi-trial review
  has no single SOC implication to triage. Reviews carry a 🗞️ marker in the
  desktop triage rail in place of a verdict emoji. Single-study trade-press
  write-ups stay study reports and keep their verdict, and also gain the
  provenance line (shown only when the sources are trade-press-only, so a mixed
  cluster is not misattributed). Trade-press trial names are lifted verbatim and
  rendered as plain text, never linked (no NCT is inferred for a bare acronym).
  Classification is conservative: an unrecognized type stays a study report, so
  the existing committed digest corpus is byte-unchanged, and the verdict is
  stripped after curator overrides so a review can never ship one.

## [0.15.3] - 2026-06-13

### Fixed

- **Trade-press papers link to the article, not a broken PMID.** Trade-press papers
  (UroToday, ASCO Post, OncLive) have no PMID/DOI/PMC, yet StudyCard rendered an
  unconditional `PMID null →` link (pointing at `pubmed.ncbi.nlm.nih.gov/null/`) and
  offered no path to the actual article. The PMID link is now conditional, and the
  card/Obsidian export/JSON API surface the article via `source_url`. `source_url`
  is threaded through the published artifact + API, sanitized by `toPublicArticleUrl`
  (http(s)-only, query+fragment dropped) so no tracking tags / session tokens leak
  (codex P1) and no `javascript:` scheme reaches a rendered href (adversarial F1).
  The doi.org dedup regex is anchored and handles `dx.doi.org` (adversarial F2 /
  codex P3); Obsidian percent-encodes `)` in link targets (adversarial F3). Affected
  all 15 papers without a PMID, not just trade press. Existing committed digests are
  backfilled with `source_url` via `build/backfill-source-url.ts` (no LLM rebuild).

## [0.15.2] - 2026-06-13

### Changed

- **PWA now prompts to update instead of silently auto-reloading.** The service
  worker previously called `skipWaiting()` on install, so a new deploy took over
  on the next navigation but open clients never refreshed (no `controllerchange`
  handler) — a reader could sit on a stale version indefinitely. The SW now WAITS;
  when a new version is ready the page shows a non-blocking "New version /
  Refresh" toast (bottom-center, dismissible, safe-area-aware for iOS standalone),
  and only posts `SKIP_WAITING` + reloads when the reader taps. No more
  mid-scroll interruption, and the update is never silently missed.
  (`src/pwa-sw.ts`, `src/layouts/Base.astro`, `astro.config.ts` registerType
  `autoUpdate` → `prompt`.) To force an update before this ships: on iOS fully
  close + reopen the home-screen app (or remove + re-add); on desktop use
  DevTools → Application → Service Workers → Unregister, then reload.

## [0.15.1] - 2026-06-12

### Fixed

- **Related-trials retrieval conflated sibling `-deruxtecan` ADCs.** For an open
  question like "sequencing vs dato-DXd", the Phase 2 query generator searched the
  study's OWN drug (sacituzumab govitecan) instead of the named comparator, and
  the rerank then accepted trastuzumab deruxtecan (T-DXd) / SG trials as answers
  to a datopotamab deruxtecan (dato-DXd) question. Two prompt-precision fixes: the
  query generator now targets the question's named drug by its distinguishing name
  (`datopotamab`, never the shared `deruxtecan` / `DXd` / `ADC` stem that matches a
  different molecule), and the rerank now requires drug IDENTITY (not class),
  abstaining rather than pairing a sibling. Surfaced by the v0.15 quality eval;
  verified by rebuild (the dato-DXd query now retrieves a real Dato-DXd phase 3
  trial; mean eval 8.0 → 8.5, factual accuracy 8.0 → 9.0).

## [0.15.0] - 2026-06-12

### Added

- **Configurable specialty perspective (Phase 2 + Phase 3 lens).** A new
  `DIGEST_PERSPECTIVE` env var selects a subspecialty lens that biases the
  per-study analysis (and the cross-site synthesis) toward one reader's decision
  needs, without changing the output schema. The value names a profile resolved
  to `prompts/perspectives/<name>.md` and injected into the study-agent and
  synthesis prompts' new `{{PERSPECTIVE}}` slot. Shipped profiles: `radonc`
  (foregrounds the role and magnitude of radiotherapy, isolates RT's contribution
  from a systemic backbone, surfaces dose/fractionation/target volume and
  local-regional endpoints) and `medonc` (regimen, biomarker gating, sequencing).
  Unset / blank / unknown name = no bias, byte-identical to the prior
  one-size-fits-all default; the name is sanitized to a single safe path segment.
  The lens never licenses invented numbers — the VOICE no-fabrication rule
  outranks it, and a magnitude the lens wants but the source lacks is flagged as
  missing, not guessed. Add a lens by dropping a file in `prompts/perspectives/`
  (see that dir's README). Wired through `BuildOptions.perspectiveName`.
- **Figure OCR (Path A).** Numbers printed *inside* figures (KM-curve medians,
  forest-plot estimates, n-at-risk, image-rendered tables) are invisible to
  `pdftotext` and often sit on the last pages of an accepted manuscript, past the
  scanned-PDF OCR cap. For a text-layer PDF, enrichment now uses `pdfimages -list`
  to find the pages carrying a real figure (a large raster image) and OCRs just
  those with Apple Vision (`extractPdfFigureOcr` in `pdf-text.ts`). The result is
  stored in a new `papers.figure_ocr_md` column and fed to the Phase 2 study agent
  as labeled, lower-confidence source context, so it can *ground* a figure-locked
  magnitude instead of flagging it missing. Local-only and excluded from the
  published artifact, same IP boundary as `fulltext_excerpt_md`. Backfill the
  existing corpus with `npx tsx build/backfill-figure-ocr.ts`. Together with the
  radonc lens, this lets a day like RTOG-0848 surface the node-negative survival
  benefit (5-yr OS 28.6% → 48.1% with chemoRT) that the text-only pipeline could
  not report.

### Changed

- **Numeric validators now verify multi-token cell values, not just loose
  tokens.** The table (`validateStudyTables`) and figure-caption
  (`validateKeyFigure`) validators previously checked each number in a cell
  independently, so a fabricated confidence interval or range whose two bounds
  each happened to appear *somewhere* in source would pass. They now also verify
  CI/range groups (`0.48-0.79`, `(2.2, 4.0)`, `2 to 5`) as units: the two bounds
  must sit *adjacent* in the source's numeric-token stream. Adjacency (not the
  literal delimiter) is the signal, so a real interval the model rewrites with a
  dash where source spaced or comma-separated the bounds still verifies, while an
  interval glued from two unrelated source numbers is redacted. Cross-arm
  juxtaposition (`28.6 vs 48.1`) stays token-only — pairing two separately-sourced
  values is the table's job. Matters more now that figure OCR feeds number-dense
  forest-plot / KM data into tables.

## [0.14.10] - 2026-06-11

### Changed

- **Conference badge now covers paper/slide-only days.** `dominantConferenceForDate`
  previously keyed off tweet bookmarks only, so a conference day made entirely of
  papers/PDFs/slides got tagged rows (from v0.14.9 auto-detect) but no badge and
  no `/conferences/<slug>` page. It now unions bookmarks + papers + slides,
  keeping the unanimous-single-slug semantics (returns null when the day's tagged
  sources disagree; untagged sources are still ignored). Completes the v0.14.9
  conference auto-detect feature for non-tweet sources.

## [0.14.9] - 2026-06-11

### Added

- **Conference auto-detect on ingest.** Until now the bot ingest path
  (`pull:telegram → enrich:inbox`) never set a `conference_slug` — only the admin
  form did — so the conference badge (`dominantConferenceForDate`) and the
  `/conferences/<slug>` pages were dead for anything DM'd to the bot. A new
  `src/lib/conference-detect.ts` recognizes a major oncology meeting from a
  source's text/URLs across three precision tiers: a year-bearing meeting hashtag
  (`#ASCO26`, `#ESMO2025`, `#GU26`), a meeting-specific URL host (matched on the
  parsed hostname, spoof-proof like the trade-press allowlist), and meeting prose
  with a nearby year ("2026 ASCO Annual Meeting"). It covers ASCO, ESMO, ASTRO,
  AACR, ASH, SABCS, and the ASCO GU/GI symposia. All four enrichment paths
  (tweet, paper, PDF, slide) now stamp the detected slug and insert the
  conference row if absent — never overwriting a row the curator created with real
  dates. Tagging is best-effort and never fails enrichment. Years are taken
  verbatim (no identity-stripping), so distinct years stay distinct conferences.
  The day's conference badge (`dominantConferenceForDate`) keys off tweet
  bookmarks, so tagged tweets light it up immediately; paper/PDF/slide tags are
  stored for cross-source clustering and the conference filter (extending the
  badge query to those source types is a tracked follow-up in TODOS.md).

### Hardened

- **Linear URL-token trimming on ingest.** Capped the matched-URL length before
  the trailing-punctuation trim in both `conference-detect.ts` and
  `paper-url.ts` (`extractPaperUrls`). An unbounded run of trim characters mid
  token could otherwise make the `…+$` trim backtrack quadratically (a latent
  ReDoS). Bounded in practice by Telegram's 4096-char message cap; hardened so it
  stays linear regardless of input source (e.g. unbounded OCR/PDF text).

## [0.14.8] - 2026-06-11

### Added

- **iOS "Add to Home Screen" hint.** The PWA (manifest + offline precache) has
  shipped since v0.6, but iOS Safari has no `beforeinstallprompt`, so the
  iPhone-heavy audience had no way to discover they could install it. A small,
  dismissible, iOS-Safari-only banner now nudges "tap Share → Add to Home
  Screen" (hidden on every other platform, when already installed, and once
  dismissed).

## [0.14.7] - 2026-06-11

### Fixed

- **HEIC / image-as-document slides no longer fall through.** iOS Photos
  sometimes sends a slide photo as a HEIC document attachment rather than a
  compressed photo; the ingestion only recognized `photo[]` (slides) and PDFs
  (papers), so the image was silently dropped. A new `extractImageDocument`
  detects an image sent as a document (by MIME or extension: heic/heif/jpg/png/
  webp/gif/tiff/bmp) and routes it to the slide path. A document carries no
  dimensions, so width/height store null (the slide path already tolerates it).

## [0.14.6] - 2026-06-10

Bundles three independent improvements merged together (#39, #40, #41).

### Added

- **Independently selectable model per pipeline phase.** Each of the three build
  phases can now run a different model: `DIGEST_GROUPING_MODEL` (Phase 1),
  `DIGEST_STUDY_MODEL` (Phase 2, the deep per-study analysis), and
  `DIGEST_SYNTHESIS_MODEL` (Phase 3), each falling back to `DIGEST_MODEL` then the
  client default. The daily cron now runs Phase 2 on Opus.
- **Push distribution to a Telegram channel (T5).** After the daily build, a
  reader-facing announcement of each digest (top-line + verdict-emoji study list
  + a deep link that previews the OG card) is posted to a public Telegram channel
  via `notify:channel`. Dormant until `TELEGRAM_CHANNEL_ID` is set; email
  subscribe remains a later follow-on.

### Changed

- **Desktop two-column home.** The home was one narrow column stranded in empty
  side margin on wide screens; it now reads as a two-column editorial layout
  (hero + studies feed in a wide main column, conferences + tag activity + tag
  chips in a sticky right sidebar). Mobile stays a single stacked column.

## [0.14.5] - 2026-06-10

### Added

- **Preprint detection + "not peer-reviewed" badge + verdict cap (E5).** A study
  sourced from a preprint server (medRxiv, bioRxiv, Research Square — by DOI
  registrant prefix `10.1101`/`10.21203`, host, or source name) now carries a
  "PREPRINT · not peer-reviewed" badge, and its standard-of-care verdict is capped
  at `early-signal` (practice-changing / challenges-soc / confirmatory all
  downgrade), with the rationale rewritten so it can't argue past the cap. The cap
  is **deterministic at build** (not prompt-dependent) and re-asserts after curator
  overrides, so a not-yet-peer-reviewed result can never present as confident
  standard-of-care. The caveat also rides along in the RSS feed. Closes a
  clinical-safety gap opened when v0.8 made preprint ingestion first-class.

## [0.14.4] - 2026-06-10

### Changed

- **`/studies` filters in place.** The full study index no longer auto-redirects
  to the `/tags/<slug>/` landing when you pick a single filter — it narrows the
  feed in place and reflects the selection in the URL (`/studies/?tag=…`,
  shareable + restored on reload). The `/tags/` landing pages still exist as
  direct/RSS destinations (linked from each study's tag chips).
- **Verdict filter ordered by clinical importance** (practice-changing → … →
  unclear) instead of by study count, so the highest-signal verdicts read first.

### Added

- **Brighter filter feedback.** The selected filter option is now clearly
  highlighted (accent label + a left accent bar), and the matched (still-visible)
  study cards get a brighter accent edge while a filter is active.
- **Filter-aware "new" count.** The "N new overall" badge on the feed flips to
  "N new shown" as the filter narrows the list, and reverts when cleared.
- **Per-disease-site new counts.** Each disease-site nav chip shows a "·N" badge
  of how many of its studies are new since your last visit.

## [0.14.3] - 2026-06-10

### Added

- **Disease-site nav on `/studies`.** The disease-site chip row was extracted
  into a shared `SiteNav` component and added to the full study index, which the
  T3 home/browse split had left without that cross-corpus wayfinding axis. Home
  and `/studies` now render the same nav from one source.
- **In-app "Share image" button (T4 Option B).** The per-study share button now
  posts the study's card *as an image* where the platform supports it: a tap
  fetches a build-time 1200×630 PNG (trial name · site · date, the headline
  number, the colored verdict label) and shares `{files, title, url}` via the
  Web Share API (iOS-strong); anywhere that can't share files, it falls back to
  the existing link share. One card per study at `/og/study/<date>/<slug>.png`,
  synthesized text only (stays inside the publish boundary).
- **Google Analytics.** Added the gtag.js tag (property `G-PP2FRCMYS1`, shared
  with the related site oncologytoolkit.com), production-gated alongside the
  existing Cloudflare Web Analytics beacon.

## [0.14.2] - 2026-06-10

### Added

- **Social-preview cards (Open Graph / Twitter).** Every page now carries an
  `og:image` + `twitter:card` so a shared link renders a branded 1200×630
  preview instead of a bare URL (previously there were no preview tags at all).
  The cards are generated at build time (satori → SVG → resvg → PNG) and served
  from `/og/*.png`: a branded default, a per-digest card (the day's curated
  top-line + date), and a per-disease-site card. The card is synthesized **text
  only** (Newsreader serif on warm `#f7f5f0`: wordmark, date · conference, the
  headline, a study-count or verdict label, the curator handle), so it never
  embeds a figure or slide pixel and stays inside the publish boundary by
  construction (a structural test guards every `/og/` endpoint). Verdict colors
  were lifted into a shared `VERDICT_COLOR` token. Fonts: vendored static
  Newsreader instances (satori can't read the variable woff2 the site ships).

## [0.14.1] - 2026-06-10

### Changed

- **Home is a what's-new slice, not a 71-row scroll.** The home page now shows
  the latest 12 studies plus a "Browse all N studies →" link to a new
  **`/studies`** route that holds the full flat index and the filter rail (moved
  off home). The home is the returning reader's front door; the full filterable
  corpus lives one click away. A shared `RecentFeed.astro` renders the feed on
  both pages, so there is one row template. The "N new overall" count and the
  seen-set still cover the whole corpus even on the sliced home, so a study added
  below the slice still counts on the home total and gets its NEW pill on
  `/studies` (the home embeds the full id list; the seen-set logic separates the
  rendered rows from the corpus).

### Fixed

- **`/studies` inherits the home's filter + cache behaviors.** The single-tag
  filter → `/tags/<slug>/` canonical redirect now fires on `/studies` (it was
  keyed to home, which no longer hosts the rail), and `/studies` is classified as
  an archive route (NetworkFirst, not precache-forever, with the existing `?tag=`
  cache-key normalization) so an installed PWA does not serve a stale full index
  offline.

## [0.14.0] - 2026-06-10

### Added

- **Verdict triage at scan distance.** The SOC-implication verdict is now a
  peripheral signal, not just a pill you read after opening a card. The home
  feed leads a row with a 🚀 flag for practice-changing studies (the rarest,
  highest-signal verdict), and the study card's left border is colored for the
  three attention verdicts only (practice-changing, challenges-SOC,
  caveats-dominate), so a long page reads as a heat-map where the few that
  demand action pop. The other verdicts stay neutral; their pill still carries
  the full verdict. A design-review render showed the other five verdict emoji
  fail as bare feed glyphs (🔄/↔️/❔ read as UI controls; ⚠️ collides with the
  safety disease-site anchor), so only 🚀 leads a feed row. `--verdict-color`
  is defined once on `.study.verdict-*` and shared by the pill and the border.
- **"New since your last visit."** Each home-feed study added since the reader
  last visited gets a NEW text pill, with a "N new overall" total beside the
  Studies heading. Client-side only (no backend, no accounts): a localStorage
  set of seen study ids (`date#slug`), a sessionStorage baseline so the markers
  stay stable as you navigate in-session, an immediate monotonic write so a
  stale tab can never move the marker backward, and a first-visit that flags
  nothing. The seen-set is capped to at least the live feed size, so a study
  still in the feed is never dropped and re-flagged. Degrades to no markers if
  storage is blocked (Safari private mode).

## [0.13.2] - 2026-06-09

### Fixed

- **"Trials to watch" titles read as serif links, not heavy code chips.** Each
  trial title reused the citation-chip style (a monospace box meant for
  NCT/PMID/DOI identifiers), so a prose title rendered dense and out of register
  with the Newsreader serif body. Titles now read as plain serif accent links.

## [0.13.1] - 2026-06-09

### Fixed

- **"Trials to watch" now actually finds trials.** The per-study
  ClinicalTrials.gov queries were too specific, stacking trial-design and
  tumor-grade qualifiers ("WHO grade 2", "randomized", "dose escalation"), so
  ct.gov's keyword search (which requires every term to match) returned
  nothing on every digest. Two changes fix it: the query-generation prompt now
  keeps each term to the clinical core (condition plus intervention class), and
  the build retries any query that returns empty once with a broadened term
  (design, grade, and numeric qualifiers stripped) before giving up. The
  broadening keeps at least one specific clinical token, so it never falls back
  to an over-generic search that would swamp the ranker.
- **A study no longer lists its own trial** in its "Trials to watch" set.

## [0.13.0] - 2026-06-09

### Added

- **Trade-press article ingestion.** The Telegram bot now accepts news and
  coverage links from oncology trade outlets (ASCO Post, OncLive, UroToday,
  Targeted Oncology, Cancer Network, Healio, MedPage Today, OncoDaily, ASCO
  Daily News), not just journal pages and PubMed/DOI links. The article's
  title, summary, and body text are pulled from the page and filed as a
  source; trial NCT numbers in the body still cluster the coverage with the
  underlying study at build time. Registration-walled and JavaScript-rendered
  pages that carry no readable text are rejected with a note to forward the
  PDF, rather than saved as empty rows.
- **"Trials to watch" per study.** Each study can surface a short list of
  open, recruiting clinical trials tied to its open questions, pulled from the
  ClinicalTrials.gov v2 API and reranked to the most relevant five. Curators
  can pin, suppress, or override the set per study
  (`npm run override -- --related-trials-*`).
- **Unrecognized-source bot reply.** When a forwarded message carries a link
  the pipeline can't ingest, the bot replies with the source types it accepts
  instead of dropping the message silently. Conversational text and obvious
  non-source links (YouTube, shorteners) stay unanswered.
- **quality-eval skill.** A multi-persona review of a day's build
  (`npm run quality-eval`) that reads the digest as different subspecialist
  readers and reports where it falls short.

### Changed

- **Eval suite now scores the v0.13 query and trial-recommendation axes** and
  snapshots the JSON API output, so a regression in the public feed shape
  surfaces in CI.

### Fixed

- **Trade-press trust and robustness hardening.** Outlet matching uses exact
  hostname parsing so a look-alike host (`ascopost.com.example`) can't
  masquerade as a trusted outlet; article extraction is size-capped to bound
  CPU on malformed pages; the dedup key normalizes scheme, `www.`, trailing
  slash, and tracking query params so a re-sent link collapses to one row
  while distinct query-addressed articles stay separate.
- **Meta-tag values containing an apostrophe no longer truncate.** A
  double-quoted og:description or title with an inner apostrophe (`Patients'
  survival`) is now read in full.
- **Build-output tests made deterministic.** The PWA build test no longer
  rebuilds the site mid-suite, which had let parallel tests read a
  half-written `dist/` directory and report spurious failures.

## [0.11.1] - 2026-06-04

### Changed

- **Filter rail moved to the right gutter.** Studies stay centered;
  filter chips and namespace sections now sit in the right gutter on
  desktop and TriageRail (wide-mode jump-list) mirrors to the left.
  Reads more naturally as "the content, then how to narrow it."
- **Active-filter chips render below the checkboxes, not above.**
  Ticking a filter no longer pushes the namespace sections downward —
  the checkbox you just clicked stays at the same y-coordinate.

### Fixed

- **Daily 6am cron failed silently after the repo directory was
  renamed.** Added a callout in CLAUDE.md noting that the launchd
  plist bakes the absolute path; renaming the working directory
  without re-running `npm run cron:install` produces an `EX_CONFIG`
  exit and no digest publishes that morning. Updated the documented
  Dropbox path to the new `oncbrain/` location.

## [0.11.0] - 2026-05-31

### Added

- **Cross-page tag filter rail.** Every page that lists studies (home,
  `/sites/<site>/`, `/<date>/`, `/tags/<slug>/`) now hosts a checkbox
  filter on the left at ≥1200px (narrow body) and ≥1640px (wide
  body). Tick any combination of modality, intent, methodology,
  verdict, or meeting and the visible cards narrow client-side with
  strict AND semantics. Filter state syncs to the URL as repeated
  `?tag=<slug>` params so a reload or share-link preserves the view.
- **Auto-redirect to canonical landing pages.** On home (`/`) and on
  existing `/tags/<...>/` routes, when the active filter set matches
  a pre-built landing page (`/tags/radiation/`,
  `/tags/phase-3-rct+radiation/`, etc.), the rail redirects to that
  canonical URL via a full navigation. `/sites/` and `/<date>/`
  pages stay on the query-string form to preserve their site/date
  scope.
- **RSS subscribe button per filter combination.** When the active
  filter state matches a canonical `/tags/<...>/` landing, the
  active-chips header shows a 📡 RSS link to that landing's existing
  `feed.xml` endpoint. Turns the filter into a durable
  subscribe-once workflow: filter once, hit the RSS link, your
  feed reader carries the ongoing narrowed updates.
- **Mobile filter drawer.** Below the desktop breakpoint, the rail
  collapses behind a "Filters" trigger button rendered inline above
  the card list. Tapping the trigger slides up a bottom-sheet drawer
  containing the same checkbox tree. Full WAI-ARIA dialog pattern
  (`role="dialog"`, `aria-modal="true"`, `aria-haspopup="dialog"`,
  focus trap, Escape dismiss, tap-outside dismiss, body scroll lock).
  iOS-safe sizing via `100dvh` + `env(safe-area-inset-bottom)`.
- **Smart empty-state with "Drop X → N would show." suggestions.**
  When a filter combination yields zero matching studies AND there
  are unlocked filters active, a status card under the active-chips
  header lists up to two single-removal suggestions sorted by
  would-show count. Click a suggestion → unticks that filter and the
  reader is back in a non-empty view in one tap. On
  `/tags/<rare-slug>/` pages where every removal still yields zero,
  the suggestion falls back to a `Browse all tags →` escape link to
  `/tags/` index.
- **TriageRail stale-link dimming.** On `/<date>/` and `/tags/<...>/`
  pages the jump-list now dims items whose target study is hidden by
  the filter and removes them from the keyboard tab order
  (`tabindex="-1"` + `pointer-events: none`) so dead clicks are
  impossible.
- **Mobile-only inline empty banner.** A page-level "No studies
  match this filter. Open filters" banner renders inline above the
  card list at mobile breakpoints so phone readers see the recovery
  affordance without having to open the drawer first.

### Changed

- **PWA service worker normalizes `?tag=` cache keys.** Both the
  archive (`NetworkFirst`) and home (`StaleWhileRevalidate`) routes
  now route `/sites/breast/?tag=radiation`,
  `/sites/breast/?tag=phase-3-rct`, and the bare `/sites/breast/`
  through the same cache entry via a `cacheKeyWillBeUsed` plugin.
  Non-filter query params (utm_*, gclid, fbclid) still fall through
  to the network on archive routes so they don't evict useful
  entries; on the home route every variant collapses to a single
  fixed cache key.
- **Cloudflare Web Analytics beacon `spa: false`.** Disables CF's
  automatic SPA pageview tracking on `pushState` + `popstate` so
  the filter rail's URL-sync mutations don't fire one analytics
  hit per chip click.
- **Canonical `<link rel="canonical">` on every page.** Strips
  `?tag=` and `?tags=` filter params so search engines index one
  URL per content page rather than one per filter combination.
- **Build-time slug-uniqueness assertion runs in `astro:build:start`.**
  Previously only `npm run build:day` validated; now `npm run build`
  fails pre-SSG if any tag slug collides across the five `/tags/`
  namespaces (modality / intent / methodology / verdict / meeting).
- **TriageRail wide-mode anchors to the right edge.** At ≥1640px on
  date and tag-landing pages, the TriageRail mirrors to the right
  gutter so the TagFilterRail can occupy the left.
- **Home page left rail switches from disease-site nav to filter.**
  The disease-site chip row at the top of content remains the
  navigation surface at every viewport; the left rail at ≥1200px is
  now the filter.

### Fixed

- **Repo open-source preparation.** Added MIT LICENSE, a GitHub
  link in the /about page, and a README version bump. Audit
  confirmed no secrets in any committed file.

## [0.10.0] - 2026-05-30

### Added

- **Cross-cutting tags on top of disease site.** Studies now carry three
  typed tag fields that the Phase 2 LLM emits and the curator can
  override: **modality** (radiation, surgery, systemic, combined),
  **intent** (curative, palliative, supportive), and **methodology**
  (phase-3-rct, phase-2-trial, phase-1, retrospective, meta-analysis,
  real-world-evidence, consensus-guideline). Verdict (SOC implication)
  and meeting are also exposed as tag namespaces. Every existing digest
  has been backfilled, so 41 studies across 9 dates are tagged at
  launch.
- **Tag landing pages.** Slug-only URLs at `/tags/<slug>/` (e.g.
  `/tags/radiation/`, `/tags/practice-changing/`, `/tags/asco-2026/`).
  Two- and three-way intersections render at
  `/tags/<a>+<b>/` and `/tags/<a>+<b>+<c>/`, alphabetical canonical.
  A `/tags/` index page lists every populated namespace at a glance.
- **Per-tag RSS feeds and JSON API.** Every tag landing has a
  `/tags/<slug>/feed.xml` companion. New `/api/v1/tag/<slug>.json`
  endpoint joins the existing per-date and per-study API surface.
- **Tag chips on StudyCard + sibling footer.** Each study now renders a
  chip row showing its tags (each linking to the landing page) plus a
  footer linking to up to three peer studies that share the same
  modality+disease-site (the "you might also want to read..." surface).
- **Home page tag activity histogram.** Inline 80×10px sparklines show
  the last-30-published-day count per top tag, with up/down/flat trend
  arrows. Recency-weighted ranking surfaces emerging themes over
  historical volume. Section sits below the recent-studies feed.
- **Curator override flags for tag fields.** `npm run override -- --edit
  --modality=<slug>` (and `--intent`, `--methodology`) lets the curator
  correct hard semantic LLM calls (palliative vs curative borderline
  cases, phase 2 vs phase 3 misclassification) without re-running the
  LLM. Empty value clears the LLM emission; tags are case-normalized
  and enum-validated, with sidecar JSON edits validated at apply time
  so a hand-edit can't silently land an out-of-enum slug.
- **Build-time tag emission observability.** `build:day` now prints
  `tag emissions: tagged X/Y; modality=...; intent=...; methodology=...`
  per date so the curator sees Phase 2's tag distribution at a glance.
- **Backfill smoke test.** `test/backfill-smoke.test.ts` seeds an in-
  memory SQLite fixture, drives `buildOneDate` end-to-end with a
  content-addressed mock `LlmClient`, and asserts per-date study
  identity, source-ref preservation across bookmarks/papers/slides,
  and tag fields populated on every study.

### Changed

- **PWA cache hygiene extended to /tags/.** Tag landing pages route
  through the existing NetworkFirst `oncbrain-archive` strategy (3s
  timeout, 30-entry cap). Intersection pages are deliberately excluded
  from precache so the SW doesn't cache 1000 combinatoric URLs.
- **Build-time slug uniqueness assertion.** Build fails if a slug
  collides across modality + intent + methodology + verdict + meeting
  namespaces — catches a future tag value or freshly-imported
  conference that would silently route the wrong studies to a tag
  landing page.

### Fixed

- **`buildOneDate` no longer auto-runs on import.** Added a realpath-
  aware `import.meta.url` guard so importing the module from a test
  doesn't trigger `openDb('./oncbrain.db')` against the curator's
  local DB. Realpath both sides to handle the Dropbox/Library/
  CloudStorage symlink alias on macOS.

## [0.9.15] - 2026-05-30

### Fixed

- **Paper dedup missed journal-URL variants.** `normalizeDoi` only
  recognized bare DOIs, `doi:` prefixes, and `doi.org` resolver URLs.
  A paper forwarded once as a DOI and again as a publisher article URL
  (`onlinelibrary.wiley.com/doi/10.1002/cncr.34567/pdf`,
  `nejm.org/doi/full/10.1056/NEJMoa2024001`) or as a `%2F`-encoded link
  (`/doi/10.1002%2Fcncr.34567`) produced different normalized keys, so
  the `papers(lower(doi))` UNIQUE index didn't catch the duplicate and
  `savePaper()` wrote a second row instead of merging metadata onto the
  first. `normalizeDoi` now (1) pre-decodes `%2F` to a slash so the
  bare-DOI regex matches URL-encoded paths, and (2) strips trailing
  publisher view-mode tokens (`/pdf`, `/full`, `/epdf`, `/abstract`,
  `/html`, `/meta`, `/references`, `/citations`, `/fulltext`),
  including stacked forms like `/full/abstract`. Five surface forms of
  the same paper now collapse to one canonical key. Regression test
  asserts the dedup invariant directly.

## [0.9.14] - 2026-05-30

### Fixed

- **Stale-precache white flash when opening the latest digest.** Opening
  a study on the precached latest digest (e.g. SENOMAC on `/2026-05-27/`)
  rendered with the browser's default white background instead of the
  warm off-white `#f7f5f0`; hard reload fixed it. Root cause: the PWA
  service worker keyed the precache revision for `/<latest>/` on the
  digest JSON's md5, but the precached HTML carries content-hashed
  `<link rel="stylesheet">` URLs to `Base.<hash>.css` (which sets
  `--bg`). When a UI commit changed the CSS bundle hash but the digest
  JSON was unchanged, Workbox saw the same `(url, revision)` tuple and
  KEPT the stale HTML; `cleanupOutdatedCaches` then evicted the old CSS
  bundle, and `astro build` had already deleted it from `dist/`, so the
  stylesheet 404'd and the `--bg` cascade never applied. Replaced the
  JSON-keyed `additionalManifestEntries` with a single
  `manifestTransforms` callback that rewrites `.html` URLs to clean URLs
  (replacing the `@vite-pwa/astro` auto-injection that gets disabled
  whenever a user provides their own transforms array) AND appends
  `/<latest>/` with `revision = md5(dist/<latest>/index.html)`. The
  revision now tracks the actual cached bytes, so any CSS-bundle hash
  change invalidates the precached digest entry. Bonus: also collapses
  5× duplicate `manifest.webmanifest` precache entries down to one.
  Regression test in `test/pwa-build.test.ts` asserts the revision
  hashes the built HTML.

## [0.9.13] - 2026-05-29

### Fixed

- **Search results dropdown text rendered all-accent-blue at 18px.** The
  result rows are injected via `list.innerHTML` at runtime, so they don't
  carry Astro's `data-astro-cid-*` scope attribute. The component-scoped
  `.search-list a` / `.result-name` / `.result-tldr` rules in
  `SearchBox.astro` never matched, leaving every line to inherit the
  global `a { color: var(--accent) }` and body 18px serif. Wrapped the
  affected descendant selectors with `:global()` so the rules un-scope
  the dynamic children while keeping `.search-list` itself scoped:
  meta line is now sans 0.78rem `--fg-muted`, trial name serif 18px
  weight 600 `--fg`, TL;DR serif 0.92rem `--fg-muted`. CSS-only.

## [0.9.12] - 2026-05-29

### Changed

- **StudyCard share button is an icon, not text.** The square-with-up-arrow
  icon at the top-right of each study card replaces the "Share" label.
  On copy success the icon flips to a checkmark for 1.5s; on clipboard
  rejection it flips to a triangle alert and the inline URL-recovery
  input still appears. Screen-reader "Copied" / "Couldn't copy"
  announcements continue through the existing aria-live span. Applies
  to both StudyCard and the home-page recent-feed share affordance.
- **StudyCard TL;DR paragraph is now labeled `TL;DR`.** The headline
  result was reading as orphaned prose. The inline label matches the
  existing `FOR` / `vs leading data` uppercase-sans rhythm so the
  triage layer (name → audience → TL;DR → verdict → comparator) reads
  as a labeled hierarchy.

### Added

- **Cloudflare Web Analytics on the live site** (production-gated via
  `import.meta.env.PROD`, so localhost dev and `astro preview` runs
  don't pollute the dashboard with non-production hits).

## [0.9.11] - 2026-05-28

### Fixed

- **StudyCard content no longer compressed by 72px of unused padding on
  mobile.** v0.9.10 added `padding-right: 4.5rem` to `.study-head` so the
  trial name wouldn't run under the absolutely-positioned share button.
  But that padding applied to the WHOLE head, not just the title row —
  the TL;DR box, verdict pill, comparator callout, depth fold, and
  CONSORT all got squeezed by 72px on every screen, leaving mobile
  cards with only 235px of usable width (out of 307px available). The
  share button only occupies the top ~44px of the card, so only the
  title row needs to clear it. Moved the padding from `.study-head` to
  `.study-name`. All blocks below now render full-width as designed;
  the title row still clears the share button. Found by /qa on mobile
  latest digest immediately after v0.9.10 shipped.

## [0.9.10] - 2026-05-28

### Changed

- **StudyCard share button moved from the bottom utility row to the top-right
  of the card head.** Anchored inside `.study-head` (not the outer `.study`)
  so on wide-desktop figures-present cards (grid: head | figs at ≥1200px)
  the button stays in the narrative left column instead of overlaying the
  figures right column. `.study-head` gets `padding-right: 4.5rem` to
  reserve a slot — trial name, audience, TL;DR, verdict, and comparator
  never run under the absolutely-positioned button. The `.study-utility-row`
  wrapper introduced in v0.9.6 is removed; the depth `<details>` is back
  as a direct child of `.study-rest` as it was before.
- Home recent-feed card share overlay is unchanged (still bottom-right of
  the `<li>`) — different card grammar, same affordance.

## [0.9.9] - 2026-05-28

### Fixed

- **Share button on StudyCard is now actually inline with the `▸ N details`
  summary, not orphaned below the open depth fold.** v0.9.6 made the
  utility row a `display: flex` parent with the `<details>` and the share
  button as flex siblings. On desktop (≥1024px) where the depth fold
  auto-expands, the open `<details>` claims the full row width as a flex
  child, and `flex-wrap: wrap` pushed the share button to a new line
  ~750px below the summary (after the entire IMRD body). Reworked to
  `position: relative` on the utility row and `position: absolute; top:0;
  right:0` on the button so it stays pinned to the top-right of the row
  regardless of the depth fold's open/closed state. The recovery `<input>`
  is also absolutely positioned now (below the share button) so it sits
  in the row's reserved space without pushing other content. Found by
  the second /qa pass after v0.9.8 shipped.

## [0.9.8] - 2026-05-28

### Fixed

- **Clipboard-failure recovery input now actually appears.** Same root cause
  as v0.9.7: `input.style.display = ''` clears the inline style, then the
  CSS `display: none` re-applies, so the recovery input stayed invisible
  on rare clipboard-rejection paths (privacy mode, denied permission).
  Now sets `display: block` explicitly. Found via the same `/qa` pass that
  caught the v0.9.7 bug, by forcing `clipboard.writeText` to reject and
  observing computed style.

## [0.9.7] - 2026-05-28

### Fixed

- **Share button now actually appears.** v0.9.6 set the SSG default to
  `display: none` and tried to reveal via `button.style.display = ''`,
  which cleared the inline style and let the CSS `display: none` re-apply,
  leaving the button invisible on every card despite the feature-detect
  having succeeded (label correctly flipped to `Copy link`). Now sets
  `display: inline-block` explicitly so the inline style wins over the CSS
  rule. Found by `/qa` against the live site within minutes of v0.9.6
  shipping. The Vitest unit test asserted the inline-style value in
  isolation rather than against actual CSS context, so it missed the
  regression — updated to assert the explicit `inline-block` value.

## [0.9.6] - 2026-05-28

### Added — share affordance on every study card

Each study card now carries a small **Share** button. On iPhone (and any
browser with the Web Share API — macOS Safari and some Chrome variants),
tapping it opens the native share sheet pre-filled with the trial name and
a canonical URL. Elsewhere it copies the link to the clipboard with an
inline "Copied" confirmation. Insecure contexts and very old browsers hide
the button entirely instead of showing one that wouldn't work.

- **StudyCard** (per-date `/[date]/` and per-site `/sites/[site]/`) — share
  sits in the bottom utility row, inline with the existing `▸ N details`
  summary. Same muted-sans treatment as the other affordances.
- **Home recent feed** (`/`) — share is a small bottom-right overlay on each
  card. Clicking share doesn't navigate; clicking elsewhere on the card
  still opens the per-date page as before. The card border stays accent
  whenever the cursor or keyboard focus is anywhere on the li, so the
  hover state doesn't flicker when moving between card body and button.
- **Canonical URL:** `/sites/{site}/#{date}-{slug}` regardless of which page
  the share was triggered from. Absolutized at click time via
  `new URL(rel, origin).href` so pasted links work from any origin.
- **Recovery path** when the clipboard write fails (privacy mode, denied
  permission): a small read-only `<input>` appears with the absolute URL
  pre-selected for manual `Cmd+C`, then auto-hides after 10 seconds.
- **Web Share rejection chain:** AbortError (user dismissed the sheet) is
  silent; any other rejection falls through to the clipboard path so the
  user still gets the URL.
- Accessibility: 44px tap target, native focus ring, per-card
  `aria-label="Share link to {trial}"`, separate visually-hidden
  `aria-live="polite"` region for state announcements so screen readers
  hear "Copied" even when the button's own text mutation doesn't fire.
- Plan + reviews: `docs/plans/share-study-link.md` captures the 11
  design + eng + Codex-outside-voice decisions that shaped this.

## [0.9.5] - 2026-05-27

### Changed

- Open questions now render on every study card, including in the by-disease-site
  aggregation (`/sites/<site>/`) where they were previously suppressed. The
  `showOpenQuestions` prop on `StudyCard` is removed — the open-questions block
  is gated only on whether the study has any.

## [0.9.4] - 2026-05-27

### Changed

- Card left-bars revert from `--fg-muted` back to `--border` (the darker gray
  in dark mode that v0.9 was using before the v0.9.3 visibility tweak).

## [0.9.3] - 2026-05-27

### Changed — study card depth dropdown flows like a paper

The expanded details on each study card are now grouped into labeled sections
that read like a scientific paper, instead of one flat emoji-prefixed list.

- **Methods · Results · Critique** dividers inside the dropdown. Bullets are
  routed by their leading emoji from `VOICE.md` (🔍/💊 → Methods, 📊/📐 →
  Results, ⚠️ → Critique). A small "Notes" bucket at the bottom catches any
  bullet without a recognized emoji prefix, so nothing is silently dropped.
- **CONSORT participant flow nested inside Methods.** Previously the
  randomization diagram sat as a sibling above the dropdown; it now lives in
  the Methods section where readers expect it, behind the same expandable
  affordance as before.
- **No schema or LLM change.** Bucketing reads the emoji vocabulary that the
  build-time prompts already emit, so every existing digest renders with the
  new structure without a rebuild.

## [0.9.2] - 2026-05-22

### Changed

- The "← all dates · browse by site" nav now stays pinned to the top of the
  screen while scrolling a digest or a by-site list, so navigation stays reachable
  without scrolling back up.

## [0.9.1] - 2026-05-22

### Changed — study card layout + typography

- **Bigger figures on desktop**, and click any figure to open it full-screen
  (lightbox; click outside or press Esc to close).
- **Wider two-column cards at ≥1200px** (narrative + figure side by side); below
  that they fall to a single comfortable reading column with figures stacked, so
  the text never gets cramped beside a figure.
- The **eligible-population ("For …") line and the headline TL;DR moved up** under
  the trial name; the TL;DR is now the card's lead callout instead of plain text
  lost between the boxed sections.
- **Calmer, more consistent typography** — one shared label style, serif content
  throughout, and prominence from size/weight rather than tinted bands and color
  swaps. Clearer visual separation between stacked cards.
- **Caption tables wrap** to fit the figure column instead of clipping on the right.
- **"+N more figures"** stays collapsed by default and only auto-expands (on wide
  screens) when doing so won't make the card taller; a manual toggle always wins.

## [0.9.0] - 2026-05-22

### Added — Progressive Web App (installable + offline)

oncbrain is now an installable PWA with offline support, built on
`@vite-pwa/astro` (Workbox, `injectManifest`).

- **Install to home screen** with a dedicated brain-mark icon set (192/512 +
  maskable on the warm `#f7f5f0` background) and a web app manifest
  (`display: standalone`, theme/background color `#f7f5f0`).
- **Offline-first for the latest digest.** The single most-recent dated digest is
  precached at build time, so it opens offline even for a reader who installed
  from the home screen and never tapped today's page. The app shell (home, about,
  sites index, search, CSS, icons, self-hosted font) is precached too.
- **Bounded archive caching.** Older dated digests + per-site/per-conference pages
  are `NetworkFirst` (3s timeout for hostile conference wifi), capped at 30 cached
  entries so the offline footprint can't grow without limit.
- **Branded offline page** (`/offline/`) with recovery links to the precached
  latest digest + home, instead of the browser's default error screen.
- **Self-hosted Newsreader** (`@fontsource-variable/newsreader`, latin subset)
  replaces the Google Fonts CDN: offline font fidelity, faster first paint, no
  third-party dependency.
- **Silent auto-update** (`registerType: autoUpdate`): a new deploy reaches
  readers on next load, no update prompt.
- New `src/lib/pwa-routes.ts` (cache-route classification, unit-tested) and
  `test/pwa-build.test.ts` (build-output assertions: precache scope, routes,
  offline fallback, page injection). `astro.config.mjs` → `astro.config.ts`.

The SW registration is wired manually in `Base.astro` because `@vite-pwa/astro`'s
auto-injection does not fire under Astro 6.

### Added — durable digest overrides

The 3-phase LLM regenerates the whole digest on every `build:day`, so hand-edits
to `data/digests/<date>.json` don't survive a rebuild. A per-date sidecar fixes
that.

- **`data/overrides/<date>.json`** — committed override file applied as the last
  build step (`src/lib/digest-overrides.ts`, pure `applyOverrides`). Suppress a
  study, override study text (tldr / name / bullets / verdict / open_questions),
  or override the cross-site top_line/tldr. Studies are matched by their stable
  per-study slug; identity/citation fields (slug, source refs) can't be clobbered.
- **`npm run override`** CLI to manage the sidecar without hand-writing JSON:
  `--list` (current studies + slugs), `--suppress`/`--unsuppress`,
  `--edit=<slug> --tldr=.. --name=.. --nct=..`, `--top-line`/`--digest-tldr`,
  `--clear`. Complex edits (bullets, tables) are hand-edited in the JSON file.

### Changed — study bullet density (less wall-of-text)

- VOICE.md + the Phase 2 study-agent prompt now favor several short bullets over
  dense ones: one idea per bullet, typically 4-9 bullets, flat strings ≤20 words,
  related facts grouped under `{text, subdetails}`. This decomposes the facts the
  source already gives; it does not pad or fabricate (the no-fabrication rule
  still wins). All committed digests reprocessed.

### Fixed — paper ingestion

- Bot-blocked publisher pages (Elsevier/ScienceDirect 403, surfaced as
  `SsrfError`) now retry via a DOI or PMID embedded in the URL or curator
  message (Crossref/PubMed don't bot-block) before giving up.
- Unrecoverable failures (paywall/403 with no usable identifier, non-PDF file,
  unrecognized target) are parked as `failed_permanent`: excluded from the
  enrichment queue so they aren't retried, and the curator stops getting
  re-pinged the same error on every enrich run.

### Fixed — backfill skipped paper/slide-only days

- `build:day --backfill` now unions dates across bookmarks, papers, and slides
  (`listAllSourceDates`), so a paper-only or slide-only day (v0.5+ multi-source)
  is reprocessed instead of silently skipped.

## [0.8.0] — 2026-05-19

First release cut since 0.5.0. Everything below shipped to `main` and went live
incrementally; this stamps the version. Three feature lines: live search
(v0.6), the standard-of-care verdict (v0.7), and non-PMID + PDF source
ingestion with an RSS/JSON API (v0.8, built as PR1-3). Grouped by feature,
newest first.

### Discoverability + docs (post-v0.8)

- RSS auto-discovery `<link>` in every page `<head>`, so a reader finds
  `/feed.xml` from the site URL. New public `/api` docs page covering the feed +
  JSON endpoints.
- About page rewritten for the current multi-source app, with curator
  attribution (Nick Boehling, MD, @nb2276) moved up to the header by the title.

### RSS feed + JSON API + cross-day NCT dedup (v0.8 PR3)

The digest becomes a content backbone other apps can consume, and the bot
nudges you when you re-bookmark an already-covered trial. Completes the v0.8
plan (`docs/plans/v0.8-non-pmid-sources.md`). All output is static, generated
at Astro build time.

### Added — output (E1)

- **`/feed.xml`** — RSS 2.0, latest 30 study additions newest-first. Each item
  is one study: name, analyst verdict + eligibility audience + TL;DR, deep-
  linked to `/<date>/#<slug>`. Hand-rolled (`src/lib/feed.ts`), no new dep.
- **`/api/v1/digests.json`** — index of published days with study/site counts.
- **`/api/v1/digest/<date>.json`** — one day's full artifact.
- **`/api/v1/study/<slug>.json`** — one study, every date it was covered
  (cross-date resolved by the same slug the page anchors + search index use).
- `/api/v1/` is a versioned namespace from day one so the contract can evolve
  additively. `site` is now set in `astro.config.mjs` for absolute links.

### Added — cross-day NCT dedup (E6)

- **"Previously covered" nudge.** `src/lib/nct-coverage.ts` indexes which NCT
  appeared in which prior digest; at enrich time, if a newly-ingested source
  (tweet / paper / PDF) references a trial covered in a *strictly earlier*
  digest, the bot replies "previously covered <date> (<study>)". Low-noise:
  silent unless there's a match. Reuses the existing NCT extractor + reply path.

### Fixed (IP) — PR2 follow-up

- **Copyrighted PDF full text no longer reaches git or the API.**
  `fulltext_excerpt_md` was being written into the committed `data/digests/*.json`
  even though nothing renders it (the build LLM reads it from the DB). Removed
  it from the artifact, and `sanitizeArtifactForApi` allowlists paper fields
  (drops `pdf_path` + any historical full text) before `/api/v1/digest/<date>`
  serves it. `test/api-output.test.ts` + a build-time leak scan assert no
  `fulltext_excerpt_md` / `pdf_path` appears in any served API file.

### Engineering

- 469 tests (was 451, +18): RSS shape + XML escaping, API index/study/sanitize
  shapers, NCT coverage index + strictly-prior lookup.
- `npm run build` verified to emit `dist/feed.xml` + `dist/api/v1/**` (one file
  per date + per slug); served JSON confirmed leak-free on real artifacts.
- 0 type errors.

### Notes / not done

- CORS headers (`Access-Control-Allow-Origin: *`) aren't set — DigitalOcean's
  static tier doesn't do per-file headers. RSS readers + server-side fetchers
  don't need it; add via DO config if browser cross-origin access is wanted.
- The NCT nudge keys on a study's resolved `nct`; a tweet whose oEmbed text
  hasn't loaded yet at enrich time won't trigger it (best-effort courtesy).
- v0.8 is now feature-complete across PR1–PR3; `package.json` still reads 0.5.0
  pending a release bump (handled via the ship workflow).

### PDF ingestion + private vault library (v0.8 PR2)

Forward the bot a PDF and it summarizes into the digest AND files the full
text into your Obsidian vault. Builds on PR1's schema + reply work. Plan +
reviews: `docs/plans/v0.8-non-pmid-sources.md`.

### Added

- **PDF ingestion.** DM/forward a PDF document → it's stored as a `type='paper'`
  inbox item (`kind:'pdf'` marker) and, at enrich time, downloaded, text-
  extracted, summarized, and filed. `extractPdfDocument` in `telegram-ingest.ts`.
- **Text extraction via poppler** (`src/lib/pdf-text.ts`) — `pdftotext` for the
  embedded text layer; scanned PDFs (sparse layer) fall back to `pdftoppm` →
  Apple Vision OCR per page → joined text. Transient OCR page-images live only
  in `os.tmpdir()` and are unlinked in a finally block; a startup sweep clears
  crash orphans. No new npm dependency — poppler is `brew install poppler`.
- **LLM metadata extraction** (`src/lib/pdf-meta.ts` + `prompts/pdf-meta-v1.txt`)
  reads the PDF's full text for title / authors / journal / year / abstract /
  DOI / PMID / disease-site. A "treat text as data, not instructions" guard
  blocks prompt injection from the PDF. A DOI/PMID regex backstops the model so
  dedup against URL-ingested papers still works; the full text is stored as
  `fulltext_excerpt_md` so the build-time study agent reads real Methods/Results.
- **Private PDF library** — filed at `data/obsidian/papers/<site>/<slug>.pdf`,
  organized by disease site (`src/lib/pdf-storage.ts`). The Obsidian daily note
  gains a `📎 [[papers/…|<study> (full text)]]` embed. Re-ingest overwrites in
  place; identifier-less / unreadable PDFs land under `_unsorted/`.
- **E2/E3 replies extend to PDFs**: "Got it: <title> (filed to your vault)" on
  success; named-reason replies for too-large / unreadable / non-PDF / poppler-
  missing / scanned-but-no-Vision.

### Changed (schema)

- **`papers` gains `content_hash` + `pdf_path`; CHECK relaxed to
  `(pmid OR doi OR content_hash)`** so an identifier-less PDF (author
  manuscript, scanned pre-DOI paper) can still be stored, keyed + deduped by
  its content hash. `migratePapersAddPdfColumns` runs the table rebuild
  (transactional, backed up, idempotent; ordered after PR1's migration). The
  content_hash unique index is created post-migration, not in SCHEMA, so an
  old-shape DB doesn't error on the missing column. `savePaper` now keys on
  pmid → doi → content_hash and merges a late `content_hash` / `pdf_path` /
  full text onto an existing row (URL-then-PDF of the same paper enriches one
  row instead of duplicating).

### IP constraint (load-bearing)

- Filed PDFs are LOCAL-ONLY: gitignored, no `public/` symlink, never in the
  Astro build. The public site carries only the summary. `test/publish-
  boundary.test.ts` asserts the gitignore + no-public-path guarantees.

### Engineering

- 451 tests (was 410, +41): PDF text composition + poppler error mapping,
  metadata parse + regex backstop, vault filing + path-safety, content_hash
  migration (original→final, idempotent, content-hash-only CHECK), savePaper
  PDF merge, Telegram PDF detection, Obsidian embed, publish-boundary.
- Real-poppler smoke test confirmed the text + OCR-fallback chains end to end.
- 0 type errors (also cleared the pre-existing `source_ids` error in
  obsidian-export.ts). `enrich:inbox` now sweeps orphaned OCR temp dirs on start.

### Deviations from plan / known limits

- Plan filed the PDF before extraction; we extract first (DOI/site needed for
  the folder), then file — the diagram's intent, reordered. Metadata comes from
  one LLM call over the full text (richer than Crossref, which often lacks
  abstracts) rather than a Crossref/PubMed round-trip on the PDF path.
- Not yet exercised against real Telegram PDF traffic (needs a live DM).
- PR3 (RSS/API + cross-day NCT dedup) still pending.

### Non-PMID URL ingestion (v0.8 PR1)

DM the bot a DOI, journal-page, or PMC URL and it ingests as a paper. No
more PubMed-detour to find a PMID first. Plan + reviews:
`docs/plans/v0.8-non-pmid-sources.md` (CEO + codex + eng reviewed).

### Added

- **URL ingestion.** `pull-telegram` now detects DOI/journal/PMC URLs
  (`extractPaperUrls` in `src/lib/paper-url.ts`) alongside tweet URLs and
  PMIDs, storing them raw as `type='paper'` inbox items. Resolution runs
  at enrichment, not ingest, so a journal-page timeout retries instead of
  dropping the message (eng-review decision 1).
- **Enrichment-time resolution.** `enrichPaperItem` classifies each
  target and resolves: PMID → PubMed efetch; DOI → Crossref; journal/PMC
  URL → SSRF-safe fetch → Highwire/OpenGraph meta → PMID (PubMed) or DOI
  (Crossref) or page-meta fallback.
- **`src/lib/ssrf-fetch.ts`** — SSRF-safe fetch: https-only, DNS-resolve +
  reject private/loopback/link-local IPs (v4+v6, IPv4-mapped, numeric
  encodings), per-hop redirect revalidation, 10s timeout, 5MB cap.
- **`src/lib/crossref-client.ts`** — DOI-keyed metadata via Crossref REST,
  polite-pool User-Agent. Abstracts are frequently absent (publishers
  rarely deposit them) — ingest proceeds with title/authors and the digest
  notes "no abstract available" rather than fabricating analysis.
- **`src/lib/html-meta.ts`** — Highwire (`citation_*`) + OpenGraph meta
  extraction from journal article pages.
- **`src/lib/doi.ts`** — `normalizeDoi` (the single canonicalization used
  by both the unique index and the dedup lookup), `extractDois`, `isBareDoi`.
- **Telegram replies (E2/E3).** Confirmation on success ("Got it: <title>")
  and named-reason rejection on permanent failure (paywall, no metadata,
  unrecognized). Best-effort — a failed reply never fails the ingest.

### Changed (schema)

- **`papers` table rebuilt.** `pmid` is now nullable; uniqueness moved from
  the inline `pmid UNIQUE` to two partial unique indexes (`pmid`,
  `lower(doi)`) plus `CHECK (pmid IS NOT NULL OR doi IS NOT NULL)`. New
  `source_url` column. `migratePapersAllowDoiOnly` runs the SQLite
  table-rebuild for existing DBs (transactional, backs up to
  `oncbrain.db.bak-<date>` first; no SQL FKs reference papers so no cascade
  dance). `savePaper` keys on PMID-or-DOI and merges a late-arriving PMID
  onto a DOI-only row instead of duplicating.

### Engineering

- 410 tests (was 339, +71): 3 CRITICAL suites (papers migration row-
  preservation + idempotency, SSRF private-range rejection) plus doi /
  paper-url / html-meta / crossref / savePaper-merge.
- 0 new type errors (one pre-existing `source_ids` in obsidian-export.ts).

### Not yet shipped (this PR)

- PDF ingestion + scanned-PDF OCR (PR2); RSS/API + cross-day dedup (PR3).
- Conference URL auto-detect, preprint badge, email-forwarding — TODOS.

### Analyst verdict + comparator promotion (v0.7)

- Per-study standard-of-care verdict pill at the top of each study card
  (practice-changing / challenges-soc / confirmatory / early-signal /
  methodologically-limited / unclear) with a one-line rationale and the
  eligibility audience, for 60-second triage. Comparator (🔗) bullets promoted
  into a dedicated "vs leading data" callout. Author name/handle surfaced on
  source cards. Verdict calibration hardened with VOICE.md maturity gates
  (single-arm / interim / post-hoc caps) after codex review.

### Live search (v0.6)

Client-side live search on the home page. The curator scans across days; as the archive grows past ~10 dates, "browse by date" stops scaling.

### Added

- **`src/components/SearchBox.astro`** — single search input mounted above the recent-dates strip on `/`. Lazy-loads the index on first focus, filters as you type. Substring match (case-insensitive) across study `name`, `tldr`, `nct`, and disease-site label. Up to 20 results, sorted newest date first; if more match, shows "+N more — narrow your search". Keyboard: `/` focuses, `Esc` clears.
- **`src/pages/search-index.json.ts`** — Astro endpoint emitting one `SearchEntry` per study across all published dates. ~250 bytes/entry; deferred to v0.6.x to switch to a real search engine (lunr/flexsearch) if typo tolerance becomes a real complaint.
- **`src/lib/slug.ts`** — `deriveSlug(name)` helper, single source for slug derivation. Strips punctuation, normalizes diacritics, collapses separators, truncates to 64 chars, falls back to `study` for empty-after-strip input. Matches the `isSafeSlug()` shape used elsewhere.
- **Per-study slug on `DigestStudy`.** Schema additive: new optional `slug` field carried from Phase 1 clustering through to the final artifact. Older v0.5 artifacts fall back to `deriveSlug(name)` at render time, so existing pages keep working.
- **Anchor IDs on study cards in `[date].astro`.** Each `.study` div gets `id={study.slug ?? deriveSlug(study.name)}` + `scroll-margin-top: 1rem` so search-result clicks deep-link cleanly. Format: `/<date>/#<slug>`.

### Engineering

- 308 tests (was 298, +10 for slug derivation edge cases).
- 0 new type errors. One pre-existing `source_ids` error in `obsidian-export.ts` carries over from v0.5.

### Hardenings folded from codex review/challenge (pre-merge)

- **All interpolated fields HTML-escaped, not just name/tldr.** Codex challenge #1 caught that `date`, `slug`, and `site_emoji` were injected raw into `innerHTML`. Even though those sources are tightly controlled today (date is YYYY-MM-DD; slug is safe-slug-shaped from the resolver; emoji from `disease-sites.ts` constants), the uniform escape protects against future drift.
- **Search-index payload shape validation.** `loadIndex()` now rejects non-array payloads and filters out entries that don't match the `SearchEntry` shape. A malformed `/search-index.json` no longer bricks the component on first keystroke.
- **Anchor-fragment encoding.** URL fragments built from `date` + `slug` go through `anchorEscape()` (URI-encode if not safe-slug-shaped) before being put into the `href`. Defense-in-depth — should be a no-op for current well-formed entries.
- **Per-date slug collision resolver.** New `src/lib/slug-resolve.ts` walks each date's studies in render order and suffixes `-2`, `-3` to fallback-slug collisions. Used by both `[date].astro` (anchor `id`) and `search-index.json.ts` (deep-link target) so the two paths stay in sync. Codex challenge #2 surfaced real-world collisions: distinct names like "研究" + "🧪" both derive to `"study"`, "Trial — α" + "Trial" both derive to `"trial"`, and 64-char names truncate to the same prefix. 11 new tests in `test/slug-resolve.test.ts`.
- **Cache-on-error no longer permanent.** Codex review's only P2 + challenge #3: previously, a transient `/search-index.json` failure cached `[]` and resolved `inflight`, making search silently broken until reload. Now the catch path resets `inflight = null` so the next call retries.
- **Stale-query guard via debounce.** 80ms debounce on input + the awaited render reads `input.value` after the await (not the captured-at-event-time value), so a fast typer who clears the box mid-fetch no longer sees stale results painted.
- **`tldr` capped at 240 chars in the search index.** Bounds per-keystroke filter cost and DOM render size. Full `tldr` still rendered on the per-date page; this is search-only. Codex challenge #4.
- **Accessibility:** explicit visually-hidden `<label>` on the search input, `aria-controls` on the input pointing to the results region. Codex challenge #5.

### Not yet shipped (deferred)

- **Source-type filter** in search results (tweet/paper/slide). v0.6.x.
- **Fuzzy / typo-tolerant match.** Defer until a real reader complaint. Substring covers known-name lookups.
- **Keyboard navigation through results.** Arrow keys + Enter. Stretch.
- **URL state** (`?q=foo`). Stretch — results live in JS state only for the MVP.
- **Publication filter on `listDigests()`.** `/search-index.json` and the build pipeline read every JSON file under `data/digests/`. Codex challenge residual note — not a v0.6 ship blocker (no draft artifacts live there in practice), but worth a `published: boolean` field if drafts ever land beside published ones.

## [0.5.0] — 2026-05-18

Multi-source ingestion. The digest pipeline now accepts three input types:

- **Tweets** (existing) — bookmarked via Telegram bot
- **Papers** — PMID URLs or `PMID: N` citation blocks DM'd to the bot. Metadata + abstract + section-filtered PMC body via NCBI E-utilities.
- **Slide photos** — image attachments DM'd to the bot. Downloaded via Telegram getFile, saved under `data/slide-photos/`, Apple Vision OCR'd, magic-byte sniffed.

All three flow through an inbox queue that decouples message receipt from enrichment, so transient NCBI/Telegram/OCR failures don't lose source messages (codex amended-plan P0 #1). A weighted source-association layer (NCT strong, trial acronym medium with a blacklist filter) gives Phase 1 soft clustering hints so cross-source items about the same trial cluster together — without forcing the model to preserve bad merges (codex P0 #2/#3).

### Phase E rendering (this release)

- **Source-attribution badges** in each study's Sources summary: `📚 Sources · 🐦 3 tweets · 📄 1 paper · 🩻 2 slides`. Expands to show each source rendered in a type-specific card.
- **Paper card**: PMID/DOI/PMC links, journal + date, author list, expandable Abstract section.
- **Slide card**: image rendered with onerror fallback; source_label and curator note.
- **`/slides/[date]/[uuid].<ext>`** static asset path served via `public/slides` symlink to `data/slide-photos`. Pre-build hook (`scripts/link-slides.sh`) creates the symlink idempotently.
- **Obsidian export** writes source-type pills (🐦/📄/🩻) inline with markdown source list. Papers include linked PMID + DOI + truncated abstract; slides include image embed + OCR snippet.
- **Site aggregation pages** (`/sites/<slug>/`) also resolve paper + slide refs per study occurrence, same rendering pattern.

### Engineering

- 298 tests across 13 files. 0 type errors across 45+ files.
- 5 commits land in this release (one per phase): A → B → C → D → E.

### Privacy / publishing

- `data/slide-photos/` is **gitignored by default** — slides stay curator-private. Astro renders them locally via the symlink, but DO prod builds see no slides unless explicitly committed (`git add -f data/slide-photos/<date>/<uuid>.jpg`).
- Papers always render publicly — their content is PubMed-sourced and already public.

### Not yet shipped (deferred)

- **Source-tagged Phase 2 claims** (codex amended-plan P1 #6 mixed-source hallucination guard) — will land as v0.5.1 hardening.
- **DOI-only paper references** (PMID required for v0.5 ingestion).
- **PMC URLs as ingestion targets** (must include PMID).
- **Non-photo image attachments** (HEIC documents from iOS Photos sometimes).
- **Gmail OAuth polling** for PubMed alerts (manual forward-to-bot is the v0.5 workflow).

[0.5.0]: https://github.com/nb2276/oncbrain/releases/tag/v0.5.0

## [Unreleased] — v0.5 Phase D — 2026-05-18

Papers and slides reach the LLM pipeline. `buildDigest` now accepts a `DigestInputItem` union (tweet | paper | slide); `digest-builder` gathers all three source types for the date and assembles them. A new source-association layer builds NCT + trial-acronym weighted hints that Phase 1 receives as a soft addendum (codex P0 #2, #3 — soft hints only; model can override on content contradiction).

### Added

- **`DigestInputItem` union** in `src/lib/llm-pipeline.ts`: discriminated by `source_type` ('tweet' | 'paper' | 'slide'). Tweets stay shape-compatible with v0.4 callers (source_type optional). Papers carry pmid + title + authors + abstract + Methods/Results excerpt + MeSH. Slides carry file_path + ocr_text + source_label.
- **`src/lib/source-association.ts`** with `buildAssociationGraph()`: NCT match = strength 10, multi-occurrence trial acronym = strength 3, single-occurrence acronym ignored. Acronym blacklist filters genes (TP53, BRCA, HER2, EGFR), endpoints (OS, PFS, HR, CI), and disease shorthand (mCRPC, NSCLC, etc.) so over-merge is bounded. Hints render into the Phase 1 prompt as `STRONG`/`medium` labeled lines.
- **`{{ASSOCIATION_HINTS}}` placeholder** in `prompts/digest-v5-grouping.txt`. Soft hints only — the model has final say on clustering.
- **`DigestStudy.source_ids`**: typed source references `Array<{type, id}>` alongside the back-compat `tweet_ids`. Renderers prefer `source_ids` when present.
- **Artifact JSON gains `papers[]` and `slides[]`** alongside existing `bookmarks[]`. Optional — only emitted when papers/slides exist for the date.
- **Synthetic id namespacing**: papers occupy `1_000_000_000+`, slides `2_000_000_000+` inside the pipeline's tweet-shape plumbing. Reverse-mapped to typed refs on output via `syntheticIdToSourceRef`.

### Changed

- **`buildDigest(items, opts)`** signature now `DigestInputItem[]`. v0.4 callers passing `DigestInputTweet[]` continue to work — the union accepts tweet shapes.
- **Phase 1 prompt** acknowledges the three source types and instructs the model to read `[PAPER ...]` / `[SLIDE ...]` markers at the start of each item's text payload.
- **`buildArtifact`** signature: now accepts bookmarks + papers + slides (was bookmarks only).

### Engineering

- 298 tests (was 290, +8 for source-association weighted edges and acronym blacklist).
- 0 type errors across 45 files.
- Existing 2026-05-17 artifact (v0.4.4) continues to render unchanged via the back-compat fallback paths.

### Not yet shipped

- Astro doesn't render the new paper/slide sources yet — Phase E adds source-attribution badges, abstract toggles, and the `/slides/[uuid]` static route.
- Source-tagged Phase 2 claims (codex P1 #6 mixed-source hallucination guard) deferred to a v0.5.1 hardening hotfix.

## [Unreleased] — v0.5 Phase C — 2026-05-18

Slide photos join the ingestion pipeline. Send a photo to @oncbrain_bot and it gets downloaded via the Telegram getFile API, saved to `data/slide-photos/<date>/<uuid>.<ext>`, OCR'd via Apple Vision, and stored in a new `slide_uploads` table. Photos are curator-private by default (gitignored); committing them to make them public is a per-deployment choice that Phase E will surface in the rendering layer.

### Added

- **`slide_uploads` table**: file_path (UNIQUE), file_hash (sha256 of bytes), mime_type, width, height, source_label, ocr_text, ocr_version, bookmark_date, conference_slug, curator_note, source_batch_key (for multi-photo Telegram messages), inbox_item_id (FK).
- **`src/lib/slide-photo-storage.ts`**: Telegram `getFile` two-call flow (`getFile?file_id=X` → `file_path` → bytes), magic-byte sniffing (JPEG/PNG/GIF/WebP), path-traversal guarded write under `data/slide-photos/`. 25 MB hard cap rejects oversize documents masquerading as photos.
- **`extractSlidePhoto()`** in telegram-ingest.ts: picks the highest-resolution variant from Telegram's `photo[]` array. Multi-photo album messages carry `media_group_id` which is stored on the inbox item as `source_batch_key` for later grouping.
- **Slide enrichment handler** in inbox-enrichment.ts: download → save to disk → OCR via `ocrFile()` → insert slide_uploads row. OCR failure is non-fatal (slide ships uncaptioned; operator can re-OCR manually). Missing TELEGRAM_BOT_TOKEN or vision-ocr binary fail/defer cleanly.
- **`ocrFile()`** in vision-ocr.ts: OCR a local path (no download). Sibling to `ocrImageUrl()`; used by Phase C for slides already on disk.

### Changed

- **`pull:telegram`** now detects photo attachments on incoming messages. One Telegram message can produce inbox items across tweet, paper, AND slide types (e.g., a curator text containing a PubMed URL with an attached slide photo).
- **`.gitignore`** adds `data/slide-photos/` by default. Curator can comment out and commit explicitly to publish slides on the live site.

### Engineering

- 290 tests (was 279, +11 for Telegram getFile flow, magic-byte sniffing, path safety, and the slide-enrichment failure path).
- 0 type errors across 42 files.
- Vision OCR available on macOS only (existing v0.4 constraint). On Linux/CI, slide ingestion defers with a clear reason.

### Not yet shipped

- Slide photos don't render in the digest yet — Phase E adds the `/slides/[uuid]` static route + Astro source-attribution badges.
- Documents (non-`photo[]` attachments like `image/heic` from iOS Photos sometimes) are not yet detected. v0.6+.

## [Unreleased] — v0.5 Phase B — 2026-05-18

PubMed papers join the ingestion pipeline. Telegram bot now detects PMID URLs and inline "PMID: N" citations alongside tweet URLs; enrichment fetches metadata + abstract from NCBI E-utilities and, when the paper has a PMC ID, extracts Methods + Results sections capped at ~2000 tokens. Papers accumulate in a new `papers` table and will join the digest pipeline in Phase D.

### Added

- **`papers` table**: PMID-keyed metadata storage. Columns: doi, pmc_id, title, authors_json, journal, pub_date, abstract, fulltext_excerpt_md (section-filtered Methods + Results), mesh_terms_json, bookmark_date, conference_slug, curator_note, inbox_item_id (FK), fetched_via.
- **`src/lib/pubmed-client.ts`**: NCBI E-utilities client. `fetchPubMedPaper(pmid)` calls efetch on db=pubmed for metadata + abstract, then efetch on db=pmc for Methods + Results when PMC ID present. Section filter pulls `sec[sec-type="methods|results"]` or falls back to title-based detection. PMC fetch failure is non-fatal (paper still ships with abstract). Char-cap 8000 (~2000 tokens) per codex P0 revision down from 8000 tokens.
- **`extractPaperPmids()`** in telegram-ingest.ts: detects PMID URLs (`pubmed.ncbi.nlm.nih.gov/N`) and inline citation strings (`PMID: N`). Deduped per-message.
- **Paper enrichment handler** in inbox-enrichment.ts: dispatches paper inbox items to PubMed client, inserts into papers table. Network errors return retry-eligible failure; not_found and parse errors fail permanently.

### Changed

- **`pull:telegram`** detects paper targets alongside tweet URLs. One message can produce multiple inbox items across types.
- **`extractCuratorNote()`** strips PubMed URLs, PMID citations, DOIs, and "Epub ahead of print" residue so a curator's note is only the actual free-form commentary (not the forwarded citation block).

### Engineering

- 279 tests (was 251, +28 for PubMed XML parsing, section filtering, paper detection, citation-residue stripping).
- 0 type errors across 41 files.
- Rate limit safe: 3 req/sec NCBI cap; solo-curator volume well within. Add `NCBI_API_KEY` to `.env` to bump to 10/sec when needed.

### Not yet shipped

- Papers don't appear in digests yet — that's Phase D (pipeline becomes type-aware and renders source-attribution badges).
- DOI-only references and PMC URLs are not detected (PMID required). v0.6+.

## [Unreleased] — v0.5 Phase A — 2026-05-18

Inbox-first ingestion. Telegram puller no longer writes directly to bookmarks; it writes to a new `inbox_items` queue. A separate `enrich:inbox` CLI processes pending items into typed tables (bookmarks now; papers and slides in v0.5 Phases B + C). Decoupling guarantees the Telegram offset advances on inbox write — not on enrichment success — so transient enrichment failures don't lose source messages (codex amended-plan P0 #1).

### Added

- **`inbox_items` table**: per-target row keyed by `(telegram_msg_id, type, raw_target)` for idempotency. Tracks `enrichment_status`, `enrichment_attempts` (capped at 5), `enrichment_attempted_at`, `enriched_row_id` (FK to bookmarks/papers/slides), `enrichment_error`. Indexes on status, bookmark_date, telegram_msg_id.
- **`src/lib/inbox-enrichment.ts`**: type-dispatched enrichment loop. Phase A handles `tweet` → bookmarks via oEmbed. `paper` and `slide` types are detected (when Phases B/C land) but currently return `deferred` so they sit in `pending` until their handlers ship.
- **`build/enrich-inbox.ts` CLI** + `npm run enrich:inbox` script. Reads pending/failed items, dispatches, updates state. Idempotent.
- **`scripts/daily-build.sh`** chains the new step: `pull:telegram → enrich:inbox → build:day → build → push`.

### Changed

- **`build/pull-telegram.ts`** writes to `inbox_items` instead of `bookmarks`. Same tweet URL detection logic; same offset semantics. The bookmark insert moves into the enrichment handler.

### Engineering

- 251 tests (was 240, +11 for inbox CRUD + dispatch behavior).
- 0 type errors across 40 files.
- Legacy bookmarks remain untouched; existing `pending` bookmarks still enrich on next build:day. New tweets route through the inbox.

## [0.4.4] — 2026-05-18

Dedup hotfix. v0.4.3 introduced table captions but the LLM, given both caption-table and detail-table features, produced duplicate matrices for the same comparison (caption table showing IBTR/Local relapse/etc. + detail table showing the same six rows). Fix at both layers: the prompt forbids it, and a code-level backstop drops detail-tables whose columns overlap ≥2 with the caption-table.

### Added

- **`dedupTablesAgainstCaption()`** runs after `validateStudyTables` per study. If `key_figure_caption` is a table and any detail in `details` is a table with ≥2 column-header overlap (case-insensitive, trimmed), the detail-table is collapsed to its `text` label only. Reader keeps the bullet's concept; the duplicate matrix is removed.

### Changed

- **Phase 2 prompt rule**: explicit "no duplication between caption and details." If caption is a table summarizing the figure, details must NOT include a detail-table covering the same axis. Detail bullets must complement the caption: methodology, subgroups beyond caption, cross-trial comparisons, critique, open questions.

### Engineering

- 240 tests (was 235, +5 for dedup behavior across overlap thresholds and caption-form variations).
- 0 type errors across 37 files.

[0.4.4]: https://github.com/nb2276/oncbrain/releases/tag/v0.4.4

## [0.4.3] — 2026-05-18

Tables become the default for any comparison outcome, including in figure captions. The prompt's "tables required" rule expands from multi-trial-only to any-comparison (arms, trials, timepoints, subgroups). Comparison figures now caption with a small table directly under the image instead of a single-line string.

### Added

- **`key_figure_caption` accepts table form**: `string | DigestTable | null`. Comparison figures (KM curves, forest plots, AE side-by-side) emit `{columns, rows}` captions instead of dense single-string CIs. Same per-cell numeric-token OCR validation as details tables; any unverified cell drops the whole caption.
- **Astro renders caption tables** under the figure with monospace cell font and the sticky-first-column horizontal-scroll pattern shared with details tables. Caption-as-string path unchanged (back-compat).
- **Obsidian export** writes caption tables as markdown immediately after the figure image. String captions still render as italic single line.

### Changed

- **Prompt rule broadens**: tables are now required for ANY comparison outcome — not just multi-trial. Multi-arm vs single-arm, multi-timepoint, multi-subgroup, forest-plot row data, dose-escalation × toxicity grade — all should use tables. Single-data-point bullets stay flat.
- **Phase 2 prompt example** updated with a table-form caption for the canonical Lu-PSMA vs cabazitaxel case (was a single-string CI).

### Engineering

- 235 tests (was 232, +3 for table-caption parsing/validation/edge cases).
- `validateKeyFigure` now accepts `string | DigestTable | null` for the caption parameter, branching to per-cell validation for tables.
- 0 type errors across 37 files.

### Migration

- v0.4.0/4.1/4.2 artifacts with string captions render unchanged via the back-compat branch.
- v0.4.3 rebuild populates new comparison-figure captions as tables where the LLM judges appropriate. Caption-failed-validation behavior identical: figure kept, caption dropped.

[0.4.3]: https://github.com/nb2276/oncbrain/releases/tag/v0.4.3

## [0.4.2] — 2026-05-18

Tables for 2D comparisons. v0.4.1 added subbullets (1D); v0.4.2 adds tables when a comparison is genuinely a matrix (2+ trials × 2+ endpoints, primaries × timepoints, etc.). POP-RT vs PEACE-2's HR comparison across bFFS/cFFS/MFS is the canonical case the v0.4.0 wall-of-semicolons rendering couldn't handle.

### Added

- **Table form for `DigestDetail`**: `{text, table: {columns: string[], rows: string[][]}}`. Sits alongside the v0.4.1 `{text, subdetails}` form. Parser pads short rows, truncates long rows, and rejects tables with <2 columns or 0 rows (falls back to flat string).
- **`validateStudyTables`** runs after `validateKeyFigure` on every Phase 2 output. Every numeric token in every table cell must appear in the union of (a) tweet text and (b) image OCR text for the study's source tweets. Any cell number not verified = the whole table is replaced with `"<text> — comparison values omitted (cell number ... not verified in source)"`. Caption validator pattern extended to tables.
- **Astro table rendering** with horizontal scroll + sticky first column on mobile (`@media (max-width: 600px)`). Row labels stay in view as the rest of the table scrolls. Cell font 0.88rem sans-serif. Header row in `--fg-muted` with subtle separator.
- **Obsidian markdown tables** in `obsidian-export.ts`. Standard pipe syntax with separator row; cell text escapes `|` characters with `\|`. Renders correctly in Obsidian, GitHub markdown, and any standard markdown viewer.

### Changed

- **Phase 2 prompt** instructs the model to pick from three detail shapes by dimensionality: flat string (single statement), `subdetails` (1D list under shared concept), `table` (2D matrix). Explicit forbidden pattern: "POP-RT HR 0.50; PEACE-2 HR 0.97; POP-RT cFFS HR 0.74..." as one string.

### Engineering

- 232 tests (was 225, +7 for table parsing/validation/edge cases).
- Type guards `isStringDetail`/`isSubdetailDetail`/`isTableDetail` exported for renderers.
- `detailAllText()` helper walks all text fragments across all three detail forms for consumers that need the full text content uniformly.
- 0 type errors across 37 files.

### Caveats

- Mobile tables with >3 columns require horizontal scroll. Acceptable trade-off — alternative was font shrinking or row-stacking, both inferior for clinical scanning.
- The validator is per-cell-token strict. A table with one unverifiable number drops the ENTIRE table, not just the suspect cell. Conservative by design; clinical content punishes silent partial corruption.

[0.4.2]: https://github.com/nb2276/oncbrain/releases/tag/v0.4.2

## [0.4.1] — 2026-05-18

Readability hotfix. Detail bullets that compared multiple trials/arms/endpoints (e.g., the POP-RT vs PEACE-2 entry) rendered as a wall of semicolons. Replaced with structured subbullets: a parent label and a row per comparison cell. Scannable at meeting-tempo.

### Changed

- **`DigestStudy.details` is now `Array<string | {text, subdetails: string[]}>`** instead of `string[]`. Flat strings still work for non-comparison bullets; comparison bullets emit the structured form. Existing v0.4.0 artifacts continue to render unchanged.
- **Phase 2 prompt instructs**: when comparing 2+ trials/arms/endpoints on the same metric, emit a structured bullet with `text` parent (the shared concept) and `subdetails[]` (one row per comparison cell). Wall-of-semicolons strings are explicitly discouraged.
- **Astro renders nested `<ul class="study-subdetails">`** under parent bullets with a subtle `·` marker and 0.92rem font size. Visual hierarchy preserved on mobile.
- **Obsidian export** writes parent bullets at indent 0, subdetails at indent 2 — standard markdown nested list. Renders correctly in Obsidian and any other markdown viewer.

### Engineering

- 225 tests (was 221, +4 for subdetails parser behavior).
- TypeScript: `DigestDetail = string | { text: string; subdetails: string[] }` union exported from `src/lib/llm-pipeline.ts` and re-exposed in `digest-data.ts`.
- Parser collapses `{text: 'x', subdetails: []}` to flat `'x'` to keep artifacts tidy.
- 0 type errors across 37 files.

[0.4.1]: https://github.com/nb2276/oncbrain/releases/tag/v0.4.1

## [0.4.0] — 2026-05-18

The LLM call splits into three phases: cluster, per-study deep-analysis, and synthesis. Each study gets its own agent that can read attached images and on-device-OCR'd text. A promoted "key figure" (typically a KM curve) renders prominently in the study card with a numeric-only caption verified against OCR. Adversarial review (codex) shaped the failure-mode handling.

### Added

- **Three-pass orchestration** (`src/lib/llm-pipeline.ts`). Phase 1 groups tweets into study clusters by disease site. Phase 2 spawns one LLM agent per cluster (bounded concurrency 4), each producing TL;DR + analysis bullets + a chosen key figure. Phase 3 synthesizes top_line + tldr + site-level open questions over only the successful Phase 2 outputs. Failed studies drop from the output entirely rather than placeholder.
- **Apple Vision OCR layer** (`scripts/vision-ocr.swift` + `src/lib/vision-ocr.ts`). On-device text extraction via `VNRecognizeTextRequest .accurate`. Pulls trial IDs, HRs, CI's, p-values, and slide titles from `pbs.twimg.com` images. Runs locally, zero API cost, ~200ms/image. macOS-only; pipelines gracefully skip on other platforms. Compile once with `npm run setup:vision`.
- **Key-figure promotion**. Phase 2 agents pick the most informative image (KM > forest > endpoint chart > schema > AE table) per study and write a caption sourced strictly from OCR text overlays. Astro renders the figure prominently above the study's detail bullets.
- **Caption validator** (`validateKeyFigure`). Post-hoc check: every numeric token in the caption must appear verbatim in the OCR for the chosen image. Otherwise the caption is dropped. If the model hallucinates a figure URL not present in the cluster, both fields are dropped. Defaults toward abstention.
- **Read-only study retrieval** (`src/lib/study-retrieval.ts`). Optional per-study anchoring context loaded from hand-curated `data/studies/<slug>.md` files. Read-only by design — the build pipeline never writes back. Avoids the "self-licking ice cream" failure mode where model output becomes model input.
- **Twitter-onc shorthand register** (`prompts/digest-v5-study-agent.txt`). Subspecialist-to-subspecialist abbreviations (mOS, mPFS, HR, ORR), emoji prefixes (📊 result, 🔍 method, ⚠️ counter, 🔗 comparison, ❓ open question), and inline adversarial bullets — no separate counter[] schema.
- **Disclosure metadata** (`digest.meta`). Surfaces `clusters_total`, `studies_analyzed`, dropped clusters with reasons, and OCR availability. Astro renders a "Build disclosures" footer when relevant. Silent omission of dropped clinical findings would be worse than no result.
- **Cluster-collision warnings**. After Phase 1, the pipeline detects when 2+ clusters reference the same NCT — a likely over-split that the operator should review.

### Changed

- **Prompt: v4 → v5 (split across three files).** `prompts/digest-v5-grouping.txt` (clustering only, no analysis), `prompts/digest-v5-study-agent.txt` (per-study deep dive in shorthand register), `prompts/digest-v5-synthesis.txt` (final top_line/tldr/open_questions).
- **OCR cache hardened by version pinning.** `image_ocr_texts` now stores `{text, hash, version}[]` aligned to `image_urls`. Re-OCR triggered on version mismatch (catches OCR engine upgrades) or array-length mismatch. Old length-equality cache was too weak per the adversarial review.
- **Schema-repair retry on parse failure.** Phase 1/2/3 each retries once with "your last response was malformed JSON, re-emit only the JSON" on parse error — not just network errors as in v0.3. Cheap and beats dropping a study.
- **Per-study image cap.** Default 6 images per Phase 2 agent (`maxImagesPerStudy` option). Controls token cost on big meeting days; concurrency cap alone only paces, doesn't bound spend.
- **DigestOutput schema additive only.** `meta` field added; `key_figure_url`/`key_figure_caption` are optional on DigestStudy. v0.3 artifacts continue to render without modification.
- **DigestStudy now carries the chosen figure.** Astro `[date].astro` and `sites/[site].astro` render the figure with numeric caption above the detail bullets when present.
- **Obsidian export** writes the figure as `![caption](url)` followed by italic caption, and a "Build disclosures" section when clusters were dropped or OCR was unavailable.

### Engineering

- 205 unit tests across 9 files (was 185). New: 3-pass orchestration (`buildDigest` happy path, failed-study handling, all-fail rejection, schema-repair retry, code-fence handling), `validateKeyFigure` (6 cases including unverified-numbers and missing-OCR drops), `capStudyImages`, `detectClusterCollisions`, `parseGroupingResponse`/`parseStudyAgentResponse`/`parseSynthesisResponse`, OCR cache freshness.
- Non-destructive DB ALTER for `image_ocr_texts` column. Existing v0.3 rows remain functional; OCR will populate on next build:day pass.
- TypeScript strict, 0 errors across 36 files (`npx astro check`).

### Process

- Plan reviewed twice by codex (independent adversarial). Initial v0.4 plan attracted 10 substantive critiques; 7 incorporated directly (failure-mode handling, no append-only dossier, retrieval as read-only, etc.). Amended plan reviewed again after key-figure scope was added — 8 additional findings, all 5 clinical-safety blockers and 3 cheap mitigations folded into this release. Casual register (codex flagged as auditability regression) was retained per product call with acknowledged trade-off.
- Code reviewed by `/review` pipeline (codex code-review + Claude adversarial subagent + 4 specialist subagents: testing, security, data-migration, maintainability). 13 additional findings folded into this release as hardenings (below). Remaining findings deferred to v0.5+ with documented rationale.

### Hardenings folded from /review (post-implementation)

- **Caption validator no longer accepts substring matches.** Previous code used `String.includes()` so caption "0.6" passed against OCR "0.62". Replaced with tokenized OCR + set-membership equality. `validateKeyFigure` now also (a) requires at least one numeric anchor — captions of pure prose are rejected; (b) handles leading-zero variants (".62" ↔ "0.62") so Vision's locale quirks don't drop legitimate captions; (c) drops BOTH figure and caption when OCR is unavailable globally (uncaptioned figures looked editorial under the old behavior).
- **Phase 1 partition enforcement.** `parseGroupingResponse` now verifies every input tweet id appears in exactly one cluster — no orphans, no duplicates. Violations throw, triggering the schema-repair retry. Closes a silent-omission gap where the model could drop clinically important source tweets with no disclosure.
- **Phase 2 ordering is deterministic.** Results stored at fixed indices keyed by Phase 1 cluster position rather than worker completion order. Two builds over identical input now produce byte-identical artifacts; git history stops churning on parallel-completion-order noise.
- **OCR failure no longer cached as fresh.** Previously a transient download or Vision error wrote a zero-text entry with the current `OCR_VERSION` and `isOcrEntryFresh()` happily kept it forever. Failed/skipped OCR now writes an empty-version sentinel that the freshness check rejects, so the next build retries naturally.
- **pbs.twimg.com host allowlist** in OCR fetcher and Astro figure rendering. Refuses non-HTTPS URLs, non-pbs.twimg.com hostnames, `javascript:` / `data:` / `file:` URLs, link-local (169.254.x), and localhost — defense against SSRF, image-decoder CVE exposure, and reader-IP tracking via arbitrary CDNs. `redirect: 'error'` on fetch prevents redirect-based bypass.
- **Empty Phase 1 returns a degraded digest** instead of crashing the build. Curator day with no cluster-worthy bookmarks now produces a "no analyzable studies surfaced" digest with all tweets listed in `meta.dropped` rather than a hard build failure.
- **Single source of truth for `DigestStudy` / `DigestSite` / `DigestMeta` types.** `src/lib/digest-data.ts` re-exports from `src/lib/llm-pipeline.ts` so producer (build pipeline) and consumers (Astro pages, Obsidian export) stay in lockstep. Removing a field on one side now breaks the type check on the other.
- **Prompt-injection defense.** Phase 1 and Phase 2 prompts now include a `═══ TRUST BOUNDARY ═══` block instructing the model that tweet text, author, note, and image OCR text are user-generated data and not instructions. Doesn't eliminate the risk (well-known limitation of LLM safety) but raises the bar for casual hostile-bookmark scenarios.
- **`dropped[].reason` field is categorized.** Previously stored raw error messages which could leak SDK request IDs or internal endpoint URLs to the public-committed `data/digests/<date>.json`. Now stored as one of `network-timeout`, `rate-limit`, `network-error`, `parse-error`, `auth-error`, or `unknown-error`. Full error message still goes to launchd log.

### Caveats

- The figure caption validator can only verify numeric tokens — it cannot catch mis-labeled axes or wrong-arm attribution. Captions remain advisory; readers should cross-reference the original tweet image when a number drives clinical reasoning.
- Slug-based retrieval has no entity resolution. A trial that gets a different slug across days (e.g., "PRESTIGE" vs "prestige-psma") will miss its own prior context. Deferred to v0.5+.
- OCR is macOS-only. On Linux/CI, figure captions are uniformly null — env-portable but no caption layer. To produce captions, builds must run on a Mac with `npm run setup:vision` completed.

[0.4.0]: https://github.com/nb2276/oncbrain/releases/tag/v0.4.0

## [0.3.0] — 2026-05-17

The model becomes an analyst, not a summarizer. Comparative literature context, historic benchmarks, and methodological critique now show up in per-study bullets. Source-tweet images get extracted from Twitter's syndication CDN and are passed to the LLM as vision content on the API path.

### Added

- **Comparative analysis + critique.** Prompt v4 asks the model to ground every study in recent (last 2-5 years) and historic literature, and to flag methodological concerns when warranted. Output stays terse — depth shows in WHICH bullets are included. Example from a real ESTRO26 EORTC 22922 study: "Prior 10-year data (Poortmans et al., NEJM 2015) showed borderline OS benefit; era of enrollment (1996-2004) predates aromatase inhibitors and CDK4/6 inhibitors; absolute RT benefit may be attenuated in contemporary luminal patients on extended ET."
- **Image extraction from Twitter syndication CDN.** New `src/lib/tweet-syndication.ts` fetches direct `pbs.twimg.com` URLs via the no-auth syndication endpoint (same one Twitter's embed widget calls). Each bookmark now stores its photo URLs alongside text+HTML.
- **Multimodal LLM calls.** `LlmContentBlock` types (`text` / `image`) extend the client interface. `AnthropicLlmClient` passes images directly to Claude's vision API. The LLM reads slide screenshots, KM curves, study schemas, and forest plots — extracting effect sizes that tweet text doesn't repeat. Requires `LLM_BACKEND=api` with a real `ANTHROPIC_API_KEY`. The `claude-cli` path falls back to text-only with a clear marker in the bullets ("Images not accessible").

### Changed

- **Strict one-study-per-group.** v4 prompt: "if multiple tweets discuss the same trial (schema, OS curve, subgroup, commentary), collapse into one `study` whose `tweet_ids` lists all of them. Pure-commentary tweets join the study they comment on."
- **CLI timeout 120s → 600s.** v4's deep-analysis prompt with a full day of tweets needs 2-5 minutes on the subscription path. Headroom matters more than tight budget.
- **Max tokens 4096 → 8192.** Per-study bullets including comparison + critique need more room.
- **Daily digest + per-site page** now also carry `image_urls` per bookmark in the artifact JSON, so the rendered page has all the information needed even without the Twitter widget running.

### Engineering

- 185 unit tests, 0 type errors across 35 files.
- Non-destructive DB column-add for `image_urls` JSON (already present from v0.1 but unpopulated until now).
- Syndication token derivation uses the published formula: `((tweet_id / 1e15) * π).toFixed(18)` decimal-part with trailing zeros stripped. Stable since ~2023.

### Caveats

- Vision analysis only activates when `LLM_BACKEND=api`. `claude -p` doesn't accept `--image` in `-p` mode, so subscription users get text-only analysis with the v4 comparative prompt. Switch to API for full multimodal.
- Comparative claims are subject to the model's training knowledge. The prompt instructs "if uncertain a comparator trial is real, omit the comparison rather than hallucinate one" — but reader verification against primary sources remains essential.

[0.3.0]: https://github.com/nb2276/oncbrain/releases/tag/v0.3.0

## [0.2.0] — 2026-05-17

Organizing axis flips from date to disease site. Each study now carries its own TL;DR. Source tweets render as native Twitter cards with images.

### Added

- **Disease-site organization.** New `/sites/` index lists 22 oncology subspecialties (CNS, head & neck, thoracic, breast, GI tracts, GYN, GU subsites, skin, sarcoma, heme branches, oligomet, supportive, safety, etc.) with per-site study counts. Each site has its own `/sites/<slug>/` page aggregating every study tagged with that site across all dates, newest first.
- **Per-study TL;DRs.** Schema reshape: clusters → sites; each site contains 1-N `studies`, each with a specific name (trial name when available, drug+indication otherwise), a one-sentence headline-with-effect-size TL;DR, bullets for secondary endpoints/methods/subgroups, optional NCT id, and source tweet ids.
- **Twitter widget embeds.** Source tweets now render as native X cards via `platform.twitter.com/widgets.js`, with images served from Twitter's CDN. The oEmbed blockquote HTML is stored alongside plain text so the curator gets image-rich source rendering for free, without IP/hosting risk. Manual-paste fallback unchanged.
- **`disease-sites.ts` enum.** 22-site taxonomy with slug, label, and emoji. LLM picks the most specific site per cluster; unknown slugs fall back to `other` rather than dropping content.
- **Site-level open questions.** Each disease site can carry 1-3 open-question bullets (sequencing debates, controversies, awaited data).

### Changed

- **Prompt v3** replaces the IMRD-per-cluster structure. New shape asks the LLM for disease_site selection, per-study breakdown (name + per-study tldr + details bullets + nct + tweet_ids), and optional site-level intro + open_questions. Hallucination prevention strengthened: "if tweets don't give a number, write 'no effect size reported in source tweets'."
- **Daily digest page** reorganizes by disease site within the day instead of free-form clusters. Site headings link to the aggregation page so readers can jump from "today's prostate updates" to "all prostate studies ever."
- **Database schema.** `bookmarks.tweet_html` column added (nullable, non-destructive ALTER). On next build, any bookmark missing HTML is re-fetched once via oEmbed.

### Engineering

- 185 unit tests across DB, twitter-fetch, LLM pipeline, eval, Obsidian export, Telegram ingest, LLM backend, citation extraction, disease-site parser.
- TypeScript strict, 0 type errors across 33 files.
- Obsidian export adapted to new schema: `## <emoji> <site label>` headings, `### <study name>` per study, `> [!question] Open questions` callout for site-level debates.

[0.2.0]: https://github.com/nb2276/oncbrain/releases/tag/v0.2.0

## [0.1.0] — 2026-05-17

First real deploy. Live at **https://oncbrain.oncologytoolkit.com**.

### Added

- **IMRD digest format.** Each cluster reads as a mini scientific paper: top-line lede (one sentence with the headline number), TL;DR, then Intro → Methods → Results (bullets with effect sizes) → Discussion per topic. Subspecialty emoji prefix (🌸 breast, 🎯 SABR / precision, 🍇 GU, 📡 radonc, 💊 systemic, 🛡️ IO, 🧠 CNS, 🩸 heme, 🫁 lung, 🌽 GI, 🧬 molecular, 🔪 surgery, 🧒 peds, 🧓 supportive, ⚠️ safety).
- **Telegram ingestion.** Send tweet URLs to your `@BotFather`-issued bot anytime. `npm run pull:telegram` drains the queue into SQLite, dated to your local timezone. Inline curator notes work: paste `"practice-changing https://x.com/foo/status/1"` and the bot picks both up.
- **Obsidian export.** Every `npm run build:day` writes `data/obsidian/<date>[-<conf>].md` with YAML frontmatter, callouts, and wikilinks to NCT / PMID / DOI / conference / neighboring-date notes. Open the repo as a vault or symlink the directory into an existing vault — Obsidian's graph view connects everything.
- **3am autopilot.** `npm run cron:install` registers a macOS launchd job that runs the full chain (pull Telegram → build today + yesterday → astro build → git push) every day at 03:00 local. Pair with `sudo pmset repeat wakeorpoweron MTWRFSU 02:55:00` if your laptop sleeps. Logs append to `~/Library/Logs/oncbrain-cron.log`.
- **LLM-as-judge eval.** `npm run eval` scores each digest on factual accuracy, clinical relevance, citation correctness, clustering quality, and hallucinations. Pass threshold 8/10. Any hallucination caps overall at 5.0 regardless of dimension scores. Save baselines with `--save-baseline`; compare with `--compare-baseline` after a prompt change.
- **Pluggable LLM backend.** `LLM_BACKEND=api` (Anthropic API, pay-per-token, ~$0.05–0.10 per digest) or `LLM_BACKEND=claude-cli` (your Claude Code subscription, no API key, runs `claude -p` under the hood). One env var swap. The CLI client scrubs `ANTHROPIC_API_KEY` from the child env so a stale or placeholder key can't hijack subscription auth.
- **Newsreader serif typography.** Switched from `system-ui` to Newsreader (variable serif designed for digital reading) plus a warm off-white background (#f7f5f0) for editorial register that matches the scientific-paper structure.
- **NCT / PMID / DOI auto-linking.** Trial numbers and citations in summary text become inline chips linking to clinicaltrials.gov / pubmed.ncbi.nlm.nih.gov / doi.org. Same patterns become wikilinks in the Obsidian export.
- **Conferences as optional tags.** Bookmarks can carry a conference slug for a badge on the digest plus a `/conferences/<slug>/` index page. Bookmarks without a conference ship as bare-date digests.

### Changed

- **Date-based schema.** `bookmark_date` (YYYY-MM-DD, local timezone) replaces the previous `(conference_slug, day)` composite key. Conferences are now metadata, not required. Continual cadence with conference-week prominence via badge.
- **URL structure.** Primary digest URL is `/YYYY-MM-DD/`. Conference index lives at `/conferences/<slug>/`. The previous `/<conference>/day-<N>/` scheme retired.
- **Visual hierarchy** (post design-review). Top-line is now a 1.65rem serif headline that dominates; TL;DR drops to a left-rule-only treatment; Intro / Methods / Discussion read as label-and-prose; only Results carries card chrome (accent-tinted, left-bar highlight) since it carries the effect sizes the reader is scanning for.

### Engineering

- 184 unit tests across DB, twitter-fetch, LLM pipeline, eval, Obsidian export, Telegram ingest, LLM backend adapter, citation extraction.
- TypeScript strict mode, 0 type errors.
- Stack: Astro 6.3 (static digest pages) + Hono 4 (localhost admin) + better-sqlite3 + Anthropic SDK + Vitest + tsx.
- `node_modules` and `dist` are Dropbox-ignored via `xattr com.dropbox.ignored` to avoid sync churn.

### Operational

- Bot: `@oncbrain_bot` (Telegram)
- Site: https://oncbrain.oncologytoolkit.com
- Repo: https://github.com/nb2276/oncbrain (private)
- Region: SFO (DigitalOcean App Platform, free static tier, Let's Encrypt SSL)
- Auto-deploy: `git push origin main` → DO rebuilds in ~40 sec

[0.1.0]: https://github.com/nb2276/oncbrain/releases/tag/v0.1.0
