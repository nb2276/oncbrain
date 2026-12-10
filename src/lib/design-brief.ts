// v0.64: the trial question at the top of the card.
//
// A card said which patients a study enrolled ("For ...") but not what was
// compared. PACE-NODES rested at its population, an immature endpoint and a
// toxicity percentage; the two arms (prostate SBRT with or without pelvic nodal
// SBRT) sat four sections down in the fold. The comparison is the question the
// trial asked, and a reader needs it as early as the population.
//
// `design_brief` carries two short facts for the resting layer:
//   - `size`: how big the study is, numbers only ("N=1166, 47 hospitals").
//   - `arms`: what was compared, one string per arm. One entry for a
//             single-arm or non-comparative study (what was tested or
//             studied); two to four for a comparison.
// The card's Design row is the study-type TAG (`methodology`: "Phase 3 RCT",
// "Retrospective" ...) followed by `size`.
//
// WHY THE MODEL WRITES NO DESIGN WORDS HERE. The first version let the model
// write a free design line ("Phase 3 open-label RCT") and tried to ground its
// design words in the source. Five review rounds each broke the previous
// attempt: "nonrandomized" contains "randomized"; Lancet prints "Randomisation
// and masking" on open-label trials; "a randomised trial is warranted"; a
// negation before or after the word; a sentence about another trial; "Ph 3";
// a line break; "prospectively maintained database"; "randomly selected
// charts". Deciding from text whether a sentence affirms a design for THIS
// study is not a regex problem. So the design label comes from the closed
// `methodology` enum the card already shows as a tag, and the two free fields
// are restricted to what a deterministic check can verify:
//   - `size` may contain only numbers and a short list of counting words;
//     every number must be a source number.
//   - an arm's numbers must be source numbers, and an arm may not carry a
//     design word at all, except "placebo" / "sham" when the source states an
//     assignment to it ("to placebo", "versus sham").
// A failed arm withholds EVERY arm: half a comparison reads as a single-arm
// study, which is a misstatement, where no arms line is only a gap.

import { armFailure as meaningArmFailureRaw, unitFailure as meaningUnitFailure } from './meaning-gate.ts';
import { getTagDefinition } from './tags.ts';
import { gFailure, gText, normText, numbersIn, parseG, stripG, type G, type GroundCtx } from './grounded-text.ts';

// v0.65: design_brief v2. An arm is an object: its name EXACTLY as the source
// prints it (the same string the chart and the share line use), source
// abbreviations that bind to it, its regimen and its n, each grounded in a
// verbatim quote (grounded-text.ts). v1 artifacts carry `arms: string[]`; the
// reader turns each string into an arm with only a name, so a v1 card renders
// exactly as before.
export type ArmNLabel = 'analysed' | 'randomised' | 'men' | 'women' | 'patients' | 'lesions';
export type DesignArm = {
  name: string;
  aliases?: string[];
  regimen: G | null;
  n: G | null;
  n_label: ArmNLabel | null;
};

export type DesignBrief = {
  size: string | null;
  /** v0.65: "583 randomised to each" | "model fit". Null on v1. */
  arms_head?: G | null;
  arms: DesignArm[];
};

/** A brief as stored: v1 string arms and v2 object arms both allowed. */
export type DesignBriefLike = { size: string | null; arms_head?: G | null; arms: Array<DesignArm | string> };

/** Every arm as an object (a v1 string becomes a name-only arm). */
export function normalizeArms(arms: Array<DesignArm | string> | null | undefined): DesignArm[] {
  return (Array.isArray(arms) ? arms : [])
    .map((a) => (typeof a === 'string' ? { name: a, regimen: null, n: null, n_label: null } : a))
    .filter((a): a is DesignArm => Boolean(a && typeof a.name === 'string' && a.name.trim()));
}

const N_LABELS = new Set<ArmNLabel>(['analysed', 'randomised', 'men', 'women', 'patients', 'lesions']);

