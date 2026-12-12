// v0.65: grounded text items for the card brief.
//
// A value that carries a number is a `G`: the text the card shows plus the
// verbatim source spans (`quotes`) the model copied it from. The gate in
// card-brief.ts accepts a G only when every quote is a span of the study's
// sources and every number in the text is a number in its own quotes. That is
// what refuses a derived number: "3 questions" from "26 of 29", "6.8 points"
// from 28.0 minus 21.3, "91%" from 10/11. None of those numbers is printed in
// the span the model cites.
//
// The quotes are full-text excerpts, so they are an IP boundary: they live in
// the build and the local cache only. stripQuotes runs before any artifact is
// written (see card-brief.ts stripPublishedQuotes).

export type GField = 'sources' | 'card';

export type G = {
  text: string;
  /** Verbatim source spans. Absent on a published artifact (stripped). */
  quotes?: string[];
  /** Where the quotes live. 'card' = build-stamped study data (registry
   *  records), never LLM prose. Default 'sources'. */
  field?: GField;
};

/**
 * Normalize for quote matching: NFKC (PDF ligatures), the Lancet middle-dot
 * decimal to ".", typographic quotes to ASCII, every dash and minus to "-",
 * thousands separators dropped, whitespace collapsed. Case is kept; callers
 * lowercase when they compare.
 */
export function normText(s: string): string {
  // Stored abstracts can carry HTML entities ("15&#xb7;1 months", RADIOSA):
  // decode numeric and common named ones before anything else (2026-12-11 rerun).
  let t = String(s)
    // opus r11: an out-of-range code point threw RangeError and stopped the whole build.
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h: string) => (parseInt(h, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(h, 16)) : m))
    .replace(/&#(\d{1,7});/g, (m, d: string) => (Number(d) <= 0x10ffff ? String.fromCodePoint(Number(d)) : m))
    .replace(/&(?:nbsp|thinsp|ensp|emsp);/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&ndash;|&minus;/g, '-')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&le;/g, '≤')
    .replace(/&ge;/g, '≥')
    .replace(/&amp;/g, '&')
    .normalize('NFKC');
  t = t
    .replace(/·/g, '.')
    .replace(/[   ⁠]/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/(\d),(\d{3})\b/g, '$1$2');
  return t.replace(/\s+/g, ' ').trim();
}

const SPELLED: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, both: 2,
};

/** Every number in a string. With `spelled`, "five fractions" also yields 5. */
export function numbersIn(s: string, spelled = false): number[] {
  let t = normText(s);
  // A leading-dot decimal is one value: "p=.096" is 0.096, not 96 (Codex: the
  // fragment let an invented "96 events" pass against that quote).
  // A unary minus is part of the value: "-6.7" is not "6.7" (Codex: a sign
  // flip reversed a reported change and passed). A minus after a digit or a
  // letter is a range or a hyphen ("1.6-11.9", "T3a-T4"), not a sign.
  // Only a minus after a space, an opening bracket, "=", ":" or "," is a
  // sign; "31%-95%" and "1.6-11.9" are ranges.
  const out = [...t.matchAll(/\d*\.\d+|\d+/g)].map((m) => {
    const at = m.index!;
    const signed = t[at - 1] === '-' && (at < 2 || /[\s(=:,[]/.test(t[at - 2]!));
    return signed ? -Number(m[0]) : Number(m[0]);
  });
  if (spelled) {
    // Compounds first, then removed, so "twenty-five" is 25 and never also 5.
    const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
    t = t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-](one|two|three|four|five|six|seven|eight|nine))?\b/gi, (_m, tens: string, unit?: string) => {
      out.push(TENS[tens.toLowerCase()]! + (unit ? SPELLED[unit.toLowerCase()] ?? 0 : 0));
      return ' ';
    });
    for (const [w, v] of Object.entries(SPELLED)) {
      if (new RegExp(`\\b${w}\\b`, 'i').test(t)) out.push(v);
    }
  }
  return out;
}

export function hasDigit(s: string | null | undefined): boolean {
  return typeof s === 'string' && /\d/.test(s);
}

