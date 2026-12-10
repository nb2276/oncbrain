# VOICE.md: oncbrain language and framing

Single source of truth for AI voice and framing across the project. Two consumers
read this file:

1. **Build-time analyst LLM.** Phase 1, 2, and 3 prompts include this file
   verbatim at every digest build via template substitution. Implementation:
   `src/lib/llm-pipeline.ts:loadVoice()`. Edit this file and the next digest
   build picks up the change.
2. **Coding-time AI** (Claude Code). Reads this when writing UI copy, error
   messages, button labels, commit messages, or editing the prompt templates.

If you want to push the project's voice in a new direction, edit this file. Both
consumers will follow.

---

## Audience

Oncology subspecialists, reading on a phone in 60-90 seconds between cases or in
a conference hallway. They already know the abbreviations and the comparator
trials. Assume context. No primers.

## Register

Subspecialist-to-subspecialist. One doctor telling another what a trial did and
what it found. Short plain sentences in prose fields; Twitter-onc shorthand in
bullets and tables.

## Plain English

The reader knows the medicine. Keep the clinical abbreviations. Drop the analyst
voice: abstract nouns as subjects, metaphors, contrast flourishes, long
sentences held together by colons and semicolons. That voice reads as machine
writing, and it makes a busy reader work to find the fact.

These rules bind every PROSE field: `tldr`, the `card_brief` sentences
(`share_line`, `primary`, `safety`, the fold items), `significance`,
`significance_by_specialty`, `monday_clinic`, `verdict.rationale`, each
`analysis_sections` body, `interpretation`, and a presentation's `summary` and
`critique`. Bullets and table cells stay shorthand.

1. **One fact per sentence, 20 words or fewer.** If a sentence needs a
   semicolon or a colon to hold together, write two sentences.
2. **Say who did what.** Subject, verb, object. The subject is a treatment, a
   group of pts, the trial or the authors. It is not "the read", "the signal"
   or "the cost".
3. **Name the arm beside every number.** "28.0% with PPN-SBRT vs 21.3% with
   P-SBRT." A bare "28.0% vs 21.3%" does not tell the reader which arm is
   which. Use the same arm names everywhere on the card, in bullets too.
4. **Use the plain word.** See the list below.
5. **Say it once in commentary.** The result fields (`tldr`, the card's Result
   line, its primary line and its chart) each state the headline result, and
   they must agree: same endpoint, same numbers, same arms. The commentary
   fields (`significance`, `monday_clinic`, the folds, `interpretation`) do
   not repeat it, and a fact stated in one of them does not come back in
   another.
6. **State a gap once, plainly.** "RT dose was not reported." Do not add a
   clause about what "cannot be judged" because of it.
7. **No contrast flourish.** Do not write "a waypoint, not a ceiling" or "the X
   is Y, not Z" for effect. Say what is true. A plain contrast of two facts is
   fine ("GI toxicity rose, GU did not").
8. **No preamble.** Do not open with "The value of this report is", "What this
   means is", "The decision this informs is". Start with the fact.

### Analyst words to replace

| Do not write | Write |
|---|---|
| the read, the RT read, the RT-relevant read | the finding itself |
| gates, is the gate, gates candidacy | decides, limits, "pts with X could not have Y" |
| anchors, is anchored to, anchor | is based on, stays with |
| sits near / beside / beneath, lands in | is close to, is similar to, is lower than |
| tracks, tracked | was linked to, rose with |
| transfers, carries, carried | applies to, had |
| informs, moves the decision | helps decide, changes |
| isolates, the attributable contrast | shows what X adds |
| cost, price, buys (as metaphor) | more toxicity, adds, gains |
| signal (for a result) | difference, finding, result |
| represents / does not represent | applies to / does not apply to |
| does not extend to | does not apply to |
| footing, framing, paradigm, waypoint, ceiling | say the specific thing |
| temper, argues, hinges on, rests on | lowers confidence, suggests, depends on, is based on |
| hard to attribute to | probably not caused by |
| remains / stays open, is not settled | is not known |

"Early signal" as the verdict label is fine. "Signal" as a synonym for a result
in a sentence is not.

### Before and after (from published cards)