/** A v1 arm string (kept a string) or a v2 arm object. Null when malformed. */
function parseArm(entry: unknown): DesignArm | string | null {
  if (typeof entry === 'string') return cleanLine(entry, ARM_MAX_CHARS);
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const o = entry as Record<string, unknown>;
  const name = cleanLine(o.name, ARM_MAX_CHARS);
  if (!name) return null;
  const arm: DesignArm = {
    name,
    regimen: o.regimen === null || o.regimen === undefined ? null : parseG(o.regimen, ARM_MAX_CHARS),
    n: o.n === null || o.n === undefined ? null : parseG(typeof o.n === 'number' ? String(o.n) : o.n, 40),
    n_label: typeof o.n_label === 'string' && N_LABELS.has(o.n_label as ArmNLabel) ? (o.n_label as ArmNLabel) : null,
  };
  if (Array.isArray(o.aliases)) {
    const aliases = o.aliases
      .filter((a): a is string => typeof a === 'string' && a.trim().length > 0 && a.trim().length <= 40)
      .map((a) => a.trim())
      .slice(0, 4);
    if (aliases.length > 0) arm.aliases = aliases;
  }
  return arm;
}

/** The arm as one line of text: name, regimen, n. What v1 called an arm. */
export function armLine(arm: DesignArm | string): string {
  if (typeof arm === 'string') return arm;
  const parts = [arm.name, arm.regimen ? gText(arm.regimen) : ''].filter(Boolean);
  const n = arm.n ? gText(arm.n) : '';
  return [parts.join(' '), n ? `n=${n}${arm.n_label ? ` ${arm.n_label}` : ''}` : ''].filter(Boolean).join(' · ');
}

/** Every text surface of an arm (name, aliases, regimen, n), for scans. */
export function armTexts(arm: DesignArm | string): string[] {
  if (typeof arm === 'string') return [arm];
  return [arm.name, ...(arm.aliases ?? []), gText(arm.regimen), gText(arm.n)].filter(Boolean);
}

const SIZE_MAX_CHARS = 60;
const ARM_MAX_CHARS = 110;
const MAX_ARMS = 4;

function cleanLine(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || text.length > max) return null;
  return text;
}

/** Shape guard. Null when neither field survives. Accepts v1 and v2 arms and
 *  keeps each in its own shape, so a v1 artifact is unchanged. */
export function parseDesignBrief(raw: unknown): DesignBriefLike | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const size = cleanLine(o.size, SIZE_MAX_CHARS);
  const head = o.arms_head === null || o.arms_head === undefined ? null : parseG(o.arms_head, 60);
  const arms: Array<DesignArm | string> = [];
  if (Array.isArray(o.arms)) {
    const seen = new Set<string>();
    for (const entry of o.arms) {
      const arm = parseArm(entry);
      // One oversize or malformed arm makes the whole list unreliable: the
      // model either pasted a sentence or mis-shaped the field.
      if (!arm) return size ? { size, arms: [] } : null;
      const key = (typeof arm === 'string' ? arm : arm.name).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      arms.push(arm);
    }
    if (arms.length > MAX_ARMS) return size ? { size, arms: [] } : null;
  }
  if (!size && arms.length === 0) return null;
  const out: DesignBriefLike = { size, arms };
  if (head && arms.length > 0) out.arms_head = head;
  return out;
}

/** Lowercase, unicode hyphens to "-", PDF ligatures expanded, spaces collapsed. */
function norm(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[‐-―−]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const SPELLED = new Map<string, number>([
  ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9],
  ['ten', 10], ['eleven', 11], ['twelve', 12], ['thirteen', 13], ['fourteen', 14], ['fifteen', 15], ['sixteen', 16],
  ['seventeen', 17], ['eighteen', 18], ['nineteen', 19], ['twenty', 20], ['thirty', 30], ['forty', 40], ['fifty', 50],
  ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90], ['hundred', 100],
]);