// A label whose digits are fused to letters: EQD2, BED10, Gy10, V12, D50, T1,
// N0M0, pN1, G3, HER2, BRCA1, CD8, TD5/5. Its digits name a quantity or a
// category; they are not a data value the card reports. The holdout build
// withheld 3 of 5 charts because the "2" in "EQD2" and "T2" was read as a
// number that had to sit in a quote (2026-12-08). Such a label is checked
// whole instead: the exact token must be printed in the sources.
// A sentence-final period ends the label ("higher than T2."); a period
// followed by a digit ("T2.5") does not.
// "x5" (five fractions) and "q3w" (every 3 weeks) are schedules, not labels.
const LABEL_TOKEN = /(?<![\w.])(?:(?![xXqQ]\d)[A-Za-zα-ωΑ-Ω]{1,6}\d{1,3}[A-Za-z]{0,3}(?:\/\d{1,2})?|[234]D(?:-?CRT)?)(?!\w|\.\d)/g;

/** The label tokens in a card text. */
export function labelTokens(s: string): string[] {
  return normText(s).match(LABEL_TOKEN) ?? [];
}

/** Card text with every label's digits removed, for number checks. */
export function dataText(s: string): string {
  return normText(s).replace(LABEL_TOKEN, (t) => t.replace(/[\d/]/g, ''));
}

/** The first label token in `s` that the sources do not print, or null. */
export function labelFailure(s: string, sourceHay: string): string | null {
  for (const t of labelTokens(s)) {
    // "G3" is the grade a source prints as "grade 3" (or "grade 3-4").
    const g = /^G(\d)$/i.exec(t);
    if (g && new RegExp(`\\bgrade\\s*(?:≥|>=)?\\s*${g[1]}\\b`).test(sourceHay)) continue;
    // A unit suffix is part of the printed label: "V12" is printed as "V12Gy".
    const re = new RegExp(`(?<![\\w.])${t.toLowerCase().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?:gy|cc|%)?(?!\\w|\\.\\d)`);
    if (!re.test(sourceHay)) return t;
  }
  return null;
}

/** Lowercased normalized haystack, built once per study. */
export function haystack(text: string): string {
  return normText(text).toLowerCase();
}

/** Is `q` a verbatim span of the (already haystack-normalized) text? */
export function spanIn(q: string, hay: string): boolean {
  const n = normText(q).toLowerCase();
  if (n.length === 0) return false;
  // A span must start and end on a boundary: never inside a word or a number.
  // A plain substring let "We enrolled 12" pass against "We enrolled 120", and
  // the anchor "men" match inside "treatment" (gate review, round 4).
  const alnum = /[a-z0-9]/;
  for (let at = hay.indexOf(n); at >= 0; at = hay.indexOf(n, at + 1)) {
    const before = hay[at - 1] ?? '';
    const after = hay[at + n.length] ?? '';
    const after2 = hay[at + n.length + 1] ?? '';
    const first = n[0]!;
    const last = n[n.length - 1]!;
    // A number run ("1.5", "1.6-11.9", "1,166") is one token: a quote edge may
    // not fall inside it. ".5" cut from "1.5", "HR 1." cut from "HR 1.5" and
    // "-11.9" cut from "1.6-11.9" all failed open (gate review round 5).
    const startOk =
      !(alnum.test(first) && alnum.test(before)) &&
      !(/\d/.test(first) && before === '.' && /\d/.test(hay[at - 2] ?? '')) &&
      !(/[.,\-−]/.test(first) && /\d/.test(before));
    const rest = hay.slice(at + n.length + 1);
    const endOk =
      !(alnum.test(last) && alnum.test(after)) &&
      !(/\d/.test(last) && after === '.' && /\d/.test(after2)) &&
      // A thousands comma has exactly three digits after it; a citation list
      // ("[3,4,6,9]") does not (gate review round 5: the lung Who line).
      !(/\d/.test(last) && after === ',' && /^\d{3}(?!\d)/.test(rest)) &&
      // Only a stop between digits: "fractions.31" is a citation, not a decimal.
      !(/[.,\-−]/.test(last) && /\d/.test(after) && /\d/.test(n[n.length - 2] ?? ''));
    if (startOk && endOk) return true;
  }
  return false;
}

/** The display text of a G or a plain string. */
export function gText(v: G | string | null | undefined): string {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && typeof v.text === 'string') return v.text;
  return '';
}

function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t || t.length > max) return null;
  return t;
}