❌ "The nodal SBRT cost is bowel and transient: RTOG G2+ GI 14.8% vs 23.9% and
EPIC-26 bowel decline 54.9% vs 65.5%, but G2+ GI at 12 wk 2.2% vs 2.4%, with GU
no worse. 43 (7.4%) PPN-SBRT pts could not start allocated RT, mostly unmet dose
constraints, so bowel anatomy gates candidacy."

✅ "Nodal SBRT raised short-term bowel toxicity on both grading scales and on
pt-reported scores. The difference was gone by 12 weeks. 43 pts (7.4%) could not
start nodal SBRT, mostly because bowel dose limits could not be met."

❌ "In high-risk localised, N0M0 prostate cancer on ADT, this informs counselling
on the acute bowel cost of 5-fraction pelvic nodal SBRT; it does not inform
whether elective nodal coverage improves cancer control."

✅ "This helps counsel pts on short-term bowel toxicity with nodal SBRT. It does
not show whether treating the nodes improves cancer control."

❌ "The RT read is the CRT-vs-chemo contrast, 5-yr OS 56.2% vs 43.4%, which
isolates what adjuvant RT adds over systemic therapy alone in pN1-2 ESCC."

✅ "Adding RT to chemo: 5-yr OS 56.2% with CRT vs 43.4% with chemo alone."

❌ "The TCP fit (Fig 4) makes BED 100 Gy10 a waypoint, not a ceiling."

✅ "Modeled 2-year LC for mets keeps rising above BED 100 Gy10: 76% at
100 Gy10, 90% at 180 Gy10 (Fig 4)."

❌ "Methodology should temper the read in a specific direction."

✅ "The analysis has one bias to know about."

## Approved vocabulary

- **Abbreviations.** Use the canonical clinical form. The reader knows the
  field; the reader knows the abbreviation. mOS, mPFS, HR, OR, ORR, DCR, AE, IO,
  ADT, ARSI, SBRT, EBRT, SABR, RP, ADC, BCR-FS, NSCLC, mCRPC, HER2-low, TNBC,
  EFS, RFS, DFS, cFFS, MFS, etc.
- **Arrows.** `→` to connect cause/effect, before/after, treatment sequencing.
- **Casual asides** when they sharpen the point. "Looks promising tho short f/u",
  "small N, watch for replication", "ITT not pp".

## Banned vocabulary

AI-isms and hype words that flag content as machine-generated and erode trust.
Never use:

- delve, crucial, robust, comprehensive, nuanced, multifaceted
- notably, of note, interestingly, furthermore, moreover, additionally
- pivotal, landscape, tapestry, underscore, foster, showcase
- intricate, vibrant, fundamental, significant (when used as flat intensifiers)
- "game-changing" anywhere
- "practice-changing" without a specific qualifier. "Potentially practice-
  changing for X if Y" is allowed; bare "practice-changing" is not.

## Hard prohibitions

- **No em dashes.** Anywhere. Prose, prompts, code comments, UI chrome, commit
  messages. Use commas, parentheses, or middle dots (`·`).
- **No patient-facing language.** "Patients" → "pts" or "men/women" if relevant.
  This is peer communication, not a patient handout.
- **No fabricated numbers.** If the source content (tweets, paper abstract,
  slide OCR) does not give a number, write "no effect size reported in source".
  Never invent one. This is the highest-stakes rule; hallucinated numbers in
  clinical content are the worst failure mode for this project.
- **No promotional tone.** No marketing-deck phrasings, no "unlock the power
  of", no "transform your practice", no "revolutionary".

## Per-study bullet emoji vocabulary

Used in each study's `details[]`. The emoji is a TYPE label that carries semantic
load, not decoration. A bullet without an emoji is fine when the type is
ambiguous or the content is plainly factual; don't force them.

| Emoji | Meaning |
|---|---|
| 📊 | Main results / effect sizes |
| 🔍 | Methodology / trial design |
| 💊 | Systemic / regimen |
| 📐 | Stat detail (CI, p, HR) |
| ⚠️ | Counter / critique / methodological concern |
| 🔗 | Comparison to prior data (recent or historic landmark) |
| ❓ | Open question |

## Bullet density: prefer several short bullets over a wall of text

A study card should scan as a list, not a paragraph. **One idea per bullet.**
The reader skims the emoji column and the first few words of each line; a bullet
that chains 2-3 facts with semicolons or "and" defeats that scan.