const SPELLED_PHRASE =
  /\b(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(?:one|two|three|four|five|six|seven|eight|nine)|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/g;

/** "thirty-four" → "34", "five" → "5", so the number check sees the value. */
export function spelledToDigits(text: string): string {
  return text.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/gi, (_m, t: string, u: string) =>
    String((SPELLED.get(t.toLowerCase()) ?? 0) + (SPELLED.get(u.toLowerCase()) ?? 0)),
  ).replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/gi, (w) =>
    String(SPELLED.get(w.toLowerCase())),
  );
}

// The only words `size` may use. Everything else (a design word, an adjective,
// a result) makes the size line fail. Numbers are checked separately.
const SIZE_WORDS = new Set([
  'n', 'pt', 'patient', 'pts', 'patients', 'participants', 'rct', 'rcts', 'men', 'women', 'children', 'adults', 'people',
  'centre', 'centres', 'center', 'centers', 'hospital', 'hospitals', 'site', 'sites',
  'institution', 'institutions', 'country', 'countries', 'series', 'studies', 'trials',
  'cohorts', 'lesions', 'tumours', 'tumors', 'metastases', 'mets', 'experts', 'panellists',
  'panelists', 'papers', 'datasets', 'questions', 'rounds', 'plans',
  'median', 'follow-up', 'followup', 'f/u', 'mo', 'months', 'yr', 'yrs', 'years', 'wk', 'weeks',
  'of', 'in', 'and', 'at', 'from', 'per', 'arm', 'each', 'total', 'evaluable', 'analysed', 'analyzed',
  // Counted things the holdout build wrote (2026-12-08).
  'cases', 'reports', 'publications', 'articles', 'targets', 'records', 'treatments', 'courses', 'fractions',
  'published', 'unique', 'overlapping', 'included', 'reviewed', 'eligible', 'endpoint', 'endpoints',
  // Printed approximations ("more than 300 cases"); the number itself is still checked.
  'more', 'than', 'over', 'about', 'approximately', 'nearly', 'up', 'to', 'fewer', 'less', 'under', 'at', 'least',
  // Spelled numbers; a spelled number is still a number the source must print,
  // so groundDesignBrief checks it through spelledToDigits.
  ...SPELLED.keys(),
]);

/** The first word in `size` that is not a counting word, or null. */
export function unexpectedSizeWord(size: string): string | null {
  const words = norm(size)
    .replace(/[0-9][0-9.,]*/g, ' ')
    .replace(/[=:;·,()<>≥≤~%+]/g, ' ')
    .replace(/\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(?:one|two|three|four|five|six|seven|eight|nine)\b/g, ' ')
    .split(' ')
    .map((w) => w.replace(/^[-.]+|[-.]+$/g, ''))
    .filter(Boolean);
  for (const w of words) if (!SIZE_WORDS.has(w)) return w;
  return null;
}

// Design words an arm may not carry. Placebo and sham are arms in their own
// right, so they are allowed when the source states an assignment to them.
const ARM_DESIGN_WORDS =
  /randomi[sz]|\brandom(?:ly)?\b|\brcts?\b|blind|mask(?:ed|ing)?\b|open-?label|\bphase\b|\bph\.? ?[0-9ivx]|retrospective|prospective|single-?arm|inferiority|superiority|equivalence|cross-?over|factorial|cluster|controlled|cohort|registry|meta-?analys|pooled|propensity|matched/;
const PLACEBO_OR_SHAM = /\b(placebo|sham)\b/g;
const ASSIGNED_TO = (w: string) =>
  new RegExp(
    `\\b(?:to|or|versus|vs\\.?|plus|with|and|receive[sd]?|matching|matched)\\s+(?:an?\\s+|the\\s+)?(?:matching\\s+|matched\\s+|oral\\s+|daily\\s+)?${w}\\b`,
  );

// A denial anywhere earlier in the same sentence voids the assignment:
// "Treatment was not compared with placebo" (Codex review).
const CLAUSE_DENIAL = /\b(?:not|no|without|never|neither|nor|rather than|instead of|none)\b/;

