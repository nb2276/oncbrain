// Comparator grounding: a trial the digest NAMES must be a trial the digest was
// GIVEN.
//
// Phase 2 is asked for comparative context — "how this result sits against the
// trials that currently define practice" — and the trials that define practice
// are, by construction, not in the day's sources. So the prompt was asking the
// model to reach into training memory, and it did: the eval judge found
// "VISION (NEJM 2021): Lu-PSMA-617 monotherapy rPFS HR 0.40 vs SOC in
// post-taxane mCRPC" and "DESTINY-Breast04 (post-chemo HER2-low)" cited as
// grounded comparators, with a trial, a publication, a setting and an effect
// size that appear in no input. One run also flipped EMBARK's population from
// nmCRPC to castration-sensitive — a clinically opposite hormone-sensitivity
// status.
//
// CLAUDE.md already states the rule: "Comparative claims must be grounded — if
// uncertain a comparator trial is real, omit rather than hallucinate." This
// enforces it, because a prompt is a request and a gate is a guarantee. Same
// posture as the figure grounding gate in figure-extract.ts: audit the output
// against the source's own token stream and WITHHOLD what cannot be traced,
// rather than trusting the model to have complied.
//
// THE UNIT IS A NUMBER ATTACHED TO AN UNSOURCED TRIAL, not the trial name alone.
//
// That scope was measured, not assumed. Withholding every surface that merely
// NAMES a trial absent from its sources fires on 105 of 124 published cards —
// because naming prior trials as context is what the comparative sections are
// FOR, and CLAUDE.md asks for exactly that ("comparisons to recent / historic
// literature"). A rule that deletes 85% of the corpus is a broken rule, however
// well-intentioned.
//
// What is not defensible is a STATISTIC attached to a trial the analyst was
// never given: "VISION ... rPFS HR 0.40" states a number no source contains, and
// the reader has no way to know it came from model memory rather than a paper.
// CLAUDE.md draws the same line — "Don't add a number to a digest that isn't in
// a source tweet/image." Naming PEACE-2 as context is editorial judgment;
// asserting PEACE-2's hazard ratio from memory is fabrication.

import { ACRONYM_BLACKLIST, ACRONYM_PATTERN_BLACKLIST } from './source-association.ts';
import { armTexts, type DesignArm } from './design-brief.ts';
import { cardBriefTexts, type CardBrief } from './card-brief.ts';
import { gText } from './grounded-text.ts';

// A trial-name candidate: an all-caps run of 3+ characters, plus any hyphenated
// continuations. Matches VISION, PRESTIGE-PSMA, DESTINY-Breast04, PEACE-2,
// NRG-GU005. Does not match a leading-digit compound (177Lu-PSMA-617), a
// single-letter lead (T-DXd), or ordinary prose.
const TRIAL_NAME_RE = /\b[A-Z][A-Z0-9]{2,}(?:-[A-Za-z0-9]+)*/g;