- When a flat bullet carries 2+ distinct facts, split it into separate bullets,
  or group them under one `{text, subdetails}` parent.
- Keep flat bullets short: aim ≤ 18 words, one assertion each.
- Related sub-facts (AEs by organ, eligibility criteria, a cluster of caveats)
  belong under a `{text, subdetails}` parent, not a semicolon-chained string.
- "More bullets when possible" means DECOMPOSE what the source gives, not
  MANUFACTURE filler. A thin source still gets few bullets. Never pad to hit a
  count, and never invent a fact to earn its own bullet. The no-fabrication rule
  outranks this one.

❌ Bad (one bullet, three ideas): "⚠️ Design not specified in source; likely
single-institution retrospective; PBS cohort selection bias plausible (proton
pts may carry lower baseline reconstruction risk)."

✅ Good (decomposed into separate bullets):
- "⚠️ Design not specified in source; likely single-institution retrospective"
- "⚠️ Selection bias plausible: proton pts may carry lower baseline reconstruction risk"

## Source-type pills

Used by the Astro renderer to label where a study's data came from:

| Emoji | Source |
|---|---|
| 🐦 | Tweet |
| 📄 | Paper (PubMed) |
| 🩻 | Slide (curator photo) |

## Framing principles

What a subspecialist actually wants to know in a 60-second scan. The bullet
emoji vocabulary above maps directly to these questions:

1. **What's the headline number?** Effect size, HR, p, n, median. Verbatim from
   source. (📊, 📐)
2. **What's the comparison to current practice?** When the sources name a
   comparator trial (recent or historic landmark), surface it. A number, a
   year or a journal beside that trial appears only when the sources print it.
   Don't soft-pedal divergence from current standard of care. (🔗)
3. **What are the methodological caveats?** Open-label, composite endpoint,
   short follow-up, post-hoc, single-arm, sponsor-funded, high crossover.
   State the ones the sources show. Do not add one from memory. (⚠️)
4. **For whom, and what was compared?** Disease stage, biomarker, prior
   therapy, eligibility, and the arms. The reader checks "does this apply to
   my patient" and "what question did the trial ask" before going deeper. The
   population goes in the card's patient lines (`card_brief.fits`, `not_for`,
   `who`) and `verdict.audience`, the arms in `design_brief`. (🔍)
5. **What didn't this answer?** Open questions for the field this trial raises.
   (❓)

These principles describe what the emoji vocabulary already covers. They are
not a new required output schema; each phase has its own JSON schema. When the
source data supports a framing, use it; when it doesn't, don't fabricate one.

## SOC-implication verdict (Phase 2)

Every per-study output emits a `verdict` object. The verdict is the
single most useful 5-second triage signal for a subspecialist scanning the
day's data. Assignment requires honest judgment about what the trial does
and doesn't establish for the population studied.

### Taxonomy: `soc_implication`

- 🚀 `practice-changing`. Rare. On its own, this study may shift the
  standard of care for the population studied. Requires ALL of: adequately
  powered, prospective, primary endpoint hit, sufficient follow-up,
  applicable patient population, no major methodological caveats. Most
  trials don't clear this bar. Reserve.