/** Does the source affirm, in an undenied sentence, that pts were assigned to `w`? */
function affirmsAssignment(w: string, src: string): boolean {
  for (const m of src.matchAll(new RegExp(ASSIGNED_TO(w).source, 'g'))) {
    const sentenceStart = Math.max(src.lastIndexOf('.', m.index!), src.lastIndexOf(';', m.index!)) + 1;
    if (!CLAUSE_DENIAL.test(src.slice(sentenceStart, m.index! + m[0].length))) return true;
  }
  return false;
}

/** The first design word in an arm the source does not license, or null. */
export function unlicensedArmWord(arm: string, source: string): string | null {
  const a = norm(arm);
  const d = ARM_DESIGN_WORDS.exec(a);
  if (d) return d[0];
  const src = norm(source);
  for (const m of a.matchAll(PLACEBO_OR_SHAM)) {
    if (!affirmsAssignment(m[1]!, src)) return m[1]!;
  }
  return null;
}

export type DesignBriefGrounding = { brief: DesignBriefLike | null; notes: string[] };

const RANDOMISED = /\brandomi[sz]ed\b/i;
// "randomly assigned", "were randomised": affirmed in the quote itself, with no
// denial before it ("were not randomly assigned").
const QUOTE_RANDOM = /\b(?:random(?:ly)?|randomi[sz](?:ed|ation))\b/i;
const QUOTE_DENIAL = /\b(?:not|no|non|without|never)\b[^.;]*\b(?:random(?:ly)?|randomi[sz](?:ed|ation))\b|\bnon-?random/i;

/**
 * The first reason a v2 arm fails, or null. `numberCheck` is the token-level
 * source verifier the tables use; quotes go through gFailure.
 */
function armFailure(arm: DesignArm, numberCheck: (t: string) => string | null, sourceText: string, ctx: GroundCtx | null): string | null {
  for (const t of [arm.name, ...(arm.aliases ?? [])]) {
    const bad = numberCheck(t);
    if (bad !== null) return `"${bad}" not in source`;
    const word = unlicensedArmWord(t, sourceText);
    if (word !== null) return `design word "${word}" in an arm`;
  }
  if (arm.regimen) {
    const word = unlicensedArmWord(arm.regimen.text, sourceText);
    if (word !== null) return `design word "${word}" in an arm`;
    const why = ctx ? gFailure(arm.regimen, ctx) : numberCheck(arm.regimen.text);
    if (why !== null) return `regimen: ${why}`;
  }
  if (arm.n) {
    if (!/^\s*\d[\d,]*\s*$/.test(arm.n.text)) return `n "${arm.n.text}" is not a count`;
    const why = ctx ? gFailure(arm.n, ctx) : numberCheck(arm.n.text);
    if (why !== null) return `n: ${why}`;
  }
  return null;
}

/**
 * Ground a parsed brief. `numberCheck` returns the first number in a string
 * that the sources do not carry (null when every number verifies);
 * `sourceText` is the sources as one string. `ctx` (v0.65) enables the quote
 * rule for v2 arms; without it a v2 arm falls back to the token check.
 */