function cleanQuotes(raw: unknown): string[] | undefined {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const out = list.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).map((q) => q.trim());
  return out.length > 0 ? out.slice(0, 8) : undefined;
}

/**
 * Shape guard. A bare string becomes a G with no quotes (fine when it carries
 * no digit; the gate refuses it otherwise). Accepts `quote` (string) as an
 * alias for `quotes`.
 */
export function parseG(raw: unknown, max = 400): G | null {
  if (typeof raw === 'string') {
    const text = cleanText(raw, max);
    return text ? { text } : null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const text = cleanText(o.text, max);
  if (!text) return null;
  const quotes = cleanQuotes(o.quotes ?? o.quote);
  const g: G = { text };
  if (quotes) g.quotes = quotes;
  if (o.field === 'card') g.field = 'card';
  return g;
}

export type GroundCtx = {
  /** haystack(sources) */
  source: string;
  /** haystack(build-stamped card data: related_trials, discussed_trials). */
  card: string;
  /** Sources with line breaks kept (each line normalized), for sentences. */
  sourceLines: string;
  /** The study's card kind, for the model-wording lint. */
  kind?: string | null;
};

/**
 * X post text arrives with "⁰" (superscript zero) where the post had line
 * breaks: "Randomized phase III⁰ChemoIO + TRT: n=115⁰ChemoIO". Read it as a
 * line break when it touches a non-digit, so a quote can start or end there
 * (LBA8005: the arms and n=115 were dropped).
 */
export function unglueSeparators(text: string): string {
  return text.replace(/(?<=[^\d\s])⁰|⁰(?=[^\d\s])/g, '\n');
}

export function makeGroundCtx(sourceText: string, cardText = '', kind: string | null = null): GroundCtx {
  sourceText = unglueSeparators(sourceText);
  return {
    source: haystack(sourceText),
    card: haystack(cardText),
    sourceLines: sourceText
      .split('\n')
      .map((l) => normText(l))
      .join('\n'),
    kind,
  };
}

const HEDGED_QUOTE = /such as|may yield|e\.g\.|for example/i;
// A percentage the quote must print as a percentage. Only %: a dose or a
// duration in a source table is often printed bare with its unit in the column
// header, so a Gy/month rule withheld real table values (holdout build); "511%"
// from "511 analysed" is the case this rule exists for.
const UNIT_NUMBER = /(\d+(?:\.\d+)?)\s*(%)/gi;
const UNIT_SOURCE: Record<string, string> = {
  '%': '%',
  gy: 'gy',
  month: '(?:months?|mo)\\b', months: '(?:months?|mo)\\b', mo: '(?:months?|mo)\\b',
  year: '(?:years?|yr)\\b', years: '(?:years?|yr)\\b', yr: '(?:years?|yr)\\b',
  week: '(?:weeks?|wk)\\b', weeks: '(?:weeks?|wk)\\b', wk: '(?:weeks?|wk)\\b',
};
// Spelled counts read on the card side. "one" and "both" are left out: they
// are ordinary words far more often than counts.
const CARD_SPELLED: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
/** Numbers in card text, digits plus spelled counts two..twelve. */
export function cardNumbers(text: string): number[] {
  // Compound number words first ("thirty-four" is 34, never also 4: holdout
  // round 3 withheld the optic Who line for a "4").
  const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const UNITS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  const compounds: number[] = [];
  text = text.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-](one|two|three|four|five|six|seven|eight|nine))?\b/gi, (_m, t: string, u?: string) => {
    compounds.push(TENS[t.toLowerCase()]! + (u ? UNITS[u.toLowerCase()]! : 0));
    return ' ';
  });
  const out = [...numbersIn(text), ...compounds];
  // A spelled number joined to a noun by a hyphen ("two-parameter model",
  // "three-arm") is a descriptor, and one after a label word ("step four",
  // "grade two") is a name; neither is a count the card reports.
  for (const [w, v] of Object.entries(CARD_SPELLED)) {
    // Grade and stage are data, not names; only a step / figure / table / part
    // / round is a label. A hyphen counts when a unit follows ("five-fraction",
    // "two-year"); otherwise it is a descriptor ("two-parameter model").
    const re = new RegExp(`(?<!\\b(?:step|part|figure|table|round)\\s)\\b${w}\\b(?!-(?!(?:year|month|week|day|fraction|fx|cm|mm|gy)s?\\b))`, 'i');
    if (re.test(text)) out.push(v);
  }
  return out;
}
const HEDGED_TEXT = /\b(may|might|warn|warns|spurious|fortuitous|example|could|such as)\b/i;
// A model result is an estimate, not a requirement (Codex on the prototype).
// Only a dose "needs": "Studies needed at least 10 pts" is an inclusion rule
// (holdout build), "larger tumours needed a higher dose" is a model read as a
// requirement.
const MODEL_DEMAND = /\b(needs?|needed|requires?|required|must\s+have)\b(?:[^.]|\.\d){0,50}?\b(dose|doses|Gy|BED|EQD2|prescription|fractions?|fx|interval|margin|months?\s+between|ceiling)\b/i;