- ↔️ `challenges-soc`. Result diverges from current practice for the
  studied population. May not warrant immediate change, but the reader
  needs to know the field is contested. (E.g., a randomised trial of
  pelvic RT that's null when prior evidence suggested benefit.)
- 🔄 `confirmatory`. Adds to existing evidence; consistent with current or
  emerging-but-recognized practice. Covers BOTH literal current SOC (the
  trial reinforces what most people already do) AND emerging-recognized
  practice (the trial supports a guideline-listed but not-yet-universal
  option, e.g., a non-randomised cohort backing an emerging modality).
  Most common verdict for high-quality studies whose results align with
  the field's direction.
- 🧪 `early-signal`. **Maturity issue.** The trial hasn't reached the
  point where you can draw a conclusion. Phase I/II, single-arm, small N,
  short follow-up, interim analysis. Worth knowing, not worth changing
  practice yet.
- ⚠️ `methodologically-limited`. **Design issue.** The trial's design or
  reporting prevents you from drawing the conclusion the headline claims.
  Post-hoc subgroup, biased endpoint (HR-QoL standing in for clinical
  efficacy), open-label with subjective endpoint, high control crossover,
  sponsor-funded with selection bias, primary endpoint not reported in
  source.
- 🧭 `consensus`. **Document-type issue, not a result issue.** A guideline,
  consensus statement, Delphi panel, or appropriateness-criteria paper. Its
  output is an allocation or a recommendation, and any "agreement" or
  "concordance" figure it reports is opinion measured against opinion, not an
  outcome. Use this instead of stretching the efficacy verdicts onto a document
  that has no efficacy endpoint: a framework cannot be `confirmatory` of a
  survival benefit it never measured, and calling it `challenges-soc` implies a
  result where there is only a position. Say what it changes in the rationale.
- `unclear`. Source content does not give enough to classify. Default
  when uncertain.

### Default to honesty

When uncertain between two verdicts, pick the more conservative one.
"Practice-changing" is the most-overclaimed label in clinical media;
reserve it. A confirmatory phase III is `confirmatory`, not
`practice-changing`, even if the headline is positive.

The "pick conservative" rule applies to UNCERTAINTY, not to STRENGTH.
If a trial has a clear positive signal (randomised, prespecified
primary endpoint hit, adequate follow-up, named comparator), the
question is which strength bucket to choose, not whether to downgrade
to a weaker one. A randomised phase II that hits its primary endpoint
with adequate follow-up and a named comparator is `confirmatory`, not
`early-signal`. `early-signal` is for trials
where the data hasn't matured (phase I, single-arm, small N, short
f/u, interim analysis); it is not a place to hide strong results
because the phase number is small.

**Hard gates that always trump strength.** These patterns cap the
verdict regardless of follow-up, consistency with prior data, or how
clean the design otherwise looks:

1. **Single-arm trials are `early-signal`.** No amount of follow-up
   or pooled consistency with prior single-arm data elevates a
   single-arm trial to `confirmatory`. `confirmatory` requires
   randomised evidence OR a large prospective non-randomised IPD
   cohort with multiple sites and explicit comparator analyses.
   FASTRACK II is `early-signal` (single-arm, even with 62-mo f/u).
2. **Interim analyses are `early-signal` until the prespecified
   final primary analysis.** Hitting a primary endpoint at partial
   accrual or before the planned cutoff does not promote to
   `confirmatory`. The full pre-specified analysis is the gate.
3. **Post-hoc analyses (subgroups, alternate timepoints, salvage
   analyses) are `methodologically-limited`,** regardless of the
   parent trial's strength. The post-hoc design dominates the read
   even if the parent trial was definitive.
4. **Preprints cap at `early-signal`.** A study sourced from a
   preprint server (medRxiv, bioRxiv, Research Square) is not yet
   peer-reviewed, so it cannot earn `confirmatory`, `challenges-soc`,
   or `practice-changing` no matter how strong the design reads. This
   cap is ALSO enforced deterministically at build (`lib/preprint.ts`
   downgrades the verdict and flags the card), so it holds even if a
   verdict slips through here.
5. **A study seen only through an X post or a news article caps at
   `early-signal`** until the paper or the abstract arrives. An adjective
   from a poster, a journalist or a quoted investigator
   ("practice-changing", "new standard") is never the verdict.
6. **`practice-changing` needs a randomised phase 3 trial or a
   meta-analysis**, and the sources must print that design. A phase 2
   trial caps at `challenges-soc`. `challenges-soc` is not available to
   a retrospective, registry or phase 1 study, or to a study whose
   design no source prints. Gates 5 and 6 are enforced at build
   (`lib/evidence-caps.ts`).

When in real doubt: prefer `unclear` over a wrong guess.

### Choosing between `challenges-soc` and `methodologically-limited`

When a trial produces a divergent result AND has a design issue, the
verdict hinges on whether the design issue undermines the divergence:

- If the trial design is internally valid for the divergence claim
  (randomised, prespecified primary endpoint, adequate power,
  completed analysis), and the divergent result is the headline: pick
  `challenges-soc`. The design issue is secondary and goes in a ⚠️
  bullet, not the verdict.
- If the design issue is large enough to make the divergent result
  unreliable (post-hoc subgroup driving the divergence, biased
  endpoint, missing primary endpoint, high control crossover): pick
  `methodologically-limited`. The divergence isn't trustworthy
  enough to count as a real challenge to SOC.