export function groundDesignBrief(
  brief: DesignBriefLike | null | undefined,
  numberCheck: (text: string) => string | null,
  sourceText: string,
  ctx: GroundCtx | null = null,
): DesignBriefGrounding {
  if (!brief) return { brief: null, notes: [] };
  const notes: string[] = [];
  let size = brief.size;
  if (size) {
    const word = unexpectedSizeWord(size);
    // Digits go through the number check. A spelled count ("thirty-four
    // studies") must be printed in the source either as the same words or as
    // its digits.
    let bad = word === null ? numberCheck(size) : null;
    if (word === null && bad === null) {
      const src = norm(sourceText);
      for (const m of norm(size).matchAll(SPELLED_PHRASE)) {
        if (!src.includes(m[0]) && numberCheck(spelledToDigits(m[0])) !== null) {
          bad = m[0];
          break;
        }
      }
    }
    if (word !== null) {
      notes.push(`size withheld: "${word}" is not a counting word`);
      size = null;
    } else if (bad !== null) {
      notes.push(`size withheld: "${bad}" not in source`);
      size = null;
    }
  }
  // v0.66 (Codex method review 4): each count in the size line keeps its noun
  // ("60 lesions" is not "60 patients", "24 months" is not "24 hospitals").
  if (size && ctx) {
    const uf = meaningUnitFailure(size, [ctx.sourceLines]);
    if (uf) {
      notes.push(`size withheld: ${uf}`);
      size = null;
    }
  }
  let arms: Array<DesignArm | string> = brief.arms;
  // A v1 free-text arm may use only words the sources print: "Protons" and
  // "Carbon ions" cannot come from a photon-only paper.
  if (ctx && arms.length > 0 && arms.every((x) => typeof x === 'string')) {
    const srcWords = new Set((ctx.source.match(/[a-z][a-z-]{3,}/g) ?? []).map((w) => w.slice(0, 4)));
    const PLAIN = new Set(['alone', 'plus', 'versus', 'only', 'with', 'without', 'group', 'standard', 'control', 'usual', 'arms', 'then', 'after', 'before', 'followed']);
    for (const a of arms as string[]) {
      const missing = (normText(a).toLowerCase().match(/[a-z][a-z-]{4,}/g) ?? []).find((w) => !PLAIN.has(w) && !srcWords.has(w.slice(0, 4)));
      if (missing) {
        notes.push(`arms withheld: "${missing}" in arm "${a}" is not in the sources`);
        arms = [];
        break;
      }
    }
  }
  let head = brief.arms_head ?? null;
  for (const arm of normalizeArms(arms)) {
    const why = armFailure(arm, numberCheck, sourceText, ctx);
    if (why !== null) {
      notes.push(`arms withheld: ${why}`);
      arms = [];
      head = null;
      break;
    }
  }
  // v0.66 (adversarial review 2.8): each arm is named in the sources (by its
  // name or an alias), and its n is the number its quote gives THAT arm, not
  // the other arm's.
  // Only object (v2) arms promise the source's exact spelling; a v1 string arm
  // is a description ("Prostate SBRT 36.25 Gy/5 fx alone").
  if (arms.length > 0 && ctx && arms.every((x) => typeof x === 'object')) {
    const norm = normalizeArms(arms);
    const src = ctx.source;
    for (const a of norm) {
      const named = [a.name, ...(a.aliases ?? [])].some((x) => {
        const n = normText(x).toLowerCase();
        return n.length >= 2 && new RegExp(`(?<![\\w-])${n.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\w-])`).test(src);
      });
      if (!named) {
        notes.push(`arms withheld: arm "${a.name}" is not named in the sources`);
        arms = [];
        head = null;
        break;
      }
      const nq = a.n && typeof a.n !== 'string' ? a.n : null;
      // A lesion count is not a count of randomised or enrolled people.
      if (nq && a.n_label && /^(?:randomi[sz]ed|enrolled|patients)$/i.test(a.n_label) && (nq.quotes ?? []).some((q) => new RegExp(`(?<![\\d.])${escapeNum(nq.text)}\\s*(?:tumou?rs?|lesions?|metastases|mets|nodules?|targets?)\\b`, 'i').test(normText(q)))) {
        notes.push(`arms withheld: ${a.name} n ${nq.text} counts lesions, not ${a.n_label} patients`);
        arms = [];
        head = null;
        break;
      }
      const swap = nq ? meaningArmFailure(nq.text, nq.quotes ?? [], norm.map((x) => ({ name: x.name, aliases: x.aliases })), a.name) : null;
      if (swap) {
        notes.push(`arms withheld: ${a.name} n: ${swap}`);
        arms = [];
        head = null;
        break;
      }
    }
  }
  if (head && arms.length > 0) {
    const why = armsHeadFailure(head, normalizeArms(arms), ctx, numberCheck);
    if (why !== null) {
      // A head that fails is withheld on its own: the arms keep their own
      // quoted n (Fable r2 C1.3: SENOMAC and EORTC 1420 lost their Arms row
      // to a head line).
      notes.push(`arms head withheld: ${why}`);
      head = null;
    }
  }
  if (!size && arms.length === 0) return { brief: null, notes };
  const out: DesignBriefLike = { size, arms };
  if (head && arms.length > 0) out.arms_head = head;
  return { brief: out, notes };
}