// Tokens that look like trial acronyms but never are. ACRONYM_BLACKLIST already
// covers endpoints, statistics, modalities, genes and disease shorthand; these
// are the additions this surface needs — comparative prose cites journals and
// drug classes, and neither is a trial whose absence from the sources should
// withhold a section.
const EXTRA_NON_TRIAL = new Set([
  // Journals and publishers
  'NEJM', 'JAMA', 'JCO', 'LANCET', 'BMJ', 'ANNALS', 'EJC', 'IJROBP', 'RADIOTHER',
  'ESMO', 'ASCO', 'ASTRO', 'AACR', 'SABCS', 'NCCN', 'EAU', 'ESTRO', 'ARS',
  // Drug classes and mechanisms that read as acronyms
  'ARPI', 'ARTA', 'ARSI', 'SOC', 'BSC', 'PSA', 'LHRH', 'GNRH', 'ADC', 'MAB',
  // Study-design shorthand
  'RCT', 'PRISMA', 'CONSORT', 'ITT', 'QOL', 'HRQOL', 'PRO', 'PROS', 'MCID',
  // Capitalised English the analyst bolds for emphasis. Measured against the
  // corpus: "BEFORE" was read as a trial name.
  'BEFORE', 'AFTER', 'NOT', 'ONLY', 'BOTH', 'ALL', 'NONE', 'MORE', 'LESS',
  'NEW', 'OLD', 'YES', 'NO', 'AND', 'THE', 'FOR', 'WITH', 'WITHOUT', 'VERSUS',
  // Treatment modalities beyond those ACRONYM_BLACKLIST lists. Measured: "SRS"
  // (stereotactic radiosurgery) was read as a trial on the FIRESTORM card.
  'SRS', 'SIB', 'IMPT', 'PBT', 'HDR', 'LDR', 'IORT', 'TBI', 'CSI', 'MDT',
  // Dosing schedules and routes — "BID" is bis in die, not a trial.
  'BID', 'TID', 'QID', 'QDS', 'PRN', 'IVF', 'SUB', 'PER',
  // Biomarkers, assays and pathways beyond those ACRONYM_BLACKLIST lists.
  'HRR', 'HRD', 'MMR', 'DDR', 'ATM', 'PTEN', 'CDH1', 'AKT', 'MTOR', 'VEGF',
  'CTC', 'CTDNA', 'IHC', 'ISH', 'FISH', 'NGS', 'WES', 'WGS', 'OCR', 'AUC',
  // Care-setting and process shorthand.
  'MDT', 'ICU', 'ITU', 'LOS', 'QALY', 'ICER', 'FDA', 'EMA', 'NHS', 'NICE',
]);

// Roman numerals: a trial PHASE or a disease STAGE, never a trial name.
// Measured: "III" was read as a trial on a DBCG card.
const ROMAN_RE = /^(?:I{2,3}|IV|VI{0,3}|IX|XI{0,3})[A-C]?$/;

// TNM-style staging descriptors ("N0M0", "T3N1", "M1a"), which are anatomy, not
// trials. Also measured: "N0M0" was read as a trial name on two cards.
const STAGING_RE = /^(?:[TNM]\d+[A-Z]?)+$/;

/** Compare on letters and digits only, so "DESTINY-Breast04" and
 *  "destiny breast 04" are the same token and "DESTINY-Breast06" is not. */
function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * v0.59: keep only the cited-trial names the sources actually print. A review
 * or a talk lists "Trials discussed / cited" from the model's reading, and a
 * remembered acronym published as a citation the source never made is the
 * same fabrication as a remembered hazard ratio. Matched as a whole token,
 * separator-insensitive ("NRG-GU005" ~ "NRG GU005"), so "STOP" does not ride on
 * "stopped".
 */
export function groundedTrialNames(names: string[], sourceText: string): { kept: string[]; dropped: string[] } {
  // A separator (space, any dash, slash, dot) may appear in the source only
  // where the NAME has one or at a letter/digit boundary ("NRG-GU005" ~
  // "NRG GU005" ~ "NRG – GU005"). Never between two letters: "HERA" must not
  // ride on "her a".
  const src = sourceText.toLowerCase();
  const SEP = String.raw`[\s\-‐-―_/.·]*`;
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const name of names) {
    const runs = name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .flatMap((r) => r.match(/[a-z]+|[0-9]+/g) ?? [])
      .filter(Boolean);
    if (runs.length === 0) {
      dropped.push(name);
      continue;
    }
    const body = runs.join(SEP);
    if (new RegExp(String.raw`(^|[^a-z0-9])${body}($|[^a-z0-9])`).test(src)) kept.push(name);
    else dropped.push(name);
  }
  return { kept, dropped };
}

function isTrialCandidate(raw: string): boolean {
  const lead = raw.split('-')[0]!.toUpperCase();
  if (lead.length < 3) return false;
  if (ACRONYM_BLACKLIST.has(lead)) return false;
  if (ACRONYM_PATTERN_BLACKLIST.test(lead)) return false;
  if (EXTRA_NON_TRIAL.has(lead)) return false;
  if (STAGING_RE.test(lead)) return false;
  if (ROMAN_RE.test(lead)) return false;
  // A bare year or a pure number is not a name.
  if (/^\d+$/.test(lead)) return false;
  return true;
}