/**
 * The first reason a G fails, or null.
 *  1. Quote rule: each quote is a verbatim span of the sources (or of the
 *     build-stamped card data when field is 'card').
 *  2. Number rule: each number in the text is a number in its own quotes
 *     (spelled numbers in a quote count). A G with a digit and no quote fails.
 *  3. Hedge lint: a number the source gives only as an example ("such as",
 *     "may yield") stays hedged in the card text.
 *  4. Model wording: on a modelling card a number never "needs" anything.
 */
const UNIT_LABEL = /^(?:EQD\d{1,2}|BED\d{0,2}|Gy\d{1,2})$/i;
const DOSE_FAMILY = (t: string) => (/^eqd/i.test(t) ? 'eqd' : /^bed/i.test(t) ? 'bed' : 'gyab');
// A dose convention printed in words counts as its label.
const UNIT_WORDS: Record<string, RegExp> = {
  // "equivalent prescription doses" is how a paper that converts to EQD2 says it.
  eqd: /\beqd\s*2|\bequivalent\s+dose\s+in\s+2[\s-]*gy|\bequivalent\s+(?:\w+\s+){0,2}doses?\b/i,
  bed: /\bbed\d{0,2}\b|\bbiologically\s+effective\s+dose/i,
  gyab: /\bgy\s*\d{1,2}\b|α\/β|alpha\/beta/i,
};

/**
 * May the item carry this unit label? Yes when its quotes (or their
 * sentences) print it, in letters or words. Otherwise only when the source
 * prints the label beside the item's own number AND the quotes' sentences
 * name no other dose convention: "EQD2 100 Gy" may not cite "BED10 100 Gy",
 * and "BED10 50 Gy" may not cite a physical "50 Gy" (gate review round 5).
 */
function numPattern(x: string): string {
  const v = Number(x);
  const base = String(v).replace('.', '\\.');
  return Number.isInteger(v) ? `${base}(?:\\.0+)?` : `${base}0*`;
}

// "Tumor bed" is anatomy, not a biologically effective dose. Read on
// ORIGINAL-case text: "bed" or "Bed" after an anatomy word is masked, the
// all-capitals abbreviation is not, so "The tumor BED was 60 Gy" keeps its
// BED (Codex r7-r8).
const ANATOMY = new Set(['tumor', 'tumour', 'surgical', 'resection', 'operative', 'lumpectomy', 'excision', 'cavity', 'prostate', 'prostatic', 'nodal', 'vascular', 'seroma']);
export const maskAnatomicBed = (x: string) =>
  x.replace(/\b([A-Za-z]+)(\s+)(?:bed|Bed)\b/g, (m, w: string, sp: string) => (ANATOMY.has(w.toLowerCase()) ? `${w}${sp}site` : m));