/**
 * The arms head ("583 randomised to each", "model fit") and the arms-n rule:
 * an arm n printed beside a randomised total must equal it or be labelled
 * "analysed". "randomised" in the head needs a quote that affirms it.
 */
export function armsHeadFailure(
  head: G,
  arms: DesignArm[],
  ctx: GroundCtx | null,
  numberCheck: (t: string) => string | null = () => null,
  fromConsort = false,
): string | null {
  const why = ctx ? gFailure(head, ctx) : numberCheck(head.text);
  if (why !== null) return `arms head: ${why}`;
  const words = head.text.toLowerCase().replace(/[0-9.,():;]/g, ' ').split(/\s+/).filter(Boolean);
  const HEAD_WORDS = new Set(['randomised', 'randomized', 'to', 'each', 'per', 'arm', 'group', 'model', 'fit', 'in', 'total', 'analysed', 'analyzed', 'patients', 'men', 'women', 'lesions', 'and', 'of', 'the', 'pts', 'population', 'per-protocol', 'protocol', 'intention-to-treat', 'itt', 'evaluable', 'enrolled', 'treated', 'assigned', 'participants']);
  const odd = words.find((w) => !HEAD_WORDS.has(w));
  if (odd) return `arms head: "${odd}" is not a counting word`;
  if (RANDOMISED.test(head.text)) {
    const qs = head.quotes ?? [];
    // A CONSORT flow is emitted only for randomised arms, so a head built
    // from one needs no quote.
    if (!fromConsort && !qs.some((q) => QUOTE_RANDOM.test(q) && !QUOTE_DENIAL.test(q))) {
      return 'arms head says "randomised" but its quote does not';
    }
    const totals = numbersIn(head.text);
    const ns = arms.map((a) => (a.n ? numbersIn(a.n.text)[0] : undefined));
    // "86 randomised" over arms of 42 and 44 is a total, not "to each"
    // (Fable r2 C1.3). "to each" still needs each arm to equal it.
    const toEach = /\beach\b|\bper\s+arm\b/i.test(head.text);
    const sum = ns.every((n) => n !== undefined) ? ns.reduce((x, y) => x! + y!, 0)! : null;
    if (!toEach && sum !== null && totals.includes(sum)) return null;
    for (const [i, arm] of arms.entries()) {
      const n = ns[i];
      if (n !== undefined && !totals.includes(n) && arm.n_label !== 'analysed') {
        return `arm ${arm.name}: n=${arm.n!.text} beside "${head.text}" without an "analysed" label`;
      }
    }
  }
  return null;
}

/** The brief with every quote removed (what the published artifact carries). */
export function stripDesignBriefQuotes<T extends DesignBriefLike>(brief: T | null | undefined): T | null | undefined {
  if (!brief || typeof brief !== 'object') return brief;
  const out: T = {
    ...brief,
    arms: (Array.isArray(brief.arms) ? brief.arms : []).map((a) =>
      typeof a === 'string' ? a : { ...a, regimen: stripG(a.regimen), n: stripG(a.n) },
    ),
  };
  if (brief.arms_head) out.arms_head = stripG(brief.arms_head);
  return out;
}

/**
 * v0.65: fill a MISSING arm n (and a missing arms head) from a coherent
 * CONSORT flow, when every arm name matches a CONSORT arm label exactly (case
 * and spacing aside). CONSORT counts are model output checked only for
 * coherence, so each one must also pass the source number check, and a
 * quote-grounded n is never replaced by one.
 */