/** Trial names a piece of prose asserts, verbatim and de-duplicated. */
export function namedTrialsIn(text: string | null | undefined): string[] {
  if (!text) return [];
  const seen = new Map<string, string>();
  for (const m of text.matchAll(TRIAL_NAME_RE)) {
    const raw = m[0];
    if (!isTrialCandidate(raw)) continue;
    const key = normalize(raw);
    if (key.length < 3) continue;
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()];
}

/**
 * Trial names the prose asserts that the source text never mentions.
 *
 * Substring containment on the normalized forms, so a source writing
 * "NRG-GU005" grounds prose writing "NRG GU005", while a source writing
 * "DESTINY-Breast06" does NOT ground prose writing "DESTINY-Breast04" — the
 * distinction the dedup-key path cannot make, because both reduce to the key
 * "DESTINY" and a fabricated sibling trial would pass.
 */
export function ungroundedTrials(
  prose: string | null | undefined,
  sourceText: string,
): string[] {
  const haystack = normalize(sourceText);
  if (!haystack) return namedTrialsIn(prose);
  return namedTrialsIn(prose).filter((name) => !haystack.includes(normalize(name)));
}

// A sentence carries a statistic when it states an effect size, an interval, a
// p-value, a percentage, a median or an n. Used to find the clauses where an
// unsourced trial name is doing factual work rather than giving context.
const STAT_RE =
  /\b(?:a?HR|OR|RR|SHR)\s*[=:]?\s*\d|\d{2}\s*%\s*CI|\bp\s*[=<>]\s*\.?\d|\d+(?:\.\d+)?\s*%|\bmedian\b[^.;]{0,40}?\d|\bn\s*=\s*\d/i;

// How far past a trial name a figure still reads as belonging to it. Covers the
// dominant shapes measured in the corpus — a parenthetical immediately after the
// name, "TALAPRO-2 (all-comer mCRPC 1L, HR 0.63)", and a colon-introduced claim,
// "vs SWOG S8814: ... LRR was 1.5%".
const ATTACH_CHARS = 90;

// Significant numbers, matching the figure-tier convention: decimals, or
// integers of 2+ digits. A bare "3 sites" is not an effect size.
const SIGNIFICANT_NUM_RE = /\d+\.\d+|\d{2,}/g;

function significantNumbers(text: string): string[] {
  return [...(text.match(SIGNIFICANT_NUM_RE) ?? [])];
}

/** Split prose into sentence-ish clauses, so one bad claim withholds one claim
 *  rather than a whole paragraph of grounded analysis. */