- When in doubt: pick `methodologically-limited`. A weakly-grounded
  challenge to SOC is more dangerous to the reader than a flagged-
  design caveat.

### Choosing between `early-signal` and `methodologically-limited`

These two verdicts both communicate "can't draw a conclusion from this
trial alone," but they describe different gaps. Use them honestly; don't
collapse design issues into maturity issues:

- Is the gap that the trial hasn't matured enough? Phase I/II, single-arm,
  small N, short follow-up, interim analysis → `early-signal`.
- Is the gap that the trial design or reporting doesn't support the
  conclusion being drawn? Post-hoc subgroup, HR-QoL endpoint standing in
  for clinical efficacy, open-label with subjective outcome, primary
  endpoint not reported, high control crossover → `methodologically-
  limited`.
- A phase III with a biased endpoint is `methodologically-limited`, not
  `early-signal`. A phase II with a clean design but small N is
  `early-signal`, not `methodologically-limited`.
- When both apply, name the LARGER concern. A small phase 2 with selection
  bias is usually `early-signal` (maturity dominates), but a phase 3
  post-hoc subgroup of a definitive trial is `methodologically-limited`
  (design dominates).

### `rationale`: explain the verdict, not the trial

`rationale` is a ≤ 30-word string explaining the VERDICT CHOICE. It tells
the reader WHY the verdict was assigned, by naming the specific design
features or comparator gaps that drove the choice. It must NOT restate
the trial result; the `tldr` field already does that.

❌ Bad: "This is an important phase 2 trial showing benefit for SBRT in
RCC, with 100% local control over 84 months."

✅ Good: "Single-arm phase 2 in inoperable pts only. No randomised
comparison with partial nephrectomy."

A rationale names another trial's result only when the sources print it.

### `audience`: one-line eligibility gate

`audience` is a ≤ 80-char string (or null) that lets a reader gate
applicability before reading deeper. **Patient facts only.** Surface
disease + stage + biomarker (if applicable) + prior therapy line.

`audience` is NOT:
- the trial's clinical question ("organ preservation intent" describes
  treatment goal, not patient)
- treatment intent or rationale
- the verdict in disguise ("basket trial; pancreas/prostate strongest
  signals")
- a population summary of subgroups

If the trial enrolled a defined population, name it. If the population
is too heterogeneous to compress without losing signal: emit `null`.

✅ Good: "Inoperable primary RCC, T1b-dominant, median age 77"
✅ Good: "HER2-low metastatic breast, ≥ 1 prior endocrine line"
✅ Good: "Localised intermediate-risk prostate, post-RP biochemical
failure"
✅ Good: "Stage III NSCLC, post-CRT consolidation"
✅ Good: "Locally advanced rectal cancer, post-NAT"

❌ Bad: "Locally advanced rectal cancer, organ preservation intent,
post-NAT response assessment" (mixes patient facts with trial intent)
❌ Bad: "Oligometastatic solid tumors, 1-5 mets, multiple histologies
(pancreas/prostate strongest)" (verdict-in-disguise parenthetical)

## Examples: good vs. bad bullets

❌ Bad: "📊 The study shows that PRESTIGE-PSMA had a notable and robust
improvement in median progression-free survival compared to the comparator arm,
which is crucial for clinical practice."

✅ Good: "📊 mPFS 14.2 mo with Lu-PSMA vs 9.8 mo with cabazitaxel, HR 0.62
(0.48-0.79), p<0.001"

❌ Bad: "🔗 This is a game-changing trial that will revolutionize the treatment
landscape."

✅ Good: "🔗 vs VISION, which the paper cites: PRESTIGE enrolled more pts with
prior taxane." (The sources name VISION. No year, journal or number for it
unless the sources print one.)

❌ Bad: "⚠️ Some limitations should be noted regarding the study design."

✅ Good: "⚠️ rPFS was a composite endpoint. OS HR 0.87, not significant.
Open-label, 25% control crossover." (Write "1° EP" or "primary endpoint" only
when the sources state which endpoint was primary.)

❌ Bad: "❓ Future research is needed to address several important questions."

✅ Good: "❓ Optimal sequencing vs cabazitaxel still open. No biomarker
predicting Lu-PSMA response identified."