export function fillArmsFromConsort(
  briefLike: DesignBriefLike | null,
  consort: { arms: Array<{ label: string; allocated: number; analyzed?: number | null }> } | null | undefined,
  coherent: boolean,
  numberCheck: (t: string) => string | null,
): DesignBriefLike | null {
  if (!briefLike || !consort || !coherent || briefLike.arms.length < 2) return briefLike;
  // v1 string arms carry no n of their own; leave them in their shape.
  if (briefLike.arms.some((a) => typeof a === 'string')) return briefLike;
  const brief: DesignBrief = { ...briefLike, arms: normalizeArms(briefLike.arms) };
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const byLabel = new Map(consort.arms.map((a) => [key(a.label), a]));
  if (!brief.arms.every((a) => byLabel.has(key(a.name)))) return brief;
  const arms = brief.arms.map((a) => {
    if (a.n) return a;
    const c = byLabel.get(key(a.name))!;
    const analysed = typeof c.analyzed === 'number';
    const value = String(analysed ? c.analyzed : c.allocated);
    if (numberCheck(value) !== null) return a;
    return { ...a, n: { text: value }, n_label: (analysed ? 'analysed' : 'randomised') as ArmNLabel };
  });
  let head = brief.arms_head ?? null;
  const alloc = new Set(consort.arms.map((a) => a.allocated));
  if (!head && alloc.size === 1 && numberCheck(String([...alloc][0])) === null) head = { text: `${[...alloc][0]} randomised to each` };
  const out: DesignBrief = { ...brief, arms };
  if (head) out.arms_head = head;
  // The arms-n rule still holds for the filled result.
  if (out.arms_head && armsHeadFailure(out.arms_head, arms, null, numberCheck, !brief.arms_head) !== null) return brief;
  return out;
}

/**
 * The label for the arms row. "Compared" for two or more arms. One entry is
 * what a single-arm trial tested or what a modeling paper studied: "Studied"
 * covers both. A review or talk has no arms of its own, so its one entry is a
 * "Topic". Null when there are none.
 */
export function armsLabel(
  brief: DesignBrief | { arms: Array<DesignArm | string> } | null | undefined,
  contentType?: string | null,
): 'Compared' | 'Studied' | 'Topic' | null {
  const n = (brief?.arms ?? []).filter((a) => (typeof a === 'string' ? a.trim() : a && typeof a.name === 'string' && a.name.trim())).length;
  if (n === 0) return null;
  if (contentType === 'review' || contentType === 'presentation') return 'Topic';
  return n >= 2 ? 'Compared' : 'Studied';
}

/** v0.65: the card-brief arms row label. Arms for a trial or cohort, Groups
 *  for a pooled or modelling paper. */
export function armsRowLabel(cardKind: string | null | undefined): 'Arms' | 'Groups' {
  return cardKind === 'trial' || cardKind === 'cohort' ? 'Arms' : 'Groups';
}

/**
 * The Design row: the study-type tag label ("Phase 3 RCT") and the size
 * ("N=1166, 47 hospitals"), either alone. Null when there is neither.
 */
export function designRowText(methodology: string | null | undefined, size: string | null | undefined): string | null {
  const label = methodology ? getTagDefinition('methodology', methodology)?.label ?? null : null;
  const parts = [label, typeof size === 'string' && size.trim() ? size.trim() : null].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Render guard for an artifact read back from disk (hand-edited, older
 *  shape). Arms come back as objects; a v1 string is a name-only arm. */
export function readDesignBrief(raw: unknown): DesignBrief | null {
  const b = parseDesignBrief(raw);
  if (!b) return null;
  const out: DesignBrief = { size: b.size, arms: normalizeArms(b.arms) };
  if (b.arms_head) out.arms_head = b.arms_head;
  return out;
}

/** An arm's n carries no arm word of its own: bind it to the arm it belongs to. */
function meaningArmFailure(nText: string, quotes: string[], arms: Array<{ name: string; aliases?: string[] }>, own: string): string | null {
  // Contradiction only: an n is often printed per group ("306 to each group").
  return meaningArmFailureRaw(`${own} ${nText}`, quotes, arms, false);
}

const escapeNum = (n: string) => n.replace(/[^\d.]/g, '').replace('.', '\\.');