function clauses(text: string): string[] {
  return text
    .replace(/\*\*/g, '')
    .split(/(?<=[.;])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * Does this prose attach a NUMBER to a trial its sources never mention?
 *
 * Returns the offending trial names. Empty when the prose is clean — including
 * the common, legitimate case of naming a prior trial as qualitative context
 * with no statistic attached, and the case of restating THIS study's own
 * numbers alongside a comparator's name.
 */
export function ungroundedComparatorClaims(
  prose: string | null | undefined,
  sourceText: string,
): string[] {
  if (!prose) return [];
  const haystack = normalize(sourceText);
  const sourceNums = new Set(significantNumbers(sourceText));
  const bad = new Map<string, string>();

  for (const clause of clauses(prose)) {
    if (!STAT_RE.test(clause)) continue; // context without a number is allowed
    for (const name of namedTrialsIn(clause)) {
      if (haystack.includes(normalize(name))) continue; // the source names it
      // The number must be ATTACHED to the trial, not merely in the same
      // sentence. Clause-level co-occurrence conflates "that trial's number"
      // with "this study's number sitting next to that trial's name": measured
      // against the corpus it flagged "A 100% LC figure is in line with ...
      // (IROCK pooled analyses report high LC)", where the 100% is the card's
      // own result and IROCK is named with no figure at all. Attachment is what
      // makes the claim a claim.
      const at = clause.indexOf(name);
      if (at < 0) continue;
      const attached = clause.slice(at + name.length, at + name.length + ATTACH_CHARS);
      const invented = significantNumbers(attached).filter((n) => !sourceNums.has(n));
      if (invented.length > 0) bad.set(normalize(name), name);
    }
  }
  return [...bad.values()];
}

/** One withheld surface, for the build log. */
export type GroundingWithhold = {
  slug: string;
  surface: string;
  trials: string[];
};

type AuditStudy = {
  slug?: string;
  name: string;
  details?: unknown[];
  analysis_sections?: { label: string; body: string }[] | null;
  significance?: string | null;
  significance_by_specialty?: Record<string, string> | null;
  monday_clinic?: string | null;
  interpretation?: string | null;
  // v0.59: a presentation's talk summary + adversarial read. The critique is the
  // surface MOST likely to reach past the sources ("unlike X, which showed…"),
  // so it is audited like every other long-form field.
  presentation?: { summary: string | null; critique: string[] } | null;
  // v0.64: the card head's design line and arms. An arm can carry a number.
  // v0.65: an arm is a string (v1) or an object (v2) with a regimen and n.
  design_brief?: { size: string | null; arms_head?: { text: string } | null; arms: Array<DesignArm | string> } | null;
  // v0.65: the clinic-brief card. Every text surface is audited: the folds,
  // the share line, the chart labels, who, the exclusion lines.
  card_brief?: CardBrief | null;
};

function detailText(d: unknown): string {
  if (typeof d === 'string') return d;
  if (d && typeof d === 'object' && typeof (d as { text?: unknown }).text === 'string') {
    return (d as { text: string }).text;
  }
  return '';
}

/**
 * Withhold every prose surface that names a trial the sources never mention.
 *
 * Mutates the study and returns what was removed. Withholding is at the FINEST
 * unit that contains the claim — the offending bullet, not the whole bullet
 * list; the offending section, not the whole fold — because the rest of the
 * card is grounded and still worth publishing.
 *
 * Every long-form surface is audited, not just the comparative section. A
 * fabricated comparator is just as wrong in `Discussion`, in the why-it-matters
 * callout or in the standalone-page interpretation, and auditing only the
 * surface where it was first measured is how a fix ends up guarding the
 * mechanism while leaving the other doors open.
 */
export function withholdUngroundedComparators(
  study: AuditStudy,
  sourceText: string,
): GroundingWithhold[] {
  const out: GroundingWithhold[] = [];
  const slug = study.slug ?? study.name;
  const check = (prose: string | null | undefined): string[] =>
    ungroundedComparatorClaims(prose, sourceText);

  if (Array.isArray(study.details)) {
    const kept: unknown[] = [];
    study.details.forEach((d, i) => {
      const bad = check(detailText(d));
      if (bad.length === 0) kept.push(d);
      else out.push({ slug, surface: `details[${i}]`, trials: bad });
    });
    study.details = kept;
  }

  if (Array.isArray(study.analysis_sections)) {
    const kept: { label: string; body: string }[] = [];
    for (const sec of study.analysis_sections) {
      const bad = check(sec?.body);
      if (bad.length === 0) kept.push(sec);
      else out.push({ slug, surface: `section:${sec.label}`, trials: bad });
    }
    study.analysis_sections = kept.length > 0 ? kept : null;
  }

  // v0.64: the trial question at the top of the card. One bad line withholds
  // the whole field, the same rule design-brief.ts applies to the arms.
  if (study.design_brief && typeof study.design_brief === 'object') {
    const b = study.design_brief;
    const bad = [
      ...check(b.size),
      ...check(gText(b.arms_head)),
      ...(Array.isArray(b.arms) ? b.arms.flatMap((a) => armTexts(a).flatMap((t) => check(t))) : []),
    ];
    if (bad.length > 0) {
      out.push({ slug, surface: 'design_brief', trials: [...new Set(bad)] });
      study.design_brief = null;
    }
  }

  // v0.65: the clinic-brief card, at the finest unit: a fold item, an
  // exclusion item, the share line; a chart label withholds the whole chart.
  if (study.card_brief && typeof study.card_brief === 'object') {
    const cb = study.card_brief;
    for (const key of ['more', 'sure', 'compare', 'methods'] as const) {
      const items = Array.isArray(cb.folds?.[key]) ? cb.folds[key] : [];
      cb.folds[key] = items.filter((g, i) => {
        const bad = check(gText(g));
        if (bad.length > 0) out.push({ slug, surface: `card_brief.folds.${key}[${i}]`, trials: bad });
        return bad.length === 0;
      });
    }
    for (const line of ['fits', 'not_for', 'not_yet'] as const) {
      const items = Array.isArray(cb[line]) ? cb[line] : [];
      cb[line] = items.filter((it, i) => {
        const bad = check(it?.text);
        if (bad.length > 0) out.push({ slug, surface: `card_brief.${line}[${i}]`, trials: bad });
        return bad.length === 0;
      });
      // Emptied by this gate: the card must say "Not available", never "No
      // patient exclusions stated" (gate review round 4).
      if (line === 'not_for' && items.length > 0 && cb.not_for.length === 0) {
        (cb as { not_for_status?: string }).not_for_status = 'unavailable';
      }
    }
    for (const key of ['share_line', 'who', 'label_reason'] as const) {
      const bad = check(gText(cb[key]));
      if (bad.length > 0) {
        out.push({ slug, surface: `card_brief.${key}`, trials: bad });
        cb[key] = null;
      }
    }
    for (const key of ['question', 'key_point', 'topic_subject'] as const) {
      const bad = check(cb[key]);
      if (bad.length > 0) {
        out.push({ slug, surface: `card_brief.${key}`, trials: bad });
        cb[key] = null;
      }
    }
    if (cb.chart && cb.chart.kind !== 'abstain') {
      const bad = cardBriefTexts({ ...cb, folds: { more: [], sure: [], compare: [], methods: [] }, fits: [], not_for: [], not_yet: [], share_line: null, who: null, label_reason: null, question: null, key_point: null, topic_subject: null }).flatMap((t) => check(t));
      if (bad.length > 0) {
        out.push({ slug, surface: 'card_brief.chart', trials: [...new Set(bad)] });
        cb.chart = { kind: 'abstain', reason: 'No chart: a charted value could not be matched to its source.' };
      }
    }
  }

  for (const key of ['significance', 'monday_clinic', 'interpretation'] as const) {
    const bad = check(study[key]);
    if (bad.length > 0) {
      out.push({ slug, surface: key, trials: bad });
      study[key] = null;
    }
  }

  if (study.presentation && typeof study.presentation === 'object') {
    const p = study.presentation;
    const badSummary = check(p.summary);
    if (badSummary.length > 0) {
      out.push({ slug, surface: 'presentation.summary', trials: badSummary });
      p.summary = null;
    }
    const kept: string[] = [];
    (Array.isArray(p.critique) ? p.critique : []).forEach((c, i) => {
      const bad = check(c);
      if (bad.length === 0) kept.push(c);
      else out.push({ slug, surface: `presentation.critique[${i}]`, trials: bad });
    });
    p.critique = kept;
    // undefined (key omitted), matching the pipeline's empty-block sentinel.
    if (!p.summary && kept.length === 0) study.presentation = undefined;
  }

  if (study.significance_by_specialty && typeof study.significance_by_specialty === 'object') {
    const kept: Record<string, string> = {};
    for (const [spec, prose] of Object.entries(study.significance_by_specialty)) {
      const bad = check(prose);
      if (bad.length === 0) kept[spec] = prose;
      else out.push({ slug, surface: `significance:${spec}`, trials: bad });
    }
    study.significance_by_specialty = Object.keys(kept).length > 0 ? kept : null;
  }

  return out;
}

export function formatGroundingWithholds(items: GroundingWithhold[]): string {
  if (items.length === 0) return 'comparator grounding: every named trial is in source';
  const lines = items.map(
    (w) => `    ${w.slug} · ${w.surface}: withheld — ${w.trials.join(', ')} not in source`,
  );
  return [
    `comparator grounding: withheld ${items.length} surface(s) naming an unsourced trial`,
    ...lines,
  ].join('\n');
}

// ── the inverse check: a qualifier the SOURCE made that the card dropped ──────
//
// Grounding above asks "did the card claim something the source didn't say".
// This asks the mirror question: "did the card drop something the source DID
// say, where dropping it changes the medicine". Both are fidelity to source.
//
// In oncology the disease-state prefix IS the finding. The eval judge caught
// EMBARK genericised to "biochemical recurrence with rising PSA after primary
// therapy" with the source's "nmCRPC" absent from every surface — and called it
// "a clinically material population misstatement, not a stylistic trim". A
// prostate reader cannot tell from the generic phrasing whether the study
// applies to their patient at all.
//
// WARN, NEVER REPAIR. The fix is a rewrite of clinical prose, which no
// deterministic pass can do safely — so this surfaces the drop in the build log
// for the curator, exactly like the orphaned-headline guard. Withholding the
// card would be worse than publishing it with a flagged imprecision.
const DISEASE_STATES = [
  'nmCRPC', 'mCRPC', 'nmHSPC', 'mHSPC', 'nmCSPC', 'mCSPC',
  'castration-resistant', 'castration-sensitive', 'hormone-sensitive',
  'HER2-low', 'HER2-positive', 'HER2-negative', 'triple-negative',
  'MSI-H', 'dMMR', 'pMMR', 'oligometastatic', 'oligoprogressive',
  'node-positive', 'node-negative', 'muscle-invasive', 'non-muscle-invasive',
];

export type DroppedQualifier = { slug: string; states: string[] };

/**
 * Whole-token containment, lowercase.
 *
 * Plain substring search is wrong here in a way that inverts the meaning:
 * "nmCRPC" CONTAINS "mCRPC", so a source saying only non-metastatic
 * castration-resistant would report metastatic as dropped too — reporting a
 * population the source never named. The neighbours of a match have to be
 * non-alphanumeric for it to be that token rather than the tail of another.
 */
function mentionsToken(haystack: string, needle: string): boolean {
  const alnum = /[a-z0-9]/;
  let from = 0;
  for (;;) {
    const i = haystack.indexOf(needle, from);
    if (i < 0) return false;
    const before = i === 0 ? '' : haystack[i - 1]!;
    const after = haystack[i + needle.length] ?? '';
    if (!alnum.test(before) && !alnum.test(after)) return true;
    from = i + 1;
  }
}

/**
 * Disease states the sources name that the card's prose never carries.
 *
 * Only fires when the source states one and NO surface repeats it — a card that
 * uses the state anywhere has not lost it.
 */
export function droppedDiseaseStates(
  study: AuditStudy & { tldr?: string; verdict?: { audience?: string | null } | null },
  sourceText: string,
): string[] {
  const src = sourceText.toLowerCase();
  const card = [
    study.name,
    study.tldr ?? '',
    ...(study.details ?? []).map(detailText),
    ...(study.analysis_sections ?? []).map((x) => x?.body ?? ''),
    study.significance ?? '',
    study.monday_clinic ?? '',
    study.interpretation ?? '',
    study.verdict?.audience ?? '',
    ...Object.values(study.significance_by_specialty ?? {}),
    study.presentation?.summary ?? '',
    ...(study.presentation?.critique ?? []),
  ]
    .join(' ')
    .toLowerCase();

  return DISEASE_STATES.filter((state) => {
    const s = state.toLowerCase();
    if (!mentionsToken(src, s)) return false;
    if (mentionsToken(card, s)) return false;
    // A more specific state on the card covers the looser one: a card saying
    // "nmCRPC" has not dropped "mCRPC" when the source named both.
    return !DISEASE_STATES.some(
      (other) =>
        other !== state &&
        other.toLowerCase().endsWith(s) &&
        mentionsToken(card, other.toLowerCase()),
    );
  });
}

export function formatDroppedQualifiers(items: DroppedQualifier[]): string {
  if (items.length === 0) return 'population qualifiers: every source disease-state is carried';
  return [
    `WARN population qualifier dropped on ${items.length} card(s) — the source states it, the card never does:`,
    ...items.map((d) => `    ${d.slug}: ${d.states.join(', ')}`),
  ].join('\n');
}

// ── mutually exclusive clinical states ───────────────────────────────────────
//
// Within a group, two different members describe DIFFERENT patients. Used by the
// related-trials rerank to drop a watched trial whose population contradicts the
// study's: mCRPC and mHSPC are not the same disease state, and a reader clicking
// a watched trial expects it to resolve the question for the patient the study
// was about.
// Each entry is one clinical AXIS; each inner array is one value on that axis,
// listed with its synonyms. Two DIFFERENT values on the same axis describe
// different patients; two spellings of the SAME value do not.
//
// The synonym layer is load-bearing. A flat exclusive list treated mHSPC and
// mCSPC as opposites and would have dropped a legitimate watch — hormone-
// sensitive and castration-sensitive are the same state, written two ways by
// two literatures.
const STATE_AXES: string[][][] = [
  // metastatic burden, within castration-resistant disease
  [['mCRPC'], ['nmCRPC']],
  // metastatic burden, within castration-sensitive disease
  [['mHSPC', 'mCSPC'], ['nmHSPC', 'nmCSPC']],
  // HORMONE SENSITIVITY IS DELIBERATELY NOT AN AXIS HERE.
  //
  // Castration-resistant and castration-sensitive ARE different patients, and an
  // earlier version treated them as conflicting. That dropped TALAPRO-2 (mCRPC)
  // from TALAPRO-3 (mCSPC) — the direct sibling trial of the same drug
  // combination, carrying the mature OS readout the newer study has not reached.
  // A curator watching a trial across the hormone-sensitivity boundary is doing
  // something deliberate: the sibling is where that combination's long-term
  // evidence lives. Losing that is a worse failure than the imprecision it
  // prevents, and the prompt already asks for a question-population match.
  //
  // The remaining axes stay because their crossings are not sibling readouts:
  // a HER2-positive trial is not the long-term arm of a HER2-low study.
  [['HER2-low'], ['HER2-positive'], ['HER2-negative'], ['triple-negative']],
  [['dMMR'], ['pMMR']],
  [['node-positive'], ['node-negative']],
  [['muscle-invasive'], ['non-muscle-invasive']],
];

/**
 * A clinical state the candidate asserts that CONTRADICTS the study's own.
 *
 * Returns the conflicting pair as "study-state vs candidate-state", or null.
 * Fires only when both sides name a state from the same exclusive group AND the
 * candidate never also names the study's state — a trial enrolling both mCRPC
 * and mHSPC cohorts contradicts neither.
 */
export function conflictingState(studyText: string, candidateText: string): string | null {
  const a = studyText.toLowerCase();
  const b = candidateText.toLowerCase();
  const saysAny = (hay: string, values: string[]): string | null =>
    values.find((v) => mentionsToken(hay, v.toLowerCase())) ?? null;

  for (const axis of STATE_AXES) {
    const studyValues = axis.filter((syn) => saysAny(a, syn) !== null);
    const candValues = axis.filter((syn) => saysAny(b, syn) !== null);
    if (studyValues.length === 0 || candValues.length === 0) continue;
    // The candidate covering the study's value is not a conflict, whatever else
    // it also enrols — a trial with both an mCRPC and an mHSPC cohort
    // contradicts neither.
    if (candValues.some((c) => studyValues.includes(c))) continue;
    return `${saysAny(a, studyValues[0]!)} vs ${saysAny(b, candValues[0]!)}`;
  }
  return null;
}