function unitLabelOk(label: string, text: string, quoteSentences: string, source: string): boolean {
  const fam = DOSE_FAMILY(label);
  // The number the label heads on the card ("BED10 50 Gy" -> 50).
  // "Gy10" follows its number ("100 Gy10"); BED and EQD2 head it ("BED 100").
  const head = /^gy\d/i.test(label)
    ? new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${label}\\b`, 'i').exec(text)
    : new RegExp(`\\b${label}\\b[^\\d]{0,15}?(\\d+(?:\\.\\d+)?)|(\\d+(?:\\.\\d+)?)\\s*gy\\s*\\(?\\s*${label}\\b`, 'i').exec(text);
  // Numeric spelling is not the value: "100.0" and "100" are one dose.
  const n = head ? numPattern((head[1] ?? head[2])!) : null;
  // In the quote's sentence the convention must sit beside that number, with
  // no other number between: "50 Gy in 5 fractions (BED10 100 Gy)" prints
  // BED10 beside 100, not beside 50 (gate review round 5).
  // A BED is also printed as a value in Gy with its alpha/beta ("80 Gy10").
  // BED10 is "Gy10", never "Gy3": the alpha/beta is part of the convention.
  const ab = /^bed(\d{1,2})$/i.exec(label)?.[1];
  const conv = `(?:\\b${label}\\b|${UNIT_WORDS[fam]!.source}${fam === 'bed' ? (ab ? `|\\bgy${ab}\\b` : '|\\bgy\\d{1,2}\\b') : ''})`;
  const beside = n
    ? new RegExp(`${conv}[^\\d|]{0,40}?(?<![\\d.])${n}(?![\\d]|\\.\\d)|(?<![\\d.])${n}(?![\\d]|\\.\\d)[^\\d|]{0,15}?${conv}`, 'i')
    : new RegExp(conv, 'i');
  if (beside.test(quoteSentences)) return true;
  for (const [other, re] of Object.entries(UNIT_WORDS)) if (other !== fam && other !== 'gyab' && re.test(quoteSentences)) return false;
  if (!n) return false;
  return new RegExp(`\\b${label}\\b[^\\d|]{0,25}?(?<![\\d.])${n}(?![\\d]|\\.\\d)|(?<![\\d.])${n}(?![\\d]|\\.\\d)[^\\d|]{0,15}?\\b${label}\\b`, 'i').test(source);
}

const DECREASE_WORDS = /\b(?:fell|fall|falls|decreas\w*|declin\w*|dropp?\w*|lower|reduc\w*|loss|lost|worse\w*|down)\b/i;

/**
 * A label and the number it heads travel together: "Lung V20 was 35%" may not
 * take V20 from one quote and 35% from another (gate review round 5), and
 * "EQD2 100 Gy" may not cite "BED10 100 Gy". For each label followed within
 * 15 characters by a number, some quote (or its sentence) must print the
 * label and that number within 25 characters of each other, either order.
 */
function labelNumberFailure(text: string, quotes: string[]): string | null {
  const t = normText(text);
  const qs = quotes.map((q) => normText(q).toLowerCase());
  for (const lab of labelTokens(text)) {
    if (UNIT_LABEL.test(lab)) continue;
    // Only a label that heads a percentage ("V20 was 35%"): in "V12 5 cc" the
    // number is part of the name.
    const re = new RegExp(`(?<![\\w.])${lab.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\w])[^\\d]{0,15}?(\\d+(?:\\.\\d+)?)\\s*%`, 'i');
    const m = re.exec(t);
    if (!m) continue;
    const n = m[1]!;
    const l = lab.toLowerCase().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const num = n.replace('.', '\\.');
    // No other number between them: "V20 was 30% and V5 was 35%" does not
    // pair V20 with 35.
    const near = new RegExp(`(?<![\\w.])${l}(?:gy|cc)?(?!\\w)[^|\\d]{0,40}?(?<![\\d.])${num}(?![\\d]|\\.\\d)|(?<![\\d.])${num}(?![\\d]|\\.\\d)[^|\\d]{0,15}?(?<![\\w.])${l}(?:gy|cc)?(?!\\w)`);
    if (!qs.some((q) => near.test(q))) return `label ${lab} and ${n} are not printed together in its quote`;
  }
  return null;
}

export function gFailure(g: G | string | null | undefined, ctx: GroundCtx): string | null {
  if (g === null || g === undefined) return null;
  const item: G = typeof g === 'string' ? { text: g } : g;
  // A label in a quoted item must be printed in ITS quotes, not merely
  // somewhere in the source: "Lung V20 was 35%" quoting "Lung V5 was 35%"
  // passed because V20 appeared elsewhere (gate review, round 4).
  const ownQuotes = (item.quotes ?? []).length > 0 ? haystack((item.quotes ?? []).join(' | ')) : null;
  // Unit labels (EQD2, BED10, Gy10) name the dose convention, not a value; they
  // may be printed anywhere in the source. Every other label is checked
  // against the item's own quotes.
  // A unit label (EQD2, BED10, Gy10) may come from the sentence its quote sits
  // in (a table header, "doses are EQD2"), never from elsewhere in the source:
  // "BED10 50 Gy" quoting a physical "50 Gy in 5 fractions" relabelled a dose
  // (gate review round 5).
  const quoteSentences = ownQuotes
    ? normText(maskAnatomicBed((item.quotes ?? []).map((q) => (item.field === 'card' ? q : wideSentenceOf(q, ctx) ?? q)).join(' | ')))
    : null;
  // A convention that fails its check fails the item outright: falling back to
  // "the label is in the quote" let "BED10 50 Gy" cite "50 Gy in 5 fractions
  // (BED10 100 Gy)" (Codex branch review r5).
  if (ownQuotes) {
    // Numbered conventions in any case ("bed10" is BED10); a bare "BED" only in
    // capitals, so "Tumor bed: 60 Gy" is anatomy (Codex r6-r7).
    const src = normText(maskAnatomicBed(ctx.sourceLines));
    for (const m of maskAnatomicBed(item.text).matchAll(/\b(?:EQD\d{1,2}|BED\d{1,2}|Gy\d{1,2})\b|\bBED\b/gi)) {
      if (m[0].toLowerCase() === 'bed' && m[0] !== 'BED' && !/^Bed$/.test(m[0])) continue;
      if (!unitLabelOk(m[0], item.text, quoteSentences!, src)) return `dose convention ${m[0]} is not printed beside its number in its quote`;
    }
  }
  const unitFree = ownQuotes ? item.text.replace(/\b(?:EQD\d{1,2}|BED\d{1,2}|Gy\d{1,2})\b|\bBED\b/gi, 'unit') : item.text;
  const label = labelFailure(unitFree, ownQuotes ?? ctx.source);
  if (label) return `label ${label} is not printed in ${ownQuotes ? 'its quote' : 'the sources'}`;
  if (ownQuotes) {
    const pair = labelNumberFailure(item.text, (item.quotes ?? []).map((q) => (item.field === 'card' ? q : sentenceOf(q, ctx) ?? q)));
    if (pair) return pair;
  }
  // Numbers are read from the text with label digits removed.
  const text = dataText(item.text);
  const quotes = item.quotes ?? [];
  if (quotes.length === 0) {
    return hasDigit(text) || cardNumbers(text).length > 0 ? `number with no quote: "${item.text}"` : null;
  }
  const hay = item.field === 'card' ? ctx.card : ctx.source;
  for (const q of quotes) {
    if (!spanIn(q, hay)) return `quote not in ${item.field === 'card' ? 'card data' : 'sources'}: "${q}"`;
  }
  const qnums = quotes.flatMap((q) => numbersIn(q, true));
  // Spelled numbers count on the card side too ("Three questions"), so a
  // derived count cannot hide in words (Codex review of the final format).
  const tnums = cardNumbers(text);
  for (const n of tnums) {
    // "Score fell 4.4 points" may cite "mean change -4.4": the words carry the sign.
    const signedOk = n > 0 && qnums.includes(-n) && DECREASE_WORDS.test(text);
    if (!qnums.includes(n) && !signedOk) return `${n} in "${item.text}" is not in its quote`;
  }
  // Unit-aware: a percentage or a dose on the card is a percentage or a dose
  // in the quote. "511%" cited to "511 analysed" fails here.
  const qflat = quotes.map((q) => normText(q).toLowerCase()).join(' | ');
  for (const m of text.matchAll(UNIT_NUMBER)) {
    const n = m[1]!.replace(/\.0+$/, '');
    const unit = m[2]!.toLowerCase();
    const re = new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}(?:\\.0+)?\\s*-?\\s*${UNIT_SOURCE[unit] ?? unit}`, 'i');
    // A table prints the unit once in its header ("Local control (%)"); a
    // value quoted with that header keeps it (Codex method review 18).
    // The header and the value must be in ONE quote, with that header the only
    // column header in it: "Patients (n) | Local control (%)" over "91 | 80"
    // cannot make 91 a percentage (Codex v0.66 r3).
    const headerUnit =
      unit === '%' &&
      quotes.some((q) => {
        const t = normText(q).toLowerCase();
        const hdr = t.search(/\(\s*%\s*\)/);
        if (hdr < 0) return false;
        if ((t.match(/\([^)]*\)/g) ?? []).length !== 1) return false;
        return new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}(?![\\d.])`).test(t.slice(hdr + 3));
      });
    if (!re.test(qflat) && !headerUnit) return `${m[0].trim()} in "${item.text}" is not printed with its unit in its quote`;
  }
  // A range on the card is a range in the quote: never built from two
  // separate numbers ("PSA 0.3-0.5").
  // A confidence interval printed as "(0.21,0.59)" or "0.21 to 0.59" is the
  // same printed range as "0.21-0.59" (a slide's table, Wait or Treat).
  const qranges = qflat
    .replace(/\(\s*(-?\d+(?:\.\d+)?)%?\s*,\s*(-?\d+(?:\.\d+)?)%?\s*\)/g, '($1-$2)')
    .replace(/(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)/g, '$1-$2')
    .replace(/\s*-\s*/g, '-');
  for (const m of text.matchAll(/\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?/g)) {
    if (!qranges.includes(m[0].replace(/\s*-\s*/g, '-').toLowerCase())) return `range ${m[0]} in "${item.text}" is not printed in its quote`;
  }
  // Hedge lint reads the SOURCE sentence around each quote, so shortening the
  // quote to "p=0.002" cannot drop the source's warning.
  for (const q of quotes) {
    const around = (item.field === 'card' ? null : sentenceOf(q, ctx)) ?? q;
    if (HEDGED_QUOTE.test(normText(around)) && numbersIn(q).some((n) => tnums.includes(n)) && !HEDGED_TEXT.test(text)) {
      return `hedged source number stated firmly: "${text}"`;
    }
  }
  // A pooled analysis that reports model estimates (HyTEC) is held to the
  // same wording as a modelling card (gate review round 4).
  // An inclusion rule ("Studies required at least 3 fractions") is not a model demand.
  const inclusionRule = /\b(?:studies|trials|patients|cases|series)\s+(?:were\s+)?(?:required|needed)\b/i.test(text);
  if ((ctx.kind === 'modelling' || ctx.kind === 'pooled') && tnums.length > 0 && MODEL_DEMAND.test(text) && !inclusionRule) {
    return `a model result is an estimate ("the model estimated"), not a need: "${text}"`;
  }
  return null;
}

/** A G with its quotes removed: what the published artifact carries. */
export function stripG<T extends G | string | null | undefined>(g: T): T {
  if (!g || typeof g !== 'object') return g;
  const { quotes: _q, field: _f, ...rest } = g as G;
  return rest as T;
}

/**
 * The sentence of the source that holds `span`, or null. Sentences end at
 * ". ", "? " or a line break, on the normalized source.
 */
/**
 * The sentence around a span, ignoring PDF line wraps: it ends only at ". ",
 * "? " or a line that ends in a full stop, within 400 characters each side.
 * Used where a wrapped line hides the sentence's subject (the dose convention
 * on the line above a quote).
 */
export function wideSentenceOf(span: string, ctx: GroundCtx): string | null {
  const src = ctx.sourceLines;
  const lower = src.toLowerCase();
  const needle = normText(span).toLowerCase();
  const i = lower.indexOf(needle);
  if (i < 0) return null;
  const end = i + needle.length;
  const starts = ['. ', '? ', '.\n', '\n\n'].map((m) => src.lastIndexOf(m, i)).filter((x) => x >= 0);
  const a = Math.max(i - 400, starts.length > 0 ? Math.max(...starts) + 1 : 0, 0);
  const ends = ['. ', '? ', '.\n', '\n\n'].map((m) => src.indexOf(m, end)).filter((x) => x >= 0);
  const b = Math.min(end + 400, ends.length > 0 ? Math.min(...ends) + 1 : src.length, src.length);
  return src.slice(a, b);
}

export function sentenceOf(span: string, ctx: GroundCtx): string | null {
  const src = ctx.sourceLines;
  const lower = src.toLowerCase();
  const needle = normText(span).toLowerCase();
  const i = lower.indexOf(needle);
  if (i < 0) return null;
  const a = Math.max(src.lastIndexOf('. ', i), src.lastIndexOf('\n', i), src.lastIndexOf('? ', i)) + 1;
  const ends = [src.indexOf('. ', i + needle.length), src.indexOf('\n', i + needle.length)].filter((x) => x >= 0);
  const b = ends.length > 0 ? Math.min(...ends) : src.length;
  return src.slice(a, b + 1);
}
