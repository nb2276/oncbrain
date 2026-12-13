// v0.66: does a quoted number keep its MEANING on the card?
//
// The v0.65 gate proved that every number on the card sits in its own
// verbatim quote. Both method reviews (Fable, Opus, 2026-12-09) showed it did
// not check what the number is attached to: the Result line could swap arms
// when the chart was not a bar chart, "91%" could become "91 months", "721
// tumours" could become "721 patients", a forest row labelled OS could plot
// the PFS hazard ratio, and "SBRT improved OS" passed on HR 0.85 (0.70-1.03).
// These checks compare the card text with its own quotes:
//   armFailure     the arm a number sits beside on the card is the arm its
//                  quote gives it (when both name one)
//   unitFailure    the unit or count noun after a number is the same class
//   nonSigFailure  a benefit verb is refused when the cited quote is not
//                  significant (p >= 0.05, a ratio CI that crosses 1, "NS")
//   labelFailure   a chart label's endpoint and timepoint are in the sentence
//                  of the value's own quote

import { normText, numbersIn, dataText, wideSentenceOf, type GroundCtx } from './grounded-text.ts';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const CLAUSE = /;|,(?!\d)|\.(?!\d)|\bvs\.?(?=\s)|\bversus\b|\band\b|\bor\b|\bwhile\b|\bwhereas\b|\bcompared\s+with\b/gi;
const NUM = /(?<![\d.])-?\d*\.?\d+(?![\d.])/g;

// loose: a short name derived from "X alone" ("RT"). It names the arm only
// where it stands alone, not joined to another treatment word: "RT plus
// weekly cisplatin" is the other arm (Opus r5).
type ArmName = { canon: string; names: string[]; loose?: string[]; generic?: string[] };

// "the control (51 [16%]" names the arm the card calls "control group": a
// generic group word from an "X group" / "X arm" alias, read only right after
// "the" and before a bracket or a clause mark, so "local control" is no arm
// (2026-12-11 rerun, PRIMARY2).
const GENERIC_GROUP = /^(control|experimental|intervention|investigational|comparator)\s+(?:group|arm)$/;
// opus r12: not after a verb that takes "the control" as its object ("SBRT
// improved the control (82% vs 61%) of painful sites").
const genericRe = (stem: string) => new RegExp(`(?<=\\bthe\\s+)(?<!\\b(?:improv\\w*|achiev\\w*|maintain\\w*|los[est]\\w*|gain\\w*|regain\\w*|better|worse|optimi[sz]\\w*|enhanc\\w*|impair\\w*)\\s+the\\s+)${escapeRe(stem)}(?=\\s*(?:[(\\[,;.]|$))`, 'g');

// An arm name in text: words may be joined by spaces or hyphens ("sentinel-node
// biopsy only" vs the PDF's "sentinel-node biopsy– only").
// Words may be joined by spaces or hyphens, and "+" may have spaces round it.
const namePattern = (n: string) => n.split(/\s*\+\s*/).map((part) => escapeRe(part).replace(/[-\s]+/g, '[\\s-]+')).join('\\s*\\+\\s*');
const nameRe = (n: string, loose = false) =>
  new RegExp(
    loose
      ? `(?<!\\b(?:plus|and|then|by)\\s+)(?<!\\+\\s*)(?<![\\w-])${namePattern(n)}(?![\\w-])(?!\\s*(?:\\+|plus|with|and|followed\\s+by|then)\\s*[a-z])(?![\\s-]+(?:dermatitis|pneumonitis|necrosis|proctitis|cystitis|enteritis|esophagitis|oesophagitis|mucositis|fibrosis|myelopathy|toxicit\\w*|oncolog\\w*|dose|doses|field|fields|plan\\w*|technique|induced|related|recall|injury|damage|exposure|naive|naïve|regimen|cycles?)\\b)`
      : `(?<![\\w-])${namePattern(n)}(?![\\w-])`,
    'g',
  );
type ArmHit = { s: number; e: number; canon: string };
/**
 * Every arm name in a text, longest first, never overlapping: "chemo-
 * immunotherapy" inside "chemoimmunotherapy plus TRT" and "RT" inside
 * "RT+pembro" belong to the longer arm (eval6: LBA8005, NRG-GY020).
 */
function armHits(t: string, arms: ArmName[]): ArmHit[] {
  const all: ArmHit[] = [];
  for (const a of arms) for (const n of a.names) for (const h of t.matchAll(nameRe(n, a.loose?.includes(n)))) all.push({ s: h.index!, e: h.index! + h[0].length, canon: a.canon });
  for (const a of arms) for (const g of a.generic ?? []) for (const h of t.matchAll(genericRe(g))) all.push({ s: h.index!, e: h.index! + h[0].length, canon: a.canon });
  all.sort((x, y) => y.e - y.s - (x.e - x.s) || x.s - y.s);
  const out: ArmHit[] = [];
  for (const h of all) if (!out.some((o) => h.s < o.e && h.e > o.s)) out.push(h);
  return out.sort((x, y) => x.s - y.s);
}

// Standard abbreviations a source uses for an arm the card spells out.
const STANDARD_ALIASES: Record<string, string[]> = {
  chemoradiotherapy: ['crt', 'chemoradiation'],
  chemoradiation: ['crt', 'chemoradiotherapy'],
  chemotherapy: ['chemo', 'ct'],
  radiotherapy: ['rt', 'radiation'],
  'stereotactic body radiotherapy': ['sbrt', 'sabr'],
  observation: ['obs'],
};

// Spellings of one treatment word. A name is also matched with each other
// spelling ("radiation plus pembrolizumab" = "radiotherapy plus pembrolizumab",
// "RT+pembro" = "RT plus pembro"): eval6 NRG-GY020 lost its Result line over
// one word (Fable r3 B3).
const SPELLINGS: string[][] = [
  ['radiotherapy', 'radiation therapy', 'radiation', 'rt'],
  ['chemotherapy', 'chemo'],
  ['chemoradiotherapy', 'chemoradiation', 'crt'],
];
function spellings(name: string): string[] {
  let out = [name];
  for (const g of SPELLINGS) {
    const next = new Set(out);
    for (const n of out) for (const w of g) {
      const re = new RegExp(`(?<![\\w-])${escapeRe(w)}(?![\\w-])`);
      if (re.test(n)) for (const o of g) if (o !== w) next.add(n.replace(re, o));
    }
    out = [...next];
  }
  const plus = new Set(out);
  for (const n of out) {
    if (/\s*\+\s*/.test(n)) plus.add(n.replace(/\s*\+\s*/g, ' plus '));
    if (/\splus\s/.test(n)) plus.add(n.replace(/\s+plus\s+/g, '+'));
  }
  // "RT plus ADT" is also written "ADT plus RT" / "ADT + RT" (Opus r5 A8).
  for (const n of [...plus]) {
    const m = /^(.+?)\s*(\+|\splus\s)\s*(.+)$/.exec(n);
    if (m && !/\+|\splus\s/.test(m[3]!)) plus.add(`${m[3]}${m[2] === '+' ? '+' : ' plus '}${m[1]}`);
  }
  return [...plus];
}

export function armNames(arms: Array<{ name: string; aliases?: string[] }>): ArmName[] {
  return arms
    .map((a) => {
      const canon = normText(a.name).toLowerCase();
      const full = [a.name, ...(a.aliases ?? []), ...(STANDARD_ALIASES[canon] ?? [])].map((x) => normText(x).toLowerCase());
      // "RT alone" is "RT" in most sources (eval6: NRG-GY020 "73% for RT").
      const bare = canon.replace(/\s+(?:alone|only)$/, '').trim();
      // Only the bare name and its standard abbreviations, not the other
      // spellings: "radiation" in "radiation dermatitis" is no arm (Opus r6).
      const loose = bare !== canon ? spellings(bare).concat(STANDARD_ALIASES[bare] ?? []).filter((x) => !full.includes(x)) : [];
      const names = [...new Set([...full.flatMap(spellings), ...loose])].filter((x) => x.length >= 2);
      const generic = [...new Set(full.map((x) => GENERIC_GROUP.exec(x)?.[1]).filter((x): x is string => !!x))];
      return { canon, names, loose: loose.filter((x) => x.length >= 2), generic };
    })
    .filter((a) => a.names.length > 0);
}

// Bracketed detail ("(95% CI, 87.5 to 91.9)") does not end a clause: the arm
// after it still names the value before it (Fable r2 C1.1).
// Only statistical detail is masked: a bracket that holds the result itself
// ("(61.0% with A vs 28.6% with B)") or arm names ("(86% TOS; 64% DO-IMRT)")
// keeps its clause bounds.
const STAT_PAREN = /^\(\s*(?:(?:\d+(?:\.\d+)?\s*%?|\b(?:ci|c\.i\.|confidence|interval|iqr|range|n|p|to|hr|or|rr|sd|se)\b|[\[\],;:=<>≤≥–—\-.\s])+)\)$/i;
const maskParens = (t: string) => t.replace(/\([^()]*\)/g, (m) => (STAT_PAREN.test(m) ? ' '.repeat(m.length) : m));

/** The arm named nearest a position, within its clause; null when none is. */
function nearestArm(t: string, at: number, end: number, arms: ArmName[]): string | null {
  return nearestArmHit(t, at, end, arms)?.canon ?? null;
}
function nearestArmHit(t: string, at: number, end: number, arms: ArmName[]): ArmHit | null {
  const bounds = [...maskParens(t).matchAll(CLAUSE)].map((m) => m.index!);
  const cs = Math.max(0, ...bounds.filter((b) => b < at));
  const ce = Math.min(t.length, ...bounds.filter((b) => b >= end));
  // opus r12: not "the arm on the value's own line" (a PDF line break in
  // prose is arbitrary: "higher in the A group\n(92.0%) than in the B group"
  // gave 92.0 to B). An arm that FOLLOWS the value with only a statistic
  // bracket and "in the" / "with" between owns it: "... in the sentinel-node
  // biopsy-only group\n92.0% (95% CI ...) in the dissection group".
  const mp = maskParens(t);
  let best: { d: number; hit: ArmHit; post: boolean } | null = null;
  for (const hit of armHits(t, arms)) {
    const { s, e } = hit;
    if (e <= cs || s >= ce || (s < end && e > at)) continue;
    const d = s >= end ? s - end : at - e;
    const post = s >= end && /^[\s%]*(?:in|with|for|among)\s+(?:the\s+)?$/i.test(mp.slice(end, s));
    if (!best || (post && !best.post) || (post === best.post && d < best.d)) best = { d, hit, post };
  }
  return best?.hit ?? null;
}

// opus r14: an arm named as what patients did NOT get ("4.1% in women who did
// not receive radiotherapy", "4.1% without radiotherapy", "omission of
// radiotherapy") is read as "not that arm" (¬arm), on the card and in the
// quote alike: it agrees only with the same negation. nearestArm read it as
// the arm itself, so "4.1% with radiotherapy" passed.
// opus r15: also "not treated with", "not candidates for", "too frail for".
const NEGATED_ARM = /\b(?:no|not|non|without|never|omi(?:t|tt|ss)\w*|withh[eo]ld\w*|declin\w*|refus\w*|instead|rather|forgo\w*|skip\w*|avoid\w*|absence|ineligible|unfit|unsuitable|unable|frail\w*|contraindicat\w*|deferr?\w*|discontinu\w*|stopp\w*)(?:[\s-]+(?:of|the|a|an|any|to|for|with|than|receiv\w*|undergo\w*|underwent|get|got|given|have|had|treated|managed|offered|planned|candidates?|eligible|suitable|fit|further|adjuvant|postoperative|consolidative|whole[\s-]+breast|breast))*[\s-]*$/i;
const armNegated = (t: string, h: ArmHit) => NEGATED_ARM.test(t.slice(Math.max(0, h.s - 60), h.s));
// opus r15: the arm given at crossover or as salvage ("treated with SBRT at
// progression", "crossed over to SBRT", "salvage SBRT") was given to the
// OTHER arm's patients: read as "↻arm", which agrees only with the same reading.
const CROSSOVER_BEFORE = /\b(?:cross(?:ed|es|ing)?[\s-]*over\s+(?:to|onto)|crossed\s+to|salvage)\s+(?:the\s+)?$/i;
// r16: not a population's prior course ("SBRT after progression on
// osimertinib", "after failure of first-line therapy") and not "SBRT on
// progression-free survival": those name the arm itself.
const CROSSOVER_AFTER = /^\s+(?:at|on|after|upon|following)\s+(?:disease\s+)?(?:progression|relapse|recurrence|failure)(?![\w-])(?!\s+(?:on|of(?!\s+(?:the\s+)?disease\b)|after|with|during(?!\s+follow)|while|despite|to|under)\b)/i;
const armCrossover = (t: string, h: ArmHit) => CROSSOVER_BEFORE.test(t.slice(Math.max(0, h.s - 40), h.s)) || CROSSOVER_AFTER.test(t.slice(h.e, h.e + 40));
const readArm = (t: string, h: ArmHit) => (armNegated(t, h) ? `¬${h.canon}` : armCrossover(t, h) ? `↻${h.canon}` : h.canon);

// opus r14: "(4.1% v 1.3%)" (JCO style) is the same bare pair as "(4.1% vs 1.3%)";
// for the weak reading also "(4.1% compared with 1.3%)".
const VS_SEP = /(?:^|[^a-z])(?:vs\.?|versus|v\.?)(?=[^a-z]|$)/i;
const VS_SEP_WIDE = /(?:^|[^a-z])(?:vs\.?|versus|v\.?|compared\s+(?:with|to))(?=[^a-z]|$)/i;

/** opus r14: "4.1% vs 1.3%" with no bracket: two values of one unit either side of vs / versus / v / compared with. */
function bareVsRun(t: string, at: number, end: number, arms: ArmName[]): boolean {
  const unit = UNIT_OF(t, end);
  if (!unit) return false;
  const m = maskArms(t, arms);
  const SEP = String.raw`\s*(?:%|months?|mos?|years?|yrs?|gy)?\s*(?:\[[^\]]*\]|\([^()]*\))?\s*(?:vs\.?|versus|v\.?|compared\s+(?:with|to))\s*`;
  let v2: { at: number; end: number } | null = null;
  const after = new RegExp(`^(${SEP})(-?\\d*\\.?\\d+)`, 'i').exec(m.slice(end));
  // A bracket between that names an arm ("87.1% (adjuvant radiotherapy) versus 76.0% (observation)") labels the value: not bare.
  if (after && armHits(t.slice(end, end + after[1]!.length), arms).length === 0) v2 = { at: end + after[1]!.length, end: end + after[1]!.length + after[2]!.length };
  if (!v2) {
    const before = new RegExp(`(-?\\d*\\.?\\d+)(${SEP})$`, 'i').exec(m.slice(0, at));
    if (before && armHits(t.slice(at - before[2]!.length, at), arms).length === 0) v2 = { at, end };
  }
  if (!v2 || UNIT_OF(t, v2.end) !== unit) return false;
  // "92.1% (95% CI ...) vs 88.6% for SBRT": the second value carries its own arm label, so the pair is labelled, not bare.
  // opus r15: the unit may stand between ("12.4 vs 6.1 months with observation").
  const label = /^\s*(?:%|months?|mos?|years?|yrs?|gy)?\s*(?:\([^()]*\)\s*|\[[^\]]*\]\s*)?(?:(?:in|with|for|among|on)\s+)?(?:the\s+)?/i.exec(m.slice(v2.end))!;
  // r16: an arm LIST after the pair ("12.4 vs 6.1 months in the SBRT and
  // observation arms", "for SBRT vs observation") labels both values, not the second.
  return !armHits(t, arms).some((h) => h.s === v2!.end + label[0].length && !inArmList(t, h, arms));
}

// r16: an arm that stands in a coordinated arm list ("the SBRT and observation
// arms", "SBRT vs observation", "SBRT/observation") names the arms of a group of
// values, not the value nearest it. nearestArm gave 6.1 to SBRT in "12.4 vs 6.1
// months in the SBRT and observation arms".
// A bare comma is no join ("Compared with placebo, durvalumab ..." is a
// comparator and a subject), and nor is a list whose first arm follows a
// comparator word.
const ARM_LIST_JOIN = /^\s*(?:arms?|groups?|cohorts?)?\s*(?:,\s*(?:and|or)?|and|or|vs\.?|versus|v\.?|\/|&|compared\s+(?:with|to))\s*(?:the\s+)?$/i;
const BARE_COMMA = /^\s*(?:arms?|groups?|cohorts?)?\s*,\s*(?:the\s+)?$/i;
function armList(t: string, h: ArmHit, arms: ArmName[]): ArmHit[] | null {
  const hits = armHits(t, arms);
  const i = hits.findIndex((x) => x.s === h.s);
  if (i < 0) return null;
  let a = i;
  let b = i;
  while (a > 0 && ARM_LIST_JOIN.test(t.slice(hits[a - 1]!.e, hits[a]!.s))) a--;
  while (b < hits.length - 1 && ARM_LIST_JOIN.test(t.slice(hits[b]!.e, hits[b + 1]!.s))) b++;
  const list = hits.slice(a, b + 1);
  // A bare comma joins only inside a list closed by and / or / vs ("A, B, and C").
  const joinsOf = list.slice(1).map((x, k) => t.slice(list[k]!.e, x.s));
  if (joinsOf.length > 0 && joinsOf.every((j) => BARE_COMMA.test(j))) return null;
  if (joinsOf.length > 0 && BARE_COMMA.test(joinsOf[joinsOf.length - 1]!)) return null;
  const sStart = Math.max(0, ...[...t.slice(0, list[0]!.s).matchAll(/(?<!\d)\.(?!\d)|;|\n\n/g)].map((m) => m.index! + 1));
  if (COMPARATOR_LEAD.test(t.slice(sStart, list[0]!.s))) return null;
  return list.length >= 2 && new Set(list.map((x) => x.canon)).size === list.length ? list : null;
}
function inArmList(t: string, h: ArmHit, arms: ArmName[]): boolean {
  return armList(t, h, arms) !== null;
}
/** r16: the arm list a value is read against: its nearest arm, or the first arm after it (or the last before it) in its sentence, when that arm stands in a list. */
function listHitFor(t: string, at: number, end: number, arms: ArmName[]): ArmHit | null {
  const near = nearestArmHit(t, at, end, arms);
  if (near) return inArmList(t, near, arms) ? near : null;
  const ends = [...t.replace(/\([^()]*\)/g, (m) => '\u0001'.repeat(m.length)).matchAll(/(?<!\d)\.(?!\d)|;|:|\n\n/g)].map((m) => m.index!);
  const s0 = Math.max(0, ...ends.filter((e) => e < at).map((e) => e + 1));
  const s1 = Math.min(t.length, ...ends.filter((e) => e >= end));
  const hits = armHits(t, arms).filter((h) => h.s >= s0 && h.e <= s1);
  const next = hits.find((h) => h.s >= end);
  if (next && inArmList(t, next, arms)) return next;
  const prev = hits.filter((h) => h.e <= at).pop();
  if (prev && inArmList(t, prev, arms)) return prev;
  return null;
}
/**
 * r16: the value's arm from an arm list in its sentence, by order: "12.4 vs
 * 6.1 months in the SBRT and observation arms" (values before the list) or
 * "In the SBRT and observation arms, PFS was 60% and 40%" (values after it).
 * The k-th value of the unit is the k-th arm's; any other count binds nothing.
 */
function listOrder(t: string, at: number, end: number, h: ArmHit, arms: ArmName[]): string | 'unbound' {
  const list = armList(t, h, arms);
  if (!list) return 'unbound';
  const unit = UNIT_OF(t, end);
  const ends = [...t.replace(/\([^()]*\)/g, (m) => '\u0001'.repeat(m.length)).matchAll(/(?<!\d)\.(?!\d)|;|:|\n\n/g)].map((m) => m.index!);
  const ls = list[0]!.s;
  const le = list[list.length - 1]!.e;
  const before = at < ls;
  const from = before ? Math.max(0, ...ends.filter((e) => e < at).map((e) => e + 1)) : le;
  const to = before ? ls : Math.min(t.length, ...ends.filter((e) => e >= end));
  // Another arm named between the values and the list labels its own values.
  if (armHits(t.slice(from, to), arms).length > 0) return 'unbound';
  // A unitless number ("grade 3 + 4", a count) is no arm result here.
  if (!unit) return 'unbound';
  const region = maskArms(t, arms).slice(from, to).replace(/\([^()]*\)|\[[^\]]*\]/g, (m) => ' '.repeat(m.length));
  const vals = [...region.matchAll(NUM)].map((k) => ({ at: from + k.index!, end: from + k.index! + k[0].length })).filter((k) => UNIT_OF(t, k.end) === unit && !isTimepoint(t, k.at, k.end));
  const i = vals.findIndex((k) => k.at === at);
  if (i < 0) return 'unbound';
  // The values stand together as one run ("12.4 vs 6.1 months", "94.8% (...)
  // and 94.1%"), not on separate lines or endpoints.
  const RUN_GAP = /^\s*(?:%|months?|mos?|years?|yrs?|gy)?\s*(?:,\s*(?:and|or)?|and|or|vs\.?|versus|v\.?|\/|compared\s+(?:with|to))\s*$/i;
  for (let k = 1; k < vals.length; k++) if (!RUN_GAP.test(region.slice(vals[k - 1]!.end - from, vals[k]!.at - from))) return 'unbound';
  // "both the SBRT and observation arms", "the SBRT and observation arms
  // combined": one pooled population, so several values are not one per arm.
  // Values after the list that a coordinated noun comes first for ("acute and
  // late toxicity were 60% and 40%", "PFS and OS were ...") pair with it.
  const sStart = Math.max(0, ...ends.filter((e) => e < ls).map((e) => e + 1));
  const pooled =
    /\b(?:both|either|neither|each\s+of|across|pooled|combined)\s+(?:(?:the|of|patients?|in)\s+)*$/i.test(t.slice(sStart, ls)) ||
    /^\s*(?:arms?|groups?|cohorts?)?\s*(?:combined|pooled|together|overall(?!\s+(?:survival|response|rates?)\b))\b/i.test(t.slice(le));
  // Only the values' own line counts: a title "A vs B" over lines of
  // "mPFS NR vs 5.7m" / "ORR 70.2% vs 42.0%" (an X post) keeps its order.
  const gapToVals = t.slice(le, vals[0]!.at);
  const valLine = gapToVals.slice(gapToVals.lastIndexOf('\n') + 1);
  // A conjunction inside one endpoint ("grade 3 or higher", "progression or
  // death", "grade 3 and above") is not a second endpoint (Codex r18b).
  // A conjunction between two numbers ("grade 3 or 4") or a fixed phrase
  // ("head and neck", "progression or death") is one endpoint (Codex r18c).
  const oneEndpoint = valLine.replace(/\b(?:or|and)\s+(?:higher|greater|above|more|worse|death)\b|\bor\s+(?:any\s+)?(?:cause\s+)?death\b|\bhead\s+and\s+neck\b|\bnausea\s+and\s+vomiting\b|\bskin\s+and\s+subcutaneous\b|\bpneumonitis\s+or\s+radiation\s+pneumonitis\b|\b(?:local|loco-?regional)\s+(?:and|or)\s+distant\s+(?:progression|recurrence|failure|relapse)\b/gi, ' ');
  // A numbered timepoint is a noun too: "1-year and 2-year survival were 60% and
  // 40%" is two endpoints (Codex r19). A bare number ("grade 3 or 4") is not.
  const TP = String.raw`\d+(?:\.\d+)?\s*-?\s*(?:years?|yrs?|months?|mos?|weeks?|wks?|days?)\b`;
  const nounPair = !before && new RegExp(String.raw`(?:[a-z][\w-]*|${TP})\s+(?:and|or|vs\.?|versus|&)\s+(?:the\s+)?(?:[a-z]|${TP})`, 'i').test(oneEndpoint.replace(/^\s*(?:arms?|groups?|cohorts?)\b/i, ''));
  if (vals.length === list.length && (pooled || nounPair)) return 'unbound';
  if (vals.length === list.length) return readArm(t, list[i]!);
  // One value beside an "A and B" list is every listed arm's ("IBTR with 40+16Gy
  // and 48Gy stays below 5%"): it agrees only with the same list.
  const joins = list.slice(1).map((h, k) => t.slice(list[k]!.e, h.s));
  if (vals.length === 1 && joins.every((j) => /^\s*(?:arms?|groups?|cohorts?)?\s*(?:,\s*(?:and)?|and|&)\s*(?:the\s+)?$/i.test(j))) return `all:${list.map((h) => readArm(t, h)).sort().join('+')}`;
  // One value labelled by the first arm of "A vs / compared with B" ("60% with
  // SBRT compared with observation") is that arm's: B is the comparator.
  // Not "60% in the SBRT vs observation arms / trial" (the pair names one
  // population) and not a difference ("the PFS difference was 20% with SBRT
  // compared with observation") (r19).
  // A singular "arm / group / cohort" after B is B's own label ("compared with
  // the observation group"); only the plural names both arms (Codex r19).
  const collective = /^\s*(?:arms|groups|cohorts|trials?|stud(?:y|ies)|comparisons?|analys[ie]s|randomi[sz]ations?|populations?|settings?)\b/i.test(t.slice(le));
  const diffNoun = /\b(?:difference|reduction|improvement|benefit|gain|delta)\b/i.test(t.slice(sStart, at));
  if (vals.length === 1 && list.length === 2 && before && !pooled && !collective && !diffNoun && /^\s*(?:vs\.?|versus|v\.?|compared\s+(?:with|to))\s*(?:the\s+)?$/i.test(joins[0]!) && /^[\s%]*(?:months?|mos?|years?|yrs?|gy)?\s*(?:in|with|for|among)\s+(?:the\s+)?$/i.test(t.slice(end, ls))) return readArm(t, list[0]!);
  return 'unbound';
}

function nearestArmNoNumberBetween(masked: string, t: string, at: number, end: number, arms: ArmName[]): string | null {
  let best: { d: number; canon: string } | null = null;
  for (const { s: s0, e: e0, canon } of armHits(t, arms)) {
    const between = s0 >= end ? masked.slice(end, s0) : masked.slice(e0, at);
    if (/\d/.test(between)) continue;
    const d = s0 >= end ? s0 - end : at - e0;
    if (d >= 0 && (!best || d < best.d)) best = { d, canon };
  }
  return best?.canon ?? null;
}

function leadingArmHit(t: string, at: number, arms: ArmName[]): ArmHit | null {
  const start = Math.max(0, ...[...t.slice(0, at).matchAll(/;|\.(?!\d)\s/g)].map((m) => m.index! + m[0].length));
  const hits = armHits(t.slice(start, at), arms);
  const last = hits[hits.length - 1];
  if (!last) return null;
  const before = t.slice(start, start + last.s);
  const between = t.slice(start + last.e, at);
  // "Compared with SBRT, the control arm reached 70%" names the OTHER arm (Opus r6).
  if (/\b(?:compared|comparison|as|unlike|than|versus|contrast|relative)\s+(?:with|to)\s+(?:the\s+)?$/i.test(before)) return null;
  return /\b(?:with|in|for|after)\s+(?:the\s+)?$/i.test(before) && /^\s*,[^\d,;]{0,30}$/.test(between) ? { s: start + last.s, e: start + last.e, canon: last.canon } : null;
}
function leadingArm(t: string, at: number, arms: ArmName[]): string | null {
  return leadingArmHit(t, at, arms)?.canon ?? null;
}

/** Mask arm names (their digits are names, not values: "V12 10 cc"). */
function maskArms(t: string, arms: ArmName[]): string {
  let out = t;
  for (const { s, e } of armHits(t, arms)) out = out.slice(0, s) + out.slice(s, e).replace(/[\d.]/g, '#') + out.slice(e);
  return out;
}

// A per-arm RESULT: a rate (%) or a count of people or events. Statistics
// (p, HR, CI), timepoints and doses are not per-arm results.
function isArmResult(t: string, start: number, end: number): boolean {
  const before = t.slice(Math.max(0, start - 12), start);
  if (/(?:\bp\s*[=<>:]?\s*|\b(?:hr|or|rr|shr|ci)\b[^\d]{0,6})$/i.test(before)) return false;
  const after = t.slice(end, end + 14);
  // "95% CI" is a confidence level, not an arm's result (Codex v0.66 r3).
  if (/^\s*%\s*(?:ci\b|c\.i\.|confidence)/i.test(after)) return false;
  return /^\s*%/.test(after) || /^\s*(?:of\s+\d|patients?\b|pts?\b|men\b|women\b|events?\b|deaths?\b|participants?\b|months?\b|mos?\b|years?\b|yrs?\b|weeks?\b|days?\b)/i.test(after);
}

// A comparison inside one sentence: a sentence that names one arm but holds
// one of these may carry the other arm's value too ("improved OS from 40% to
// 60% with SBRT"), so its values are not all that arm's.
const COMPARISON = /\b(?:vs\.?|versus|compared|from|than|relative to|over)\b/i;

const normUnit = (u: string) => u.toLowerCase().replace(/^(month|mo)s?$/, 'months').replace(/^(year|yr)s?$/, 'years');
// opus r15: the first value of a pair takes its partner's unit ("6.1 vs 12.4
// months", "4.1 vs 1.3%"). With no unit of its own it was never read as one
// of a bare pair, so the arm nearest it (the comparator in "shorter with
// placebo than with durvalumab (16.4 vs 47.5 months)") took it.
const UNIT_OF = (t: string, end: number) => {
  const own = /^\s*(%|months?|mos?\b|years?|yrs?\b|gy\b)/i.exec(t.slice(end, end + 8))?.[1];
  if (own) return normUnit(own);
  const partner = /^\s*(?:vs\.?|versus|v\.?|and|compared\s+(?:with|to))\s*-?\d*\.?\d+\s*(%|months?|mos?\b|years?|yrs?\b|gy\b)/i.exec(t.slice(end, end + 40))?.[1];
  return partner ? normUnit(partner) : '';
};

function namedArms(t: string, arms: ArmName[]): Array<{ at: number; canon: string }> {
  const hits = armHits(t, arms).map((h) => ({ at: h.s, canon: h.canon }));
  // One entry per arm, first mention (an alias repeated later is the same arm).
  const out: typeof hits = [];
  for (const h of hits) if (!out.some((o) => o.canon === h.canon)) out.push(h);
  return out;
}

/**
 * The arm a quote (or its source sentence) gives the value at [at, end):
 * its clause's nearest arm; else, an order list ("x% and y% with A and B,
 * respectively", "x% vs y% (A vs B)"); else the one arm the text names when
 * it makes no comparison. 'unbound' when none of these reads it.
 */
function bindInText(t: string, at: number, end: number, arms: ArmName[], sent?: { s: string; off: number } | null): string | 'unbound' | 'blocked' | `weak:${string}` {
  const named = namedArms(t, arms);
  const unit = UNIT_OF(t, end);
  const valuesWithUnit = (from: number, to: number) =>
    [...maskArms(t, arms).slice(from, to).matchAll(NUM)].map((k) => ({ at: from + k.index!, end: from + k.index! + k[0].length })).filter((k) => UNIT_OF(t, k.end) === unit && !isTimepoint(t, k.at, k.end));
  // A table row under a header line that names the arms in order:
  // "Outcome SBRT Conventional RT" over "2-year local control (%) 85 70".
  const lineStart = t.lastIndexOf('\n', at) + 1;
  const lineEnd = t.indexOf('\n', end) < 0 ? t.length : t.indexOf('\n', end);
  // Only when the value's own line names no arm: a slide title naming both
  // arms over "19.0 months with SBRT" is not a header (Opus r6).
  const row0 = valuesWithUnit(lineStart, lineEnd);
  const lineHits = armHits(t.slice(lineStart, lineEnd), arms);
  // A row label may name an arm ("Crossover to SBRT 0 19"); a line that names
  // two arms, or an arm after its first value, is prose and binds by nearestArm.
  const prose = lineHits.length >= 2 || (row0.length > 0 && lineHits.some((h) => lineStart + h.s > row0[0]!.at));
  // A line that OPENS with an arm ("Observation arm: ...", "With SBRT, ...") is that arm's line, not a row (Opus r8).
  const owner = lineHits.length === 1 && /^\s*(?:(?:with|in|for|after|the)\s+)?$/i.test(t.slice(lineStart, lineStart + lineHits[0]!.s)) && /^\s*(?:arm|group|cohort)?\s*[:,]/i.test(t.slice(lineStart + lineHits[0]!.e, lineEnd));
  // A line that names ONE arm is a row only when its values form a numbers-only
  // tail ("Crossover to SBRT (%) 0 19"); "In the observation arm, median PFS
  // 7.4 months (95% CI ...)" is that arm's line (Opus r9).
  const numericTail = row0.length > 0 && /^[\d\s.,%()±=<>≤≥+\-–/]*$/.test(t.slice(row0[0]!.at, lineEnd));
  if (lineStart > 0 && !prose && (lineHits.length === 0 || numericTail)) {
    const row = row0;
    const lines = t.slice(0, lineStart - 1).split('\n');
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
      const hdr = namedArms(lines[i]!, arms);
      // opus r13: a header is labels, not prose cut at a PDF line break:
      // "Compared with observation, patients in the SBRT arm\nhad longer PFS
      // (60% vs 40%)" named observation first and gave it 60.
      if (hdr.length >= 2 && !/\d/.test(maskArms(lines[i]!, arms)) && !headerIsProse(lines[i]!, arms)) {
        const idx = row.findIndex((k) => k.at === at);
        // An owner line ("Observation: 7.4") is a row only when it fills every column.
        if (owner && row.length !== hdr.length) break;
        return row.length === hdr.length && idx >= 0 ? hdr[idx]!.canon : 'unbound';
      }
    }
  }
  // A column list from slide OCR: each arm label on its own line, its values
  // on the lines below it ("Upfront RT (n-102)\n65(63.7%)\n06 (5.8%)\n
  // Delayed RT (n-40)\n30 (75%)"). A value on a numbers-only line belongs to
  // the nearest arm label ABOVE it, never to the label after it (Fable r3 B2).
  {
    const valueLine = t.slice(lineStart, lineEnd);
    const VALUE_LINE = /^[\s\d.,()%<>≤≥=+\-–—/]*$/;
    // Value-like numbers on a line, outside brackets (a CI is not a value).
    // An "NR" / "NE" / dash cell holds a column's place (opus r10: "NR\n14.8" is 2 values).
    const SLOT_LINE = /^\s*(?:nr|ne|n\/?a|not\s+(?:reached|estimable)|[—–-])\s*(?:\([^)]*\)?)?\s*$/i;
    const lineValues = (line: string) => (SLOT_LINE.test(line) ? ['\u0000'] : line.replace(/\([^)]*\)?/g, ' ').match(/\d+(?:\.\d+)?/g) ?? []);
    const blockLine = (line: string) => !!line.trim() && (VALUE_LINE.test(line) || SLOT_LINE.test(line));
    if (lineStart > 0 && VALUE_LINE.test(valueLine)) {
      const above = t.slice(0, lineStart - 1).split('\n');
      // The value block this line sits in: value lines directly above it.
      let top = above.length;
      while (top > 0 && blockLine(above[top - 1]!)) top--;
      // A header list (ESAONA infographic: "ASANDEUTERTINIB / n=111 / VS /
      // OSIMERTINIB / n=113 / INTRACRANIAL RESPONSE / 95.5% / (89.8-98.5) /
      // 79.6%"): two or more arm labels with no value line between them, then
      // the values in the same order. The k-th value of the block is the
      // k-th arm's; any other count binds nothing (2026-12-11 checkpoint: the
      // nearest-label-above rule gave 95.5% to the wrong arm).
      const header: string[] = [];
      // opus r10: the order is read only when a "vs" line separates the arm
      // labels (an infographic). A KM legend or a bar legend lists the arms in
      // legend order while the OCR reads the values by position, so without a
      // separator two or more labels above the block bind nothing.
      let sep = false;
      let pending = false;
      for (let i = top - 1; i >= Math.max(0, top - 10); i--) {
        const line = above[i]!;
        if (blockLine(line) && lineValues(line).length > 0) break;
        const hits = namedArms(line, arms);
        if (hits.length === 1) {
          if (pending) sep = true;
          header.unshift(hits[0]!.canon);
        } else if (hits.length > 1) break;
        else if (header.length > 0 && /^\s*(?:vs\.?|versus)\s*$/i.test(line)) pending = true;
      }
      if (new Set(header).size >= 2) {
        if (!(sep && header.length === 2 && new Set(header).size === 2)) return 'unbound';
        const after = t.slice(lineStart).split('\n');
        const block: string[] = [...above.slice(top)];
        for (const line of after) {
          if (!blockLine(line)) break;
          block.push(line);
        }
        const vals = block.flatMap(lineValues);
        const target = t.slice(at, end);
        const idx = vals.indexOf(target);
        if (vals.length === header.length && idx >= 0 && vals.lastIndexOf(target) === idx) return header[idx]!;
        return 'unbound';
      }
      // A column list: each arm label on its own line, its values below it
      // ("Upfront RT (n-102)\n65(63.7%)\n06 (5.8%)\nDelayed RT (n-40)").
      // A value belongs to the nearest arm label ABOVE it (Fable r3 B2).
      for (let i = above.length - 1; i >= Math.max(0, above.length - 12); i--) {
        const hits = namedArms(above[i]!, arms);
        if (hits.length === 1) return hits[0]!.canon;
        if (hits.length > 1 || !above[i]!.trim()) break;
      }
    }
  }
  // Order lists come first: in "85% and 70% with A and B, respectively" the
  // arm nearest 70 is A, which is wrong.
  if (named.length >= 2) {
    // "IBTR-free survival (boost vs no-boost groups) of 97.1% (95% CI ...) vs
    // 96.3% (...) at 5 years, 94.1% vs 92.5% at 10 years": a bracket that holds
    // only the two arms and "vs" states the order of every "x vs y" pair after
    // it in the sentence (2026-12-11 full run, DCIS boost pooled analysis).
    {
      const hdr = orderHeaderBinding(t, at, end, arms, valuesWithUnit);
      if (hdr) return hdr;
    }
    // "(A vs B)" right after the values it labels.
    for (const p of t.matchAll(/\(([^()]*)\)/g)) {
      const inside = namedArms(p[1]!, arms);
      if (inside.length < 2 || p.index! < end) continue;
      const clauseStart = Math.max(0, ...[...maskParens(t).slice(0, p.index!).matchAll(/[;.](?!\d)/g)].map((m) => m.index! + 1));
      const vals = valuesWithUnit(clauseStart, p.index!);
      const i = vals.findIndex((k) => k.at === at);
      if (vals.length === inside.length && i >= 0) return inside[i]!.canon;
    }
    // "DO-IMRT vs TOS: mucositis (39% vs 10%)": an arm pair, then value pairs.
    const pair = new RegExp(`(${named.map((x) => arms.find((a) => a.canon === x.canon)!.names.map(escapeRe).join('|')).join('|')})\\s+(?:vs\\.?|versus)\\s+(${named.map((x) => arms.find((a) => a.canon === x.canon)!.names.map(escapeRe).join('|')).join('|')})`).exec(t);
    if (pair) {
      const canonOf = (nm: string) => arms.find((a) => a.names.includes(nm))?.canon;
      const [c1, c2] = [canonOf(pair[1]!), canonOf(pair[2]!)];
      for (const p of t.matchAll(/\(([^()]*)\)/g)) {
        if (p.index! > at || p.index! + p[0].length < end || p.index! < pair.index! + pair[0].length) continue;
        const inner = p[1]!;
        if (!VS_SEP.test(inner) || namedArms(inner, arms).length > 0) continue;
        // opus r13: "SBRT versus observation differed in oligometastatic relative to
        // oligoprogressive disease (60% vs 40%)": the bracket compares subgroups.
        const tail = t.slice(pair.index! + pair[0].length, p.index!).replace(/\([^()]*\)/g, (m) => '\u0001'.repeat(m.length));
        // opus r14: a tail that names an arm again ("Observation vs SABR:
        // progression was lower with SABR (19% vs 61%)") or crosses a
        // sentence end belongs to that later mention, not to the pair.
        if (armHits(tail, arms).length > 0 || /(?<![\d\u0001])\.(?!\d)|(?<!\u0001\s*);|\n\n/.test(tail)) break;
        // opus r14: 'blocked', not 'unbound': in the production (non-strict)
        // check an unbound value is vouched for by the nearest arm with no
        // number between, which gave x to the second arm of the pair.
        if (!pairTailClean(tail)) return 'blocked';
        const vals = valuesWithUnit(p.index!, p.index! + p[0].length);
        const i = vals.findIndex((k) => k.at === at);
        if (vals.length === 2 && i >= 0 && c1 && c2 && c1 !== c2) return i === 0 ? c1 : c2;
      }
    }
    if (/\brespectively\b/i.test(t)) {
      // A bracket that holds the value and its own "respectively" list is the
      // list: "BR was 79.6% (92% v 68.3% in the experimental v control arm,
      // respectively)" (2026-12-11 rerun, ARTO). Its arms must be the arms
      // named in it, in order.
      for (const p of t.matchAll(/\(([^()]*\brespectively\b[^()]*)\)/gi)) {
        const ps = p.index! + 1;
        const pe = ps + p[1]!.length;
        if (at < ps || end > pe) continue;
        const inside = namedArms(p[1]!, arms);
        // opus r11: a bracket that names NO arm ("higher with A than with B
        // (45% and 30%, respectively)") is the sentence's list: read it below.
        if (inside.length === 0) break;
        const vals = valuesWithUnit(ps, pe);
        const i = vals.findIndex((k) => k.at === at);
        return inside.length >= 2 && vals.length === inside.length && i >= 0 ? inside[i]!.canon : 'unbound';
      }
      // opus r14: the list is the value's own sentence, and its order is the
      // arm list the values point to ("60% and 40% with SBRT and observation,
      // respectively"), not the order the whole quote first names the arms
      // in ("Crossover from observation to SBRT was permitted; 2-year PFS
      // was 60% and 40% with SBRT and observation, respectively" gave 60 to
      // observation).
      const flatT = t.replace(/\([^()]*\)/g, (m) => '\u0001'.repeat(m.length));
      const ends = [...flatT.matchAll(/(?<!\d|\bvs|\bv|\be\.g|\bi\.e|\bal)\.(?!\d)|;|\n\n/g)].map((m) => m.index!);
      const s0 = Math.max(0, ...ends.filter((e) => e < at).map((e) => e + 1));
      const s1 = Math.min(t.length, ...ends.filter((e) => e >= end));
      const resp = t.slice(s0, s1).search(/\brespectively\b/i);
      // A sentence with no "respectively" is read by the rules below.
      if (resp >= 0) {
        const vals = valuesWithUnit(s0, s1);
        const i = vals.findIndex((k) => k.at === at);
        if (i < 0) return 'unbound';
        const distinct = (hs: ArmHit[]) => new Set(hs.map((h) => h.canon)).size === hs.length;
        const lastEnd = vals[vals.length - 1]!.end;
        const afterVals = armHits(t.slice(lastEnd, s0 + resp), arms);
        if (afterVals.length > 0) return afterVals.length === vals.length && distinct(afterVals) ? afterVals[i]!.canon : 'unbound';
        // "In the SBRT and observation arms, PFS was 60% and 40%, respectively",
        // "improved with durvalumab compared with placebo (57.0% and 43.5%,
        // respectively)": the arms before the values, standing together.
        const before = armHits(t.slice(s0, vals[0]!.at), arms);
        if (before.length !== vals.length || !distinct(before)) return 'unbound';
        const JOIN = /^\s*(?:(?:arms?|groups?|cohorts?|alone)\s*)?(?:,\s*(?:and|or)?|and|or|vs\.?|versus|\/|&|compared\s+(?:with|to)|relative\s+to|than(?:\s+with)?|over)\s*(?:(?:the|those|with|in|on|receiving|patients?)\s+)*$/i;
        for (let k = 1; k < before.length; k++) if (!JOIN.test(t.slice(s0 + before[k - 1]!.e, s0 + before[k]!.s))) return 'blocked';
        // opus r13: "Compared with placebo, durvalumab improved OS (57.0% and
        // 43.5%, respectively)": the arm named first is the comparator.
        // opus r14: 'blocked', so the production check's proximity fallback cannot vouch either.
        if (COMPARATOR_LEAD.test(t.slice(s0, s0 + before[0]!.s))) return 'blocked';
        return before[i]!.canon;
      }
    }
  }
  // opus r15: a difference between the arms ("improved PFS by 20%", "an absolute
  // difference of 20%", "a 2.8% absolute reduction") is no arm's result: it
  // agrees only with a difference on the card.
  // r16: with its direction: the arm the sentence says made the difference
  // ("SBRT improved PFS by 20%" is not "observation improved PFS by 20%").
  if (isDifference(t, at, end, arms)) return differenceReading(t, at, end, arms);
  // "improved OS from 40% to 60%": the arm beside it owns one value, not both.
  for (const f of t.matchAll(/\bfrom\s+-?[\d.]+\s*%?\s*(?:\([^)]*\)\s*)?to\s+-?[\d.]+\s*%?/g)) {
    if (at >= f.index! && end <= f.index! + f[0].length) return 'blocked';
  }
  // "15 (10%) of 155 in the experimental group": the arm the value's
  // denominator is in, even with another arm nearer before it (2026-12-11
  // rerun, PRIMARY2 PI-RADS rows).
  {
    const of = /^\s*%?\s*[)\]]?\s*of\s+\d+(?:\s+(?:participants?|patients?|pts?|men|women|evaluable|eligible))?\s+in\s+(?:the\s+)?/i.exec(t.slice(end));
    if (of) {
      const h = armHits(t, arms).find((x) => x.s === end + of[0].length);
      if (h) return h.canon;
    }
  }
  // r17: a bracket of arm-labelled values: "(no RNI, 9.4%; RNI, 8.1%; P = .62)".
  {
    const ll = labelListArm(t, at, end, arms, unit);
    if (ll) return ll;
  }
  // r17: a value run that ends in its arm: "14% and 8% in the fSRS arm and 10%
  // and 9% in the SRS arm" (Alliance A071801). The clause split at "and" left
  // 14 with no arm.
  {
    const run = valueRunArm(t, at, end, arms, unit);
    if (run) return run;
  }
  // opus r12: the ordered pair is read in the quote's SOURCE sentence. A
  // fragment ("sRT group (70% vs 54%)") cut after "higher in the aRT group
  // compared to the" names one arm and looks like its subject.
  // The quote keeps its own text (it may stop before a garbled "; P &amp;lt;");
  // the sentence before it is prefixed, and the arms the whole sentence names
  // are counted.
  const pair =
    sent === undefined
      ? orderedPair(t, at, end, arms)
      : sent && sent.s.slice(sent.off + at, sent.off + end) === t.slice(at, end)
        ? orderedPair(sent.s.slice(0, sent.off) + t, sent.off + at, sent.off + end, arms, sent.s.slice(sent.off + t.length))
        : null;
  if (pair) return pair;
  // opus r13: a value in a bare "(x vs y)" bracket that the ordered pair does
  // not read binds nothing. nearestArm would give x to the arm named just
  // before the bracket, which is the COMPARATOR in "A ... over B (x vs y)",
  // "omission of RT increased IBTR (4.1% vs 1.3%)" and every other sentence
  // the ordered pair refuses: a one-value card ("4.1% with RT") then passed.
  // The nearest arm is kept as a WEAK reading: it never vouches for the
  // card, but a card that puts x beside a different arm is still refused,
  // as before (a "4.2 Gy" dose is no arm result, so nothing else checks it).
  // opus r14: also "(4.1% v 1.3%)", "(4.1% compared with 1.3%)" and an
  // unbracketed "4.1% vs 1.3%" ("Omission of radiotherapy increased IBTR:
  // 4.1% vs 1.3%"; "SBRT vs observation: PFS 60% vs 40%" gave 60 to observation).
  // r16: the arm nearest the value stands in an arm list ("12.4 vs 6.1 months
  // in the SBRT and observation arms"): the list's order binds, or nothing does.
  // nearestArm gave 6.1 to SBRT, the first arm of the list.
  {
    const lh = listHitFor(t, at, end, arms);
    if (lh) return listOrder(t, at, end, lh, arms);
  }
  if (bareVsBracket(t, at, end, arms) || bareVsRun(t, at, end, arms)) {
    const n = nearestArm(t, at, end, arms);
    return n ? `weak:${n}` : 'unbound';
  }
  // opus r15: "With SBRT, observation-arm PFS was 40%": a hyphenated arm word
  // ("observation-arm", "placebo-treated") is no arm hit, so the one arm the
  // sentence does name took the value. Another arm named that way in the
  // value's sentence leaves the proximity readings below unread.
  {
    const ends = [...t.matchAll(/(?<!\d)\.(?!\d)|;|\n\n/g)].map((m) => m.index!);
    const s0 = Math.max(0, ...ends.filter((e) => e < at).map((e) => e + 1));
    const s1 = Math.min(t.length, ...ends.filter((e) => e >= end));
    const sentence = t.slice(s0, s1);
    const hyph = arms.filter((a) => a.names.some((n) => new RegExp(`(?<![\\w-])${namePattern(n)}-(?:arms?|groups?|cohorts?|treated|managed|assigned|randomi[sz]ed)\\b`, 'i').test(sentence)));
    const plain = new Set(armHits(sentence, arms).map((h) => h.canon));
    // r16: not when the arm labels the value right after it ("60% with SBRT
    // vs 40% in observation-arm patients"): that label is the value's own.
    const labelled = armHits(t, arms).some((h) => h.s >= end && /^[\s%]*(?:in|with|for|among)\s+(?:the\s+)?$/i.test(t.slice(end, h.s)) && !inArmList(t, h, arms));
    // ...and only when each hyphenated arm word itself labels a value ("vs 40% in observation-arm patients").
    // A bracket after the value ("40% (95% CI 30-50) in observation-arm
    // patients") does not break the label (Codex r18b).
    const hyphLabelsValue = hyph.every((a) => a.names.some((n) => new RegExp(`\\d\\s*%?\\s*(?:(?:months?|mos?|years?|yrs?)\\s+)?(?:\\([^()]*\\)\\s*)?(?:in|with|for|among)\\s+(?:the\\s+)?${namePattern(n)}-(?:arms?|groups?|cohorts?|treated|managed|assigned|randomi[sz]ed)\\b`, 'i').test(sentence)));
    if (!(labelled && hyphLabelsValue) && hyph.some((a) => !plain.has(a.canon))) return 'unbound';
  }
  const near = nearestArmHit(t, at, end, arms);
  if (near) return readArm(t, near);
  // "For low-intermediate risk, 95% control needed EQD2 90 Gy": the arm one
  // comma before the first value of its clause (no number between). Strict
  // mode (production since 2026-12-11) had no reading for it.
  const lead = leadingArmHit(t, at, arms);
  if (lead) return readArm(t, lead);
  if (named.length === 1 && !COMPARISON.test(t)) return readArm(t, armHits(t, arms)[0]!);
  return 'unbound';
}

/** A line that names arms inside a sentence ("Compared with observation, patients in the SBRT arm"), not a column header. */
/**
 * r17: a bracket whose ";" items each open with one arm and hold one value in
 * the value's unit ("(no RNI, 9.4%; RNI, 8.1%; P Z .62)"): the value is its
 * item's arm. A statistics item ("P = .62", "HR 0.5") may stand among them.
 * Two or more labelled items, each a different arm; anything else reads nothing.
 */
function labelListArm(t: string, at: number, end: number, arms: ArmName[], unit: string | null): string | null {
  for (const p of t.matchAll(/\(([^()]*)(?:\)|$)/g)) {
    const ps = p.index! + 1;
    const pe = ps + p[1]!.length;
    if (at < ps || end > pe) continue;
    let off = ps;
    const items: Array<{ s: number; e: number }> = [];
    for (const part of p[1]!.split(';')) {
      items.push({ s: off, e: off + part.length });
      off += part.length + 1;
    }
    const labelled: Array<{ hit: ArmHit; s: number; e: number }> = [];
    for (const it of items) {
      const part = t.slice(it.s, it.e);
      if (!part.trim() || /^\s*(?:p|hr|or|rr|ci|\d+(?:\.\d+)?\s*%\s*ci|hazard\s+ratio|odds\s+ratio)\b/i.test(part)) continue;
      const hs = armHits(part, arms);
      if (hs.length !== 1 || !/^\s*(?:the\s+)?$/i.test(part.slice(0, hs[0]!.s))) return null;
      const masked = blankStats(maskArms(part, arms));
      const vals = [...masked.matchAll(NUM)].filter((k) => UNIT_OF(part, k.index! + k[0].length) === unit);
      if (vals.length !== 1 || !/^\s*(?:arms?|groups?)?\s*[:,=]?\s*$/i.test(part.slice(hs[0]!.e, vals[0]!.index!))) return null;
      labelled.push({ hit: { ...hs[0]!, s: it.s + hs[0]!.s, e: it.s + hs[0]!.e }, s: it.s, e: it.e });
    }
    if (labelled.length < 2 || new Set(labelled.map((l) => l.hit.canon)).size !== labelled.length) return null;
    const mine = labelled.find((l) => at >= l.s && end <= l.e);
    return mine ? readArm(t, mine.hit) : null;
  }
  return null;
}

/**
 * r17: "14% and 8% in the fSRS arm": values of one unit joined by "and" / ","
 * and then "in / with / for / among (the) ARM", the arm closing its clause or
 * followed by the next value run ("and 10% ..."). Not an arm list ("in the
 * SBRT and observation arms").
 */
function valueRunArm(t: string, at: number, end: number, arms: ArmName[], unit: string | null): string | null {
  const RUN = /^\s*%?(?:\s*(?:,\s*(?:and\s+)?|and\s+)-?\d+(?:\.\d+)?\s*%?)*\s+(?:in|with|for|among)\s+(?:the\s+)?$/i;
  for (const h of armHits(t, arms)) {
    if (h.s < end) continue;
    const gap = t.slice(end, h.s);
    if (!RUN.test(gap)) return null;
    // Every number in the run is in the value's unit.
    const nums = [...gap.matchAll(NUM)];
    if (nums.some((k) => UNIT_OF(t, end + k.index! + k[0].length) !== unit)) return null;
    if (!/^\s*(?:arms?|groups?|cohorts?)?\s*(?:$|[;.)]|,\s*(?:and\s+)?-?\d|,\s*(?!(?:and\s+|or\s+)?(?:the\s+)?[a-z])|\band\s+-?\d)/i.test(t.slice(h.e)) || inArmList(t, h, arms)) return null;
    return readArm(t, h);
  }
  return null;
}

function headerIsProse(line: string, arms: ArmName[]): boolean {
  let r = line;
  for (const h of armHits(line, arms).reverse()) r = `${r.slice(0, h.s)} ${r.slice(h.e)}`;
  return /\b(?:the|a|an|with|compared|comparison|than|relative|patients?|participants?|in|was|were|had|has|have|who|of|and|to|for|on|after|from|by|received|receiving|showed|improved)\b|[,;]/i.test(r);
}

// Words a bare result bracket may hold besides its numbers: "(6.7 months [95%
// CI, 5.1-9.0] vs 13.4 months [...]; HR, 1.55; P = .34)". Any other word
// ("control 20%") can carry its own arm order, so the bracket is not read.
// r17: also "hazard ratio" / "odds ratio" spelled out (UNION, 2026-11-02).
const PAIR_FILLER = /\b(?:vs|versus|v|ci|c\.i\.|hr|or|rr|p|hazard|odds|ratio|months?|mos?|years?|yrs?|weeks?|wks?|days?|patients?|pts?|participants?|of|n)\b/gi;
// r17: a label before the bracket's first value: "(1 year rate 87% versus
// 81%)" (Alliance A071801), "(median OS 29 vs 20 months)", "(5-year EFS 91%
// vs 77%)". Only time and endpoint words: an arm-like word ("control 20% vs
// 30%") may carry its own order, and a label BETWEEN the values ("OS 60% vs
// PFS 40%") compares endpoints, so neither is read.
const PAIR_LEAD = /^\s*(?:(?:\d+(?:\.\d+)?[\s-]*(?:years?|yrs?|y|months?|mos?)\b|median|mean|estimated|actuarial|cumulative|incidence|rates?|probabilit(?:y|ies)|os|pfs|dfs|efs|mfs|dmfs|lc|lrc|lrr|css|orr|pcr)[\s,:-]*)+(?=\d)/i;
// r17: the statistics inside a result bracket, blanked before its values are
// counted: "[95% CI, 83.9-95.4]", "95%CI 34-57", "HR 1.17", "hazard
// ratio=0.33", "p=0.046". bareVsBracket blanks the same.
const blankStats = (s: string): string =>
  s
    // Only a bracket of statistics: "(60 [38%] vs 126 [43%])" keeps its values.
    .replace(/\[[^\]]*\]?/g, (m) => (/\b(?:ci|c\.i\.|iqr|range|hr|or|rr|p)\b|\d\s*[-–—]\s*\d/i.test(m) ? ' '.repeat(m.length) : m))
    .replace(/(?:\d+(?:\.\d+)?\s*%\s*)?\b(?:ci|c\.i\.|hr|or|rr|p|hazard\s+ratio|odds\s+ratio)\b(?:(?!\bvs\b|\bversus\b|\bv\b|\bcompared\b)[^;)])*/gi, (m) => ' '.repeat(m.length));
// opus r13: "A improved PFS over B", "A as opposed to B", "A in contrast to B", "A rather than / instead of B".
const PAIR_BETWEEN = /\b(?:compared|comparison|versus|vs\.?|than|relative|against|over|opposed|contrast|instead)\b/i;
const PAIR_BEFORE = /\b(?:compared|comparison|versus|vs\.?|than|relative|unlike|against|over|opposed|contrast|(?:inferior|superior|similar|equivalent|non-?inferior)\b[^,;:]{0,40}\bto)\b/i;
// opus r13: an arm right after one of these is the comparator, wherever the
// clause starts ("Compared with placebo, durvalumab ...").
const COMPARATOR_LEAD = /\b(?:compared|comparison|unlike|than|versus|vs\.?|contrast|relative|against|over|opposed)\s+(?:(?:with|to)\s+)?(?:(?:the|those|patients?|participants?|in|on|receiving|treated|with|given)\s+)*$/i;
// opus r13: between the arm(s) and the bracket, a second comparison means the
// bracket compares something else ("A compared with B was larger in HPV-
// positive than in HPV-negative patients (60% vs 40%)").
const TAIL_COMPARISON = /\b(?:(?<!\b(?:more|less|fewer|greater|rather)\s+)than|compared|comparison|relative|against|over|opposed|contrast|unlike)\b/i;

/**
 * A bare "(x vs y)" bracket after the arms that own it (2026-12-11 rerun):
 *  - "higher in the aRT group compared to the sRT group (70% vs 54%)":
 *    two arms before the bracket, in order, a comparison word between them;
 *    x is the first arm's, y the second's.
 *  - "the SIB-CRT group showed superior outcomes: DFS (70.8% vs 47.4%)" in a
 *    two-arm trial: the one arm named is the subject; x is its value, y the
 *    other arm's. Refused when a comparison word comes before the arm
 *    ("compared with A, ..."), which puts the other arm first.
 * The bracket must name no arm and hold exactly two values in the unit of
 * the value, either side of "vs"; anything else is not read here.
 */
// opus r12: a word before the arm that makes it NOT the subject ("omission of
// radiotherapy", "worse without SBRT", "patients who declined SBRT").
const PAIR_NEGATION = /\b(?:no|not|non|without|never|omi(?:t|tt|ss)\w*|withh[eo]ld\w*|declin\w*|refus\w*|instead|rather|forgo\w*|skip\w*|avoid\w*|absence|exclu\w*|except|ineligible|unfit|unsuitable|unable|contraindicat\w*|defer\w*|discontinu\w*|stopp\w*|outperform\w*|beat\w*|exceed\w*|surpass\w*|opposed|contrast)\b/i;
// opus r12: what may stand between the sentence (or its last comma) and the
// one named arm for that arm to be the subject: "the", "patients in the",
// "those randomised to". A verb ("Standard care outperformed SABR") is not.
// opus r13: "to" only as "randomised / assigned / allocated to": "inferior OS to
// durvalumab", "as opposed to SBRT" make the arm the comparator.
const SUBJECT_LEAD = /(?:^\s*|\b(?:in|with|within|for|among|after|following|receiving|received|undergoing|underwent|given|on|by|favou?ring)\s+|\b(?:randomi[sz]ed|randomly\s+assigned|assigned|allocated)\s+to\s+)(?:(?:the|a|an|all|those|patients?|participants?|pts|subjects?|men|women)\s+)*$/i;
// opus r12: a comparison between the one named arm and its bracket names a
// comparator that is not the trial's other arm ("the SBRT arm had higher PFS
// than in SABR-COMET (60% vs 45%)", "exceeded the historical benchmark").
// opus r13: also a change within the arm ("from baseline to 3 months", "from 2
// to 5 years", "before and after") and a crossover subgroup ("SBRT at progression").
// opus r15: also a change within the arm after or over its treatment ("improved
// pain response after treatment (60% vs 30%)", "post-treatment", "over time").
const PAIR_EXTERNAL = /\b(?:than|compared|comparison|relative|against|over|opposed|contrast|exceed\w*|surpass\w*|outperform\w*|benchmark\w*|historic\w*|previous\w*|prior|published|series|literature|similar\s+to|in\s+line\s+with|baseline|pre-?treatment|post-?treatment|after\s+(?:the\s+)?(?:treatment|therapy|radiotherapy|radiation|irradiation|surgery|completion|intervention)|before|from|at\s+(?:progression|relapse|recurrence)|cross(?:ed|ing)?[\s-]*over)\b/i;
// opus r12: "in men and women (60% vs 58%)", "at 2 and 5 years (60% vs 41%)":
// the bracket compares subgroups or times, not the arms. "and" after a
// previous result bracket ("DFS (...), OS (...), and LRFS (...)") is a list.
const afterComma = (s: string) => s.slice(Math.max(s.lastIndexOf(','), s.lastIndexOf(':')) + 1);
// After the bracket only an outside comparator or a baseline counts: "from"
// there is ordinary prose ("(17.5% versus 1.4%), driven by proctitis arising from treatment").
const AFTER_EXTERNAL = /\b(?:than|compared|comparison|relative|against|exceed\w*|surpass\w*|outperform\w*|benchmark\w*|historic\w*|previous\w*|prior|published|series|literature|favou?rabl\w*|similar\s+to|in\s+line\s+with|baseline|pre-?treatment)\b/i;
// opus r14: rule (b)'s positive forms.
const COMP_WORDS = 'higher|lower|more|less|fewer|greater|better|worse|superior|inferior|longer|shorter|increased|decreased|reduced|improved|prolonged|elevated|frequent(?:ly)?|common|likely';
const COMPARATIVE = new RegExp(`\\b(?:${COMP_WORDS}|favou?r\\w*)\\b`, 'i');
const SUBJECT_FORM = /^\s*(?:(?:the|all)\s+)?(?:(?:patients?|participants?|pts|those|men|women|subjects?)\s+(?:who\s+(?:were\s+)?)?(?:in|on|receiving|received|treated\s+with|given|randomi[sz]ed\s+to|randomly\s+assigned\s+to|assigned\s+to|allocated\s+to|undergoing|underwent)\s+(?:the\s+)?)?$/i;
const RESULT_IN_FORM = new RegExp(`\\b(?:was|were|is|are|occurred|remained|appeared)\\s+(?:(?:also|significantly|numerically|statistically|substantially|markedly|slightly|much|far|more|less)\\s+)*(?:${COMP_WORDS})\\s+(?:(?!(?:in|with|for|among|at|on|of|after|during|by)\\b)[\\w-]+\\s+){0,2}?(?:in|with|for|among)\\s+(?:the\\s+)?$`, 'i');
const FAVOURING_FORM = /\bfavou?r(?:ing|s|ed)\s+(?:the\s+)?$/i;
const ENDPOINT_IN_FORM = /^[^,;:]*\s(?:in|with|for|among)\s+(?:the\s+)?$/i;
const ENDPOINT_WORD = /\b(?:control|survival|os|pfs|dfs|mfs|efs|lc|lrc|response|recurrence|relapse|progression|failure|toxicit\w*|adverse|events?|mortality|death|quality|qol|pain|incontinence|function)\b/i;
const PEOPLE = /\b(?:patients?|participants?|pts|those|men|women|subjects?|individuals|responders?|survivors?)\b/i;
// A subgroup named before the arm: people with a qualifier, or a subgroup noun.
const LEAD_SUBGROUP = /\b(?:patients?|participants?|pts|men|women|those|subjects?|individuals|cases)\s+(?:with|without|aged|age|whose|having|older|younger|over|under|above|below|deemed|considered|at\s+(?:high|low)|who\s+(?!(?:were\s+)?(?:randomi[sz]ed|assigned|allocated|treated|given|in\b)|received|underwent))|\b(?:responders?|non-?responders?|survivors?|completers?|subgroups?|subsets?|strat(?:um|a)|frail\w*|elderly|older|younger|adherent|compliant|interruptions?|delays?)\b/i;
const PAIR_SPLIT = /\b(?:and|or|vs\.?|versus|between|whereas|while|but)\b/gi;

/**
 * The text between the last arm and its bracket (brackets blanked to \u0001)
 * leaves the bracket comparing the arms: no "and" / "or" / comma that starts a
 * subgroup or a new clause (a list after a result bracket is allowed), and no
 * second comparison ("than in HPV-negative patients").
 */
function pairTailClean(tail: string): boolean {
  for (const w of tail.matchAll(PAIR_SPLIT)) if (!/\u0001\s*,?\s*$/.test(tail.slice(0, w.index!))) return false;
  for (const c of tail.matchAll(/,/g)) if (!/\u0001\s*$/.test(tail.slice(0, c.index!))) return false;
  return !TAIL_COMPARISON.test(tail) && !TAIL_SUBGROUP.test(tail);
}
// opus r13: a qualifier after the arm that names a subgroup of it ("patients in
// the durvalumab arm with high PD-L1 expression", "in the SBRT arm who
// completed treatment"): the bracket may compare that subgroup with the rest.
// "who" alone is not one: "fewer patients in the SBRT arm who experienced a
// decline (35% versus 44%)" is the outcome (NRG-GU005).
const TAIL_SUBGROUP = /\b(?:subgroups?|subsets?|strat(?:um|a)|aged|older|younger|elderly|positive|negative|high|low|expression|status|mutant|mutated|wild-?type|responders?|non-?responders?|complet(?:ed|ers?|ing)|adherent|compliant)\b|[≥≤<>]/i;

/** Is the value inside a bracket that names no arm and holds two values in its unit, either side of "vs"? */
function bareVsBracket(t: string, at: number, end: number, arms: ArmName[]): boolean {
  const unit = UNIT_OF(t, end);
  for (const p of t.matchAll(/\(([^()]*)(?:\)|$)/g)) {
    const ps = p.index! + 1;
    const pe = ps + p[1]!.length;
    if (at < ps || end > pe) continue;
    if (namedArms(p[1]!, arms).length > 0) return false;
    // The statistics are blanked: "[95% CI 2.4%-5.7%]", "95% CI 50-70", "HR 0.5", "p = .01".
    const blank = (m: string) => ' '.repeat(m.length);
    const inner = maskArms(t, arms)
      .slice(ps, pe)
      .replace(/\[[^\]]*\]?/g, blank)
      .replace(/(?:\d+(?:\.\d+)?\s*%\s*)?\b(?:ci|c\.i\.|hr|or|rr|p)\b(?:(?!\bvs\b|\bversus\b|\bv\b|\bcompared\b)[^;)])*/gi, blank);
    const vals = [...inner.matchAll(NUM)]
      .map((k) => ({ at: ps + k.index!, end: ps + k.index! + k[0].length }))
      .filter((k) => UNIT_OF(t, k.end) === unit && !isTimepoint(t, k.at, k.end));
    const i = vals.findIndex((k) => k.at === at);
    return vals.length === 2 && i >= 0 && VS_SEP_WIDE.test(t.slice(vals[0]!.end, vals[1]!.at));
  }
  return false;
}

function orderedPair(t: string, at: number, end: number, arms: ArmName[], rest = ''): string | null {
  const unit = UNIT_OF(t, end);
  const valuesWithUnit = (from: number, to: number) =>
    [...maskArms(t, arms).slice(from, to).matchAll(NUM)].map((k) => ({ at: from + k.index!, end: from + k.index! + k[0].length })).filter((k) => UNIT_OF(t, k.end) === unit && !isTimepoint(t, k.at, k.end));
  for (const p of t.matchAll(/\(([^()]*)(?:\)|$)/g)) {
    const ps = p.index! + 1;
    const pe = ps + p[1]!.length;
    if (at < ps || end > pe) continue;
    const inner = p[1]!;
    if (namedArms(inner, arms).length > 0) return null;
    if (!/^[\s\d.%,;:=<>≤≥\-–—[\]/+±]*$/.test(inner.replace(PAIR_LEAD, ' ').replace(PAIR_FILLER, ' '))) return null;
    const masked = blankStats(maskArms(t, arms).slice(ps, pe));
    const vals = [...masked.matchAll(NUM)]
      .map((k) => ({ at: ps + k.index!, end: ps + k.index! + k[0].length }))
      .filter((k) => UNIT_OF(t, k.end) === unit && !isTimepoint(t, k.at, k.end));
    const i = vals.findIndex((k) => k.at === at);
    if (vals.length !== 2 || i < 0) return null;
    if (!VS_SEP.test(t.slice(vals[0]!.end, vals[1]!.at))) return null;
    // The sentence before the bracket, brackets blanked so their ";" does not cut it.
    const flat = t.slice(0, p.index!).replace(/\([^()]*\)/g, (m) => '\u0001'.repeat(m.length));
    // A footnote mark ("benchmark.1 The OS curves") also ends a sentence.
    const ss = Math.max(0, ...[...flat.matchAll(/;|\.(?!\d)|(?<=[a-z)\]])\.\d{1,3}(?=\s)|\n\n/g)].map((m) => m.index! + m[0].length));
    // The arms this sentence names: from its start, through the source text after the quote.
    const namedCount = namedArms(`${t.slice(ss)}\n${rest.split(/(?<!\d)\.(?!\d)|;|\n\n/)[0]}`, arms).length;
    const hits = armHits(t.slice(ss, p.index!), arms);
    const last = hits[hits.length - 1];
    // "In patients treated with SBRT, the HPV-positive subgroup had better
    // PFS (60% vs 40%)": a comma clause after the arm has its own subject.
    // A comma after a result bracket is a list ("DFS (...), OS (...)").
    if (last && !pairTailClean(flat.slice(ss + last.e, p.index!))) return null;
    if (hits.length === 2 && hits[0]!.canon !== hits[1]!.canon) {
      // opus r13: "Compared with placebo, durvalumab improved OS (x vs y)": the
      // comparator is named first, then a comma, then the subject arm; x is the
      // subject's. (The fix stopped giving x to the nearest arm, so without
      // this the commonest abstract sentence lost its reading.)
      const lead0 = flat.slice(ss, ss + hits[0]!.s);
      const mid = flat.slice(ss + hits[0]!.e, ss + hits[1]!.s);
      if (COMPARATOR_LEAD.test(lead0) && !/[,;:]/.test(lead0.replace(/^\s*(?:in\s+)?(?:compared|comparison|relative|unlike|contrast|versus|vs\.?)\b/i, '').slice(0, -1)) && /^\s*(?:(?:arm|group|alone)\s*)?,\s*(?:(?:the|a|an|all|those|patients?|participants?|pts|men|women|in|on|with|receiving|treated|given|(?:randomi[sz]ed|assigned|allocated)\s+to)\s+)*$/i.test(mid) && !PAIR_NEGATION.test(mid)) {
        // opus r14: the comparator may follow the bracket here too ("Compared
        // with placebo, durvalumab (57.0% vs 66.3%) fell short of the PACIFIC benchmark").
        if (AFTER_EXTERNAL.test(`${t.slice(p.index! + p[0].length)} ${rest}`.split(/(?<!\d)\.(?!\d)|;|\n\n/)[0]!.replace(/\([^()]*\)/g, ' '))) return null;
        return i === 0 ? hits[1]!.canon : hits[0]!.canon;
      }
      const lead = afterComma(flat.slice(ss, ss + hits[0]!.s));
      // r17: "not different between active surveillance and standard surgery
      // (50% vs. 54%)" (SANO): the arms in a "between A and B" pair, in order.
      if (/\bbetween\s+(?:the\s+)?$/i.test(lead) && /^\s*(?:arms?|groups?|cohorts?)?\s*and\s+(?:the\s+)?$/i.test(mid)) {
        if (PAIR_NEGATION.test(lead.replace(/\bnot?\b/gi, ' ')) || PAIR_EXTERNAL.test(lead)) return null;
        if (AFTER_EXTERNAL.test(`${t.slice(p.index! + p[0].length)} ${rest}`.split(/(?<!\d)\.(?!\d)|;|\n\n/)[0]!.replace(/\([^()]*\)/g, ' '))) return null;
        return hits[i]!.canon;
      }
      if (!PAIR_BETWEEN.test(t.slice(ss + hits[0]!.e, ss + hits[1]!.s))) return null;
      if (PAIR_BEFORE.test(lead) || PAIR_NEGATION.test(lead)) return null;
      return hits[i]!.canon;
    }
    if (arms.length === 2 && namedCount === 1 && hits.length >= 1 && hits.every((h) => h.canon === hits[0]!.canon)) {
      // "Compared with surveillance, the SBRT arm (60% vs 40%)": the part
      // before the comma does not change who the subject is. No mention of
      // the arm may be negated or compared; the last one must be the subject.
      const leadOf = (h: ArmHit) => afterComma(flat.slice(ss, ss + h.s));
      if (hits.some((h) => PAIR_BEFORE.test(leadOf(h)) || PAIR_NEGATION.test(leadOf(h))) || !SUBJECT_LEAD.test(leadOf(last!))) return null;
      if (PAIR_EXTERNAL.test(flat.slice(ss + last!.e, p.index!))) return null;
      // opus r14: the unnamed comparator is taken to be the other arm, so the
      // sentence must say so in a form that leaves nothing else to compare.
      // The WHOLE sentence before the arm is read, not only the part after
      // its last comma: "Compared with prior surgical series, local control
      // in the SBRT arm ...", "At 5 versus 2 years, PFS in the SBRT arm ...",
      // "Relative to the PACIFIC benchmark, OS in the durvalumab arm ..."
      // each gave y to the other arm. A subgroup before the arm ("patients
      // with treatment interruptions in the SBRT arm", "responders in the
      // durvalumab arm", "patients aged ≥70 years in") is refused too.
      const whole = flat.slice(ss, ss + last!.s);
      if (PAIR_BEFORE.test(whole) || PAIR_NEGATION.test(whole) || PAIR_EXTERNAL.test(whole) || LEAD_SUBGROUP.test(whole)) return null;
      const lead1 = afterComma(whole);
      const tail1 = flat.slice(ss + last!.e, p.index!);
      // The arm is the subject ("the SIB-CRT group showed superior ...",
      // "patients in the aRT group reported a higher ..."), or the result is
      // stated as higher / lower IN the arm ("adverse events were higher in
      // the radiotherapy arm"), or "favoring arm A". A subject needs a
      // comparative after it.
      const subject = SUBJECT_FORM.test(lead1) || (ENDPOINT_IN_FORM.test(lead1) && ENDPOINT_WORD.test(lead1) && !PEOPLE.test(lead1));
      if (!(subject && COMPARATIVE.test(tail1)) && !RESULT_IN_FORM.test(lead1) && !FAVOURING_FORM.test(lead1)) return null;
      // "SBRT more than doubled median PFS (6 vs 12 months)": a multiplier puts no order on the pair.
      if (/\b(?:doubl|halv|tripl|quadrupl)\w*/i.test(tail1)) return null;
      // opus r13: "Local control in the SBRT arm (95% vs 85%) compared favourably
      // with prior series": the comparator may follow the bracket.
      const after = `${t.slice(p.index! + p[0].length)} ${rest}`.split(/(?<!\d)\.(?!\d)|;|\n\n/)[0]!;
      if (AFTER_EXTERNAL.test(after.replace(/\([^()]*\)/g, ' '))) return null;
      return i === 0 ? hits[0]!.canon : arms.find((a) => a.canon !== hits[0]!.canon)!.canon;
    }
    return null;
  }
  return null;
}

const DIFFERENCE = 'the difference between arms';
/** opus r15: "by 20%", "difference of 20%", "20% absolute reduction", "20 percentage points": a difference between arms. */
function isDifference(t: string, at: number, end: number, arms: ArmName[], onCard = false): boolean {
  const before = t.slice(Math.max(0, at - 48), at);
  const after = t.slice(end, end + 32);
  // The card's own wording is read wider ("the absolute OS gain with IMNI was
  // 4.2%"); in a quote an arm between the noun and the value makes it that
  // arm's change ("the difference was higher with leuprolide of 56").
  const noun = onCard
    ? /\b(?:difference|reduction|improvement|benefit|gain)\b(?:[^,;.%\d]{0,40}?(?:\bof|\bwas|\bis|=|:))?\s*(?:an?\s+)?(?:approximately\s+|about\s+)?$/i.exec(before)
    : /\b(?:difference|reduction|improvement|benefit|gain)\b[^,;:.%\d]{0,40}?\bof\s+(?:an?\s+)?(?:approximately\s+|about\s+)?$/i.exec(before);
  return (
    /\bby\s+(?:an?\s+)?(?:absolute\s+|relative\s+)?(?:approximately\s+|about\s+|nearly\s+|almost\s+)?$/i.test(before) && /\b(?:improv\w*|reduc\w*|increas\w*|decreas\w*|lower\w*|rais\w*|prolong\w*|extend\w*|shorten\w*|cut\w*|halv\w*|difference|reduction|improvement|benefit|gain|increase|decrease|change|delta)\b/i.test(before)
  ) ||
    (!!noun && (onCard || armHits(noun[0], arms).length === 0)) ||
    /^\s*%?\s*(?:absolute|relative|percentage[\s-]+points?|points?\b|pp\b)/i.test(after);
}

/**
 * r16: a difference reading carries its direction: "Δ:<arm>" for the one arm
 * the value's sentence names as the subject of the change (an arm after a
 * comparator word, "over SBRT", "compared with placebo", is the reference, not
 * the subject), or plain DIFFERENCE when the sentence names none or several.
 * b6420ce read every difference as one token, so "SBRT improved PFS by 20%"
 * vouched for "Observation improved PFS by 20%".
 */
function differenceReading(t: string, at: number, end: number, arms: ArmName[]): string {
  const ends = [...t.matchAll(/(?<!\d)\.(?!\d)|;|\n\n/g)].map((m) => m.index!);
  const s0 = Math.max(0, ...ends.filter((e) => e < at).map((e) => e + 1));
  const s1 = Math.min(t.length, ...ends.filter((e) => e >= end));
  // An arm is the reference when a comparison word stands between it and the
  // arm before it (or the sentence start): "60% with SBRT vs 40% with
  // observation, an absolute difference of 20%" is SBRT's difference.
  const hs = armHits(t.slice(s0, s1), arms);
  const subj = new Set(
    hs
      .filter((h, i) => !COMPARATOR_LEAD.test(t.slice(s0, s0 + h.s)) && !/\b(?:vs\.?|versus|compared|than|over|relative|against)\b/i.test(t.slice(s0 + (i > 0 ? hs[i - 1]!.e : 0), s0 + h.s)))
      .map((h) => readArm(t, { s: s0 + h.s, e: s0 + h.e, canon: h.canon })),
  );
  return subj.size === 1 ? `${DIFFERENCE}:${[...subj][0]}` : DIFFERENCE;
}

/**
 * An arm-order bracket before value pairs: "(A vs B) of x vs y at 5 years,
 * x2 vs y2 at 10 years". The bracket holds the two arms, "vs" and at most a
 * group word; the values after it up to the sentence end, outside brackets
 * and in the value's unit, must alternate "x vs y" exactly (a "vs" inside
 * each pair, none between pairs), and no arm may be named between the
 * bracket and the value. Anything else reads nothing here.
 */
function orderHeaderBinding(
  t: string,
  at: number,
  end: number,
  arms: ArmName[],
  valuesWithUnit: (from: number, to: number) => Array<{ at: number; end: number }>,
): string | null {
  for (const p of t.matchAll(/\(([^()]*)\)/g)) {
    const pe = p.index! + p[0].length;
    if (pe > at) break;
    const inner = p[1]!;
    const hits = armHits(inner, arms);
    if (hits.length !== 2 || hits[0]!.canon === hits[1]!.canon) continue;
    const left = inner.slice(0, hits[0]!.s);
    const mid = inner.slice(hits[0]!.e, hits[1]!.s);
    const right = inner.slice(hits[1]!.e);
    if (left.trim() || !/^\s*(?:vs\.?|versus|v\.?)\s*$/i.test(mid) || !/^\s*(?:groups?|arms?|cohorts?|patients)?\s*$/i.test(right)) continue;
    const after = t.slice(pe, at);
    if (/;|(?<!\bvs?)\.(?!\d)\s|\.$/.test(after) || armHits(after, arms).length > 0) continue;
    // The sentence end after the value ("vs." is no sentence end).
    const tail = t.slice(end);
    const stop = /;|(?<!\bvs?)\.(?!\d)(?:\s|$)/.exec(tail);
    const sEnd = stop ? end + stop.index : t.length;
    const inBracket = (i: number) => {
      const before = t.slice(pe, i);
      return (before.match(/\(/g) ?? []).length > (before.match(/\)/g) ?? []).length;
    };
    // An arm named after the bracket in the same sentence ("40% vs 60% in the
    // observation and SBRT arms, respectively") labels the values itself.
    // Only an arm that labels the values: before the last value, right after it
    // ("... 60% in the observation and SBRT arms"), or a "respectively" list.
    // "..., and toxicity was low with SBRT" does not (r19).
    {
      const later = armHits(t.slice(pe, sEnd), arms).map((h) => ({ ...h, s: h.s + pe, e: h.e + pe }));
      const all = valuesWithUnit(pe, sEnd);
      const lastEnd = all.length > 0 ? all[all.length - 1]!.end : pe;
      if (/\brespectively\b/i.test(t.slice(pe, sEnd)) || later.some((h) => h.s < lastEnd || /^[\s%]*(?:(?:months?|mos?|years?|yrs?)\s+)?(?:\([^()]*\)\s*)?(?:in|with|for|among)\s+(?:the\s+)?$/i.test(t.slice(lastEnd, h.s)))) return null;
    }
    const vals = valuesWithUnit(pe, sEnd).filter((k) => !inBracket(k.at));
    if (vals.length < 2 || vals.length % 2 !== 0) return null;
    const isVs = (a: number, b: number) => /(?:^|[^a-z])(?:vs\.?|versus|v\.?)(?=[^a-z]|$)/i.test(t.slice(a, b).replace(/\([^()]*\)/g, ' '));
    for (let k = 0; k + 1 < vals.length; k++) {
      const vs = isVs(vals[k]!.end, vals[k + 1]!.at);
      if (k % 2 === 0 ? !vs : vs) return null;
    }
    const i = vals.findIndex((k) => k.at === at);
    if (i < 0) return null;
    return (i % 2 === 0 ? hits[0] : hits[1])!.canon;
  }
  return null;
}

/** "5-year OS", "at 24 months", "follow-up of 9 years": a time, not an arm's result. */
function isTimepoint(t: string, at: number, end: number): boolean {
  const after = t.slice(end, end + 12);
  if (/^\s*-\s*(?:years?|yrs?|months?|mos?|weeks?|wks?|days?|y|m)\b/i.test(after)) return true;
  if (!/^\s*(?:years?|yrs?|months?|mos?|weeks?|wks?|days?)\b/i.test(after)) return false;
  const before = t.slice(Math.max(0, at - 30), at);
  // "stabilised from 12 months" is a timepoint; "from 12 months to 18 months"
  // is a change of value, read by the from-to rule (r18b).
  // Only a from-phrase that names when something starts ("stabilised from 12
  // months", "from 12 months onwards"): "up from 12 months with observation"
  // is a value and is checked (r19).
  const startsFrom = /\b(?:stabili[sz]\w*|plateau\w*|persist\w*|sustain\w*|maintain\w*|start\w*|begin\w*|emerg\w*|apparent|evident)\s+(?:\w+\s+){0,2}?from\s*$/i.test(before) || /^\s*(?:years?|yrs?|months?|mos?|weeks?|wks?|days?)\s+on(?:wards?)?\b/i.test(t.slice(end, end + 24));
  if (/\bfrom\s*$/i.test(before) && startsFrom && !/\bto\s+-?\d/i.test(t.slice(end).split(/;|\.(?!\d)/)[0] ?? '')) return true;
  return /\b(?:at|by|within|after|beyond|over|through|to|until|up to|first|of follow-?up|follow-?up(?: of)?|f\/u|followed(?: up)? for)\s*(?:a\s+)?(?:median\s+(?:of\s+)?)?$/i.test(before) || /\bfollow-?up\b|\bf\/u\b/i.test(before);
}

// The source with whitespace collapsed, once per context: a quote that
// crosses a PDF line break is still found (Fable r2 C1.1, SENOMAC).
const flatCache = new WeakMap<GroundCtx, string>();
function flatSource(ctx: GroundCtx): string {
  let f = flatCache.get(ctx);
  if (f === undefined) {
    f = ctx.sourceLines.split('\n').map((l) => normText(l).toLowerCase()).join('\n').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/([a-z])-\n(?=[a-z])/g, '$1-');
    flatCache.set(ctx, f);
  }
  return f;
}
/** The source sentence around a quote (line breaks inside it ignored), and the quote's offset in it. */
function sentenceAround(q: string, ctx: GroundCtx): { s: string; off: number } | null {
  const src = flatSource(ctx);
  const needle = q.replace(/\s+/g, ' ').trim();
  if (!needle) return null;
  const re = new RegExp(escapeRe(needle).replace(/ /g, '\\s+'));
  const m = re.exec(src);
  if (!m) return null;
  const i = m.index;
  const end = i + m[0].length;
  const startMarks = ['. ', '? ', '.\n', '\n\n', '␞'].map((x) => src.lastIndexOf(x, i - 1)).filter((x) => x >= 0);
  const a = Math.max(i - 400, startMarks.length ? Math.max(...startMarks) + 1 : 0, 0);
  const endMarks = ['. ', '? ', '.\n', '\n\n', '␞'].map((x) => src.indexOf(x, end)).filter((x) => x >= 0);
  const b = Math.min(end + 400, endMarks.length ? Math.min(...endMarks) + 1 : src.length, src.length);
  // Line breaks stay: bindInText reads a table row under its header line.
  return { s: src.slice(a, b), off: i - a };
}

/** The quotes, with each run of quotes that stand next to each other in the source joined as the source joins them. */
function joinAdjacentQuotes(qs: string[], ctx: GroundCtx): string[] {
  const src = flatSource(ctx);
  const pat = (q: string) => escapeRe(q.replace(/\s+/g, ' ').trim()).replace(/ /g, '\\s+');
  const out: string[] = [];
  let run = qs[0] ?? '';
  for (let i = 1; i < qs.length; i++) {
    // opus r12: never across a sentence end ("2-year PFS was 40%." + "SBRT was
    // well tolerated" made one passage whose one arm took the 40%).
    const ends = /[.?!;]\s*$/.test(run);
    const m = !ends && qs[i]!.trim() && run.trim() ? new RegExp(`${pat(run)}(\\s*)${pat(qs[i]!)}`).exec(src) : null;
    if (m) {
      run = `${run}${m[1]!.includes('\n') ? '\n' : ' '}${qs[i]}`;
    } else {
      out.push(run);
      run = qs[i]!;
    }
  }
  if (qs.length > 0) out.push(run);
  return out;
}

const NI_CONTEXT = /\bnon-?inferio\w*|\bequivalen\w*|\bNI\s+margin\b/i;
const STAT_SPAN = /\b(?:a?hr|shr|or|rr|irr)\s*[=:]?\s*\d*\.\d+(?![\d.]*\s*%)|\bp\s*[=<>≤≥]\s*\d*\.?\d+|(?:(?:90|95|99)\s*%\s*)?\bci\b[\s:,=\]]*-?\d*\.?\d+\s*(?:-|to|,)\s*-?\d*\.?\d+/gi;

function bothArmWords(left: string, right: string, armNamesLower: string[]): boolean {
  const words = (x: string) => x.toLowerCase().replace(/\d+[\s-]*(?:months?|mos?|years?|yrs?|weeks?|wks?)\b(?:\s+of)?/g, ' ').split(/\s+/).filter((w) => w.length > 1);
  const inArm = (w: string) => armNamesLower.some((a) => new RegExp(`(?:^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`).test(a));
  const lw = words(left), rw = words(right);
  return lw.length > 0 && rw.length > 0 && inArm(lw[lw.length - 1]) && inArm(rw[rw.length - 1]);
}

/**
 * opus r11: does the card name an arm beside every occurrence of `value`?
 * The arm checks skip a value with no recognised arm beside it ("30% with
 * osimertinib and SRS"), so "armFailure passes" does not mean "bound".
 */
export function valueHasArm(text: string, value: number, arms: Array<{ name: string; aliases?: string[] }>): boolean {
  const an = armNames(arms);
  if (an.length < 2) return true;
  const t = normText(dataText(text)).toLowerCase();
  const masked = maskArms(t, an);
  for (const m of masked.matchAll(NUM)) {
    if (Math.abs(Number(m[0])) !== value) continue;
    if (isTimepoint(masked, m.index!, m.index! + m[0].length)) continue;
    if (!(nearestArm(t, m.index!, m.index! + m[0].length, an) ?? leadingArm(t, m.index!, an))) return false;
  }
  return true;
}

// strict (opus r10): only a quote that BINDS the value to the arm agrees; the
// no-number-between proximity fallback does not.
export function armFailure(text: string, quotes: string[], arms: Array<{ name: string; aliases?: string[] }>, affirmative = true, ctx?: GroundCtx, strict = false): string | null {
  const an = armNames(arms);
  if (an.length < 2 || quotes.length === 0) return null;
  // "PORT ± HT", "RT with or without ADT" names both arms at once: no value
  // beside it belongs to one arm (Fable r2 C1.1, POSEIDON).
  const t = normText(dataText(text)).toLowerCase().replace(/\b([a-z][\w+-]*(?:\s+[a-z][\w+-]*)?)\s*(?:±|\+\/-|\bwith or without\b)\s*((?:\d+[\s-]*(?:months?|mos?|years?|yrs?|weeks?|wks?)\b(?:\s+of)?\s+)?[a-z][\w+-]*)/g, (m, l: string, r: string) =>
      // Both sides must be arm words: "RT ± 6 months ADT" names both arms;
      // "SBRT ± boost" names one arm and must stay bound (Opus r4).
      bothArmWords(l, r, an.flatMap((a) => a.names)) ? ' '.repeat(m.length) : m,
    );
  const masked = maskArms(t, an);
  // A ratio, p value or CI belongs to the comparison, not to one arm (eval6:
  // "with A vs B (HR 1.14, 95% CI 0.84-1.56, p=0.40)"). Direction is
  // favoursFailure's check. A ratio needs its decimal, so "6 or 12 months"
  // is still read.
  const statSpans = [...masked.matchAll(STAT_SPAN)].map((m) => [m.index!, m.index! + m[0].length] as const);
  // Line breaks stay: a slide table read as a column list binds by line (Fable r3 B2).
  const single = quotes.map((q) => q.split('\n').map((l) => normText(l)).filter(Boolean).join('\n').toLowerCase());
  // Quotes that follow each other in the source are one passage cut at PDF
  // line breaks ("... 180 participants in the control group and 15 (10%) of" /
  // "155 in the experimental group"), and are read only as that passage: the
  // fragment "sRT group (70% vs 54%)" alone gives both values to sRT, which
  // vouched for a swapped card (2026-12-11 rerun, PRIMARY2, RAVES).
  const qs = ctx ? joinAdjacentQuotes(single, ctx) : single;
  // Each quote's source sentence, for a quote that names no arm (a PDF line
  // break split "for primary liver tumors ... were" from "93%, 89%, 86%").
  const sentenceFor = (q: string): { s: string; off: number } | null => (ctx ? sentenceAround(q, ctx) : null);
  for (const m of masked.matchAll(NUM)) {
    const v = Math.abs(Number(m[0]));
    // A timepoint ("5-year OS", "at 24 months") belongs to every arm. A
    // median in months is a result and is checked (Fable r2 C2.1).
    if (isTimepoint(masked, m.index!, m.index! + m[0].length)) continue;
    if (statSpans.some(([s, e]) => m.index! >= s && m.index! + m[0].length <= e)) continue;
    // "Grade 2", "grade ≥3", "G3": a toxicity grade, not an arm's value (Opus r5 S7).
    if (/\b(?:grade|gr\.?|g)\s*[≥>≤<]?\s*$/i.test(masked.slice(Math.max(0, m.index! - 8), m.index!))) continue;
    // "noninferior at a 10% margin", "margin of 10%": a design threshold, no arm's result (2026-12-11 rerun, PRIMARY2).
    // opus r12: only in a non-inferiority (or equivalence) statement, and never
    // a resection margin ("Positive margin 19% with A", "34% margin-positive").
    if (
      NI_CONTEXT.test(masked) &&
      // opus r13: named positively. "20% margin re-excision", "margin-related
      // re-operation" and "re-excision margin 20%" are resection results.
      (/(?:^|[^\w\s-]\s*|\b(?:non-?inferiority|ni|equivalence|absolute|a|an|the|pre-?specified|pre-?defined|predefined|with|at|using)\s+)margin\s*(?:of\s*)?[:=]?\s*$/i.test(masked.slice(Math.max(0, m.index! - 40), m.index!)) || /^\s*%?\s*(?:absolute\s+)?(?:non-?inferiority\s+)?margin\b(?=\s*(?:$|[.,;:)\]]|\(|(?:was|is|of|for|and|or|in|on|at|to|used|set|met|pre-?specified)\b))/i.test(masked.slice(m.index! + m[0].length, m.index! + m[0].length + 32))) &&
      !/\b(?:positive|negative|involved|close|clear|r[012]|resection|surgical)\s+margins?\s*(?:of\s*)?[:=]?\s*$/i.test(masked.slice(Math.max(0, m.index! - 24), m.index!))
    )
      continue;
    // "3/4" is read by its numerator; "1:1" is an allocation ratio.
    if (/\/\s*$/.test(masked.slice(Math.max(0, m.index! - 2), m.index!))) continue;
    if (/^\s*:\s*\d/.test(masked.slice(m.index! + m[0].length, m.index! + m[0].length + 4)) || /\d\s*:\s*$/.test(masked.slice(Math.max(0, m.index! - 4), m.index!))) continue;
    // "With SBRT, RR 30.1%": the arm of a leading "with ARM," owns the values
    // up to the next arm or ";" (Opus r5 S3-S5).
    const hitT = nearestArmHit(t, m.index!, m.index! + m[0].length, an);
    // opus r15: a difference on the card ("improved PFS by 20%") must be a difference in its quote, not one arm's result.
    // r16: on the card too, an arm list binds by order ("6.1 vs 12.4 months
    // with SBRT and observation" puts 6.1 beside SBRT); a list it cannot pair
    // ties the value to no one arm ("with 40+16Gy and 48Gy stays below 5%").
    const lhT = listHitFor(t, m.index!, m.index! + m[0].length, an);
    const listT = lhT ? listOrder(t, m.index!, m.index! + m[0].length, lhT, an) : null;
    // A list it cannot read keeps the nearest-arm reading, as before.
    const armBeside = (listT && listT !== 'unbound' ? listT : null) ?? (hitT ? readArm(t, hitT) : null) ?? leadingArm(t, m.index!, an);
    // A card difference that names no arm beside it ties the value to no arm, as before.
    if (!armBeside) continue;
    // r16: the card's difference carries its direction too (differenceReading).
    const armT = isDifference(masked, m.index!, m.index! + m[0].length, an, true) ? differenceReading(t, m.index!, m.index! + m[0].length, an) : armBeside;
    const cardDiff = armT.startsWith(DIFFERENCE);
    // A difference on the card agrees with a difference in its quote, or with
    // the quote's arm when the card names that same arm beside it and the
    // quote calls the value a difference too ("Absolute difference ... compared
    // with 40Gy/15F: -0.5 for 48Gy/15F" in a three-arm trial). "2-year PFS was
    // 20% with SBRT" does not vouch for "SBRT improved PFS by 20%".
    // r16: a difference with no named direction on either side vouches for nothing.
    const same = (q: string, quoteSaysDifference = false) => (q === armT && armT !== DIFFERENCE) || (cardDiff && quoteSaysDifference && q === armBeside);
    // r16: the quote calls the value a difference only when, in the value's
    // own sentence, a difference noun is followed by the reference arm it is
    // measured against ("Absolute difference in OS ... compared with 40Gy/15F:
    // -0.5 for 48Gy/15F"). "Pain improvement at 3 months was 20% with SBRT" is
    // SBRT's rate, and a "difference" in an earlier clause is about another
    // endpoint; both vouched for "SBRT improved pain by 20%" on b6420ce.
    const quoteSaysDifference = (q: string, at: number) => {
      const head = q.slice(0, at);
      const s0 = Math.max(0, ...[...head.matchAll(/(?<!\d)\.(?!\d)|;|\n\n/g)].map((x) => x.index! + 1));
      const sent = head.slice(s0);
      const noun = [...sent.matchAll(/\b(?:difference|reduction|improvement|benefit|gain)\b/gi)].pop();
      if (!noun) return false;
      // "(absolute difference, 9.5%)", "the absolute benefit of SBRT in 2-year PFS was 20%":
      // an absolute / relative difference noun before the value, no other value between.
      const gap = sent.slice(noun.index!).replace(/\d+[\s-]*(?:years?|yrs?|months?|mos?)\b/gi, ' ');
      // The value must close the noun phrase ("absolute benefit of SBRT in PFS was 20%"), not
      // sit in a later clause ("absolute difference ... favoured SBRT (60% with SBRT vs ...)") (r19).
      const NP = /^(?:difference|reduction|improvement|benefit|gain)s?\b(?:\s+(?:in|of|for|with|at)\s+(?:(?!\b(?:was|were|is|are|seen|observed|favou?r\w*|large|small|significant)\b)[^,;:()]){1,60}?)?\s*(?:[,:=]|\bwas\b|\bwere\b|\bis\b|\bof\b)?\s*(?:an?\s+|about\s+|approximately\s+)?$/i;
      if (/\b(?:absolute|relative)\s+(?:[\w-]+\s+){0,3}$/i.test(sent.slice(0, noun.index!)) && !/\d/.test(gap) && NP.test(gap)) return true;
      const after = sent.slice(noun.index!);
      return armHits(after, an).some((h) => h.canon !== armBeside && COMPARATOR_LEAD.test(after.slice(0, h.s)));
    };
    let agrees = false;
    let other: string | null = null;
    for (const q of qs) {
      const qm = maskArms(q, an);
      for (const k of qm.matchAll(NUM)) {
        if (Math.abs(Number(k[0])) !== v) continue;
        // null (quote not found in the source): the ordered-pair rule is not read.
        let armQ = bindInText(q, k.index!, k.index! + k[0].length, an, ctx ? sentenceFor(q) : undefined);
        // r16: also a difference with no direction in a quote that names no
        // arm: its source sentence may name who made it ("IMNI reduced ...
        // leading to an absolute OS gain of 4.2%").
        if ((armQ === 'unbound' || armQ === DIFFERENCE) && namedArms(q, an).length === 0) {
          const sw = sentenceFor(q);
          if (sw) armQ = bindInText(sw.s, sw.off + k.index!, sw.off + k.index! + k[0].length, an);
        }
        if (armQ === 'blocked') continue;
        // opus r13: a weak reading (a bare "(x vs y)" bracket) only disagrees.
        if (armQ.startsWith('weak:')) {
          if (!same(armQ.slice(5))) other = armQ.slice(5);
          continue;
        }
        if (armQ !== 'unbound') {
          if (same(armQ, quoteSaysDifference(q, k.index!))) agrees = true;
          // r16: a quote difference with no direction neither agrees nor contradicts.
          else if (!(cardDiff && armQ === DIFFERENCE)) other = armQ;
          continue;
        }
        // No arm in the value's clause: "For low-intermediate risk, 95%
        // control ..." names it one comma earlier. For AGREEMENT only, take
        // the nearest arm in the quote with no other number between.
        if (!strict && nearestArmNoNumberBetween(qm, q, k.index!, k.index! + k[0].length, an) === armT) agrees = true;
      }
    }
    if (!agrees && other) return `${m[0]} sits beside ${armT} on the card but its quote gives it to ${other}`;
    // Affirmative binding (Codex method review 2): a value the card ties to an
    // arm must be tied to that arm in a quote; bare quotes ("60%", "40%") or a
    // quote that names no arm cannot vouch for which arm got which value.
    // A card value beside BOTH arms ("21% in each arm, TOS and DO-IMRT") is
    // vouched for by a quote that says the value is each arm's ("21% each",
    // "in both arms"). An overall rate ("overall grade 3 toxicity was 21%")
    // does not say each arm had it (Codex r18b).
    // The value itself is distributed: "21% each", "21% in each arm", "21% in
    // both arms", "21% per arm". "Across both arms, overall toxicity was 21%"
    // is a pooled rate, not each arm's (Codex r18c).
    // The unit may come first: "12 months in each arm" (Codex r19).
    const EACH = /^\s*(?:%|months?|mos?|years?|yrs?|weeks?|wks?|days?|gy)?\s*(?:each\b|(?:in|for|with)\s+(?:each|both|either)\s+(?:of\s+the\s+)?(?:arms?|groups?|cohorts?)\b|per\s+(?:arm|group|cohort)\b)/i;
    // Or the phrase opens the sentence: "In each arm, toxicity was 21%", with no
    // other number and no pool word between it and the value (Codex r19).
    const EACH_BEFORE = /(?:^|[.;:]\s*)(?:in|for|with)\s+(?:each|both|either)\s+(?:of\s+the\s+)?(?:arms?|groups?|cohorts?)\b(?![^.;\d]*\b(?:combined|pooled|together|overall|total|across)\b)[^.;\d]*$/i;
    const POOLED_AFTER = /^\s*(?:combined|pooled|together|overall)\b/i;
    // Same unit as the card's value ("21 each" is a count, not 21%), and not a pooled rate ("21% in both arms combined") (r19).
    const cardUnit = UNIT_OF(masked, m.index! + m[0].length);
    const shared = armT.startsWith('all:') && qs.some((q) => [...q.matchAll(NUM)].some((k) => {
      if (Math.abs(Number(k[0])) !== v || UNIT_OF(q, k.index! + k[0].length) !== cardUnit) return false;
      const tail = q.slice(k.index! + k[0].length);
      const e = EACH.exec(tail);
      if (e) return !POOLED_AFTER.test(tail.slice(e[0].length));
      // The lookahead in EACH_BEFORE refuses a pool word anywhere up to the value;
      // a pool word that modifies the value itself cancels it too ("21% overall",
      // "21% in total") (Codex r19b), but not one in a later phrase ("21% after a
      // total dose of 60 Gy") (Codex r19c).
      // Later in the clause, a pool word that pools the ARMS still counts ("21%
      // when both arms were pooled", "in the pooled analysis") (Codex r19d).
      // Fail closed: an arm-pooling phrase ANYWHERE in the rest of the sentence,
      // brackets included, cancels the exemption. Three rounds of trying to scope
      // it to this value (next value, CI, timepoint) each let a pooled rate
      // through (Codex r19e-r19g). The cost is a rare withheld true card ("21%
      // and survival was 80% in the pooled analysis"), never a published wrong one.
      // The sentence ends at a ";" or a full stop before a word or the end,
      // never inside a bracket ("(95% CI: 18-24%; n=100)", "(Fig. 2)") and not
      // after an abbreviation (Codex r19h). Bracket words stay in the scan.
      // Quotes arrive lower-cased here, so no capital-letter test.
      let flat = tail;
      for (let n = 0; n < 3; n++) flat = flat.replace(/\(([^()]*)\)|\[([^[\]]*)\]/g, (_s, a, b) => ` ${String(a ?? b).replace(/[.;]/g, ' ')} `);
      // A sentence may start with a number or a citation too ("21%. 2-year
      // survival was ...", "21%. [12] ...") (Codex r19i); a decimal has no space.
      const clause = flat.split(/;|(?<!\b(?:fig|figs|tab|al|vs|approx|no|ref|e\.g|i\.e|cf|p))\.(?=\s+[a-z0-9([]|\s*$)/i)[0] ?? '';
      const poolsArms = /\b(?:arms?|groups?|cohorts?|populations?|patients|data)\s+(?:were\s+|was\s+|are\s+|is\s+)?(?:pooled|combined|taken\s+together)\b|\b(?:pooled|combined)\s+(?:arms?|groups?|cohorts?|analys[ie]s|populations?|data|cohort)\b|\bacross\s+(?:both|all|the)\s+(?:arms?|groups?|cohorts?)\b/i.test(clause);
      return EACH_BEFORE.test(q.slice(0, k.index!)) && !poolsArms && !/^\s*(?:%|months?|mos?|years?|yrs?|weeks?|wks?|days?|gy)?\s*(?:overall|combined|pooled|together|in\s+total|in\s+aggregate|across\s+(?:both|all|the)\b)/i.test(tail);
    }));
    if (!agrees && affirmative && !shared && isArmResult(masked, m.index!, m.index! + m[0].length)) return `${m[0]} sits beside ${armT} on the card but no quote ties it to that arm`;
  }
  return null;
}

const UNIT_CLASSES: Array<[string, RegExp]> = [
  ['percent', /^\s*%/],
  ['months', /^\s*-?\s*(?:months?|mos?\b|mo\.)/i],
  ['years', /^\s*-?\s*(?:years?|yrs?\b|y\b)/i],
  ['weeks', /^\s*-?\s*(?:weeks?|wks?\b)/i],
  ['days', /^\s*-?\s*days?\b/i],
  ['patients', /^\s*(?:patients?|pts?\b|men\b|women\b|participants?|subjects?|people\b|individuals\b|cases\b|children\b)/i],
  ['lesions', /^\s*(?:tumou?rs?\b|lesions?\b|metastases\b|mets\b|nodules?\b|targets?\b|vertebrae\b|vertebral\b|levels?\b|cavities\b|sites?\b)/i],
  ['studies', /^\s*(?:studies\b|trials\b|series\b|cohorts\b|papers\b|reports\b|articles\b|publications\b)/i],
  ['gray', /^\s*gy\b/i],
  ['fractions', /^\s*(?:fractions?\b|fx\b|#)/i],
  ['volume', /^\s*(?:cc\b|cm3\b|cm³|ml\b)/i],
  ['cm', /^\s*cm\b/i],
  ['mm', /^\s*mm\b/i],
];

function unitAfter(t: string, end: number): string | null {
  const tail = t.slice(end, end + 16);
  for (const [cls, re] of UNIT_CLASSES) if (re.test(tail)) return cls;
  return null;
}

// "cm3" reads as a label to dataText, which drops its digit, so the card read
// "cm" while the quote read a volume (Fable r2 C1.2). Both sides say "cc" first.
const VOLUME_UNIT = /(?<=\d\s?)(?:cm3|cm³|cubic\s+cm)(?![\w])/gi;
export function unitFailure(text: string, quotes: string[]): string | null {
  if (quotes.length === 0) return null;
  const t = normText(dataText(normText(text).replace(VOLUME_UNIT, 'cc')));
  const qs = quotes.map((q) => normText(q).replace(VOLUME_UNIT, 'cc'));
  for (const m of t.matchAll(NUM)) {
    const v = Math.abs(Number(m[0]));
    const cls = unitAfter(t, m.index! + m[0].length);
    if (!cls) continue;
    const qClasses: Array<string | null> = [];
    for (const q of qs) for (const k of q.matchAll(NUM)) if (Math.abs(Number(k[0])) === v) qClasses.push(unitAfter(q, k.index! + k[0].length));
    if (qClasses.length === 0) continue;
    if (qClasses.includes(cls)) continue;
    const named = qClasses.filter((c): c is string => c !== null);
    // A quote that prints the number with a DIFFERENT unit or noun, and never
    // with this one, gives it another meaning.
    if (named.length > 0 && named.length === qClasses.length) return `${m[0]} ${cls} on the card is ${m[0]} ${named[0]} in its quote`;
  }
  return null;
}

const BOUND_BEFORE = /(?:[<>≤≥]|\b(?:less|more|fewer|greater)\s+than|\bunder|\bover|\bat\s+(?:least|most)|\bup\s+to|\bbelow|\babove|\bexceed\w*)\s*$/i;

/** A bound in the quote stays a bound on the card ("less than 5%" is not "5%"). */
export function boundFailure(text: string, quotes: string[]): string | null {
  if (quotes.length === 0) return null;
  const t = normText(dataText(text));
  const qs = quotes.map((q) => normText(q));
  for (const m of t.matchAll(NUM)) {
    const v = Math.abs(Number(m[0]));
    // Rates and measured quantities only: "the 20 events the authors want" is
    // a count threshold, not a measured value.
    if (!/^\s*(?:%|gy\b|cm\b|mm\b|cc\b|ml\b|months?\b|years?\b)/i.test(t.slice(m.index! + m[0].length, m.index! + m[0].length + 8))) continue;
    if (BOUND_BEFORE.test(t.slice(Math.max(0, m.index! - 16), m.index!))) continue;
    const occ: boolean[] = [];
    for (const q of qs) for (const k of q.matchAll(NUM)) if (Math.abs(Number(k[0])) === v) occ.push(BOUND_BEFORE.test(q.slice(Math.max(0, k.index! - 16), k.index!)));
    if (occ.length > 0 && occ.every(Boolean)) return `${m[0]} is a bound in its quote ("less than", "over"...), not an exact value`;
  }
  return null;
}

// Fable r2 C2.9: "longer", "higher", "lengthened", "favoured" are benefit words too.
const BENEFIT = /\b(?:improv\w*|reduc\w*|cut\b|cuts\b|lower(?:ed|s)?\b|better\b|superior\w*|benefit\w*|halv\w*|prolong\w*|extend(?:ed|s)?\b|raised?\b|increased?\s+(?:survival|control|response)|outperform\w*|beat\b|longer\b|higher\b|lengthen\w*|favou?r(?:ed|s)?\b|gain\w*)/i;
const HEDGE = /\bnot\s+(?:statistically\s+)?significant|\bno\s+(?:statistically\s+)?significant|\bnon-?significant|\btrend|\bdid\s+not\b|\bno\s+(?:clear\s+)?difference|\bsimilar\b|\bnumerically\b|\bunderpowered\b|\bnot\s+(?:reach|met)\b/i;

const RATIO_CELL = /(?<![\d.])[0-4]\.\d{1,3}\s*\(\s*(?:95%\s*ci,?\s*)?[0-4]\.\d{1,3}\s*(?:-|–|to)\s*[0-9]+(?:\.\d{1,3})?\s*\)/i;

function quoteNotSignificant(q: string): boolean {
  const t = normText(q);
  if (/\bnot\s+(?:statistically\s+)?significant|\bnon-?significant|\bn\.?s\.?(?=[\s,;)]|$)/i.test(t)) return true;
  const p = /\bp\s*(?:=|:)\s*(0?\.\d+)/i.exec(t);
  if (p && Number(p[1]) >= 0.05) return true;
  if (/\bp\s*>\s*0?\.05\b/i.test(t)) return true;
  const ci = /\b(?:HR|OR|RR|SHR|IRR|hazard\s+ratio|odds\s+ratio|relative\s+risk)\b[^.;]{0,40}?(\d*\.\d+)[^.;]{0,30}?\(?\s*(?:95\s*%\s*C[Il]\s*[:,]?\s*)?(\d*\.\d+)\s*(?:-|–|to|,)\s*(\d*\.\d+)/i.exec(t);
  if (ci) {
    const [lo, hi] = [Number(ci[2]), Number(ci[3])];
    if (lo < 1 && hi > 1) return true;
  }
  const cell = /(?<![\d.])([0-4]\.\d{1,3})\s*\(\s*(?:95%\s*ci,?\s*)?([0-4]\.\d{1,3})\s*(?:-|–|to)\s*([0-9]+(?:\.\d{1,3})?)\s*\)/i.exec(t);
  if (cell && Number(cell[2]) < 1 && Number(cell[3]) > 1) return true;
  return false;
}

// A benefit verb the sentence itself negates is not a benefit claim: "SBRT
// failed to improve OS", "OS was not improved", "no improvement in PFS"
// (Codex r18). Only the negated verb is removed; another benefit verb in the
// same sentence is still checked.
const NEGATED_BENEFIT = /\bfail(?:ed|s|ing)?\s+to\s+(?:significantly\s+)?\w+|\b(?:not|never)\s+(?:been\s+|be\s+)?(?:significantly\s+)?(?:improv|reduc|prolong|extend|lengthen|benefit)\w*|\b(?:not\s+(?:been\s+|be\s+)?|never\s+(?!been\b)(?:be\s+)?)(?:significantly\s+)?lower\w*|\bno\s+(?:significant\s+|clear\s+|meaningful\s+)?(?:improvement|benefit|reduction|gain)s?\b/gi;

export function nonSigFailure(text: string, quotes: string[]): string | null {
  if (!BENEFIT.test(text.replace(NEGATED_BENEFIT, ' ')) || HEDGE.test(text) || quotes.length === 0) return null;
  // Only quotes that carry a statistic decide; a rate quote alone says nothing
  // about significance.
  // A table cell "OS 0.85 (0.70-1.03)" is a ratio with its interval too.
  const stat = quotes.filter((q) => /\bp\s*[=<>:]|\b(?:HR|OR|RR|SHR)\b|\bhazard ratio\b|\bsignifican/i.test(q) || RATIO_CELL.test(normText(q)));
  if (stat.length > 0 && stat.every(quoteNotSignificant)) return 'a non-significant result is stated as a benefit';
  return null;
}

// Endpoints a chart label may name, abbreviation and full form.
const ENDPOINTS: Array<[RegExp, RegExp]> = [
  [/\bicPFS\b/, /\bintracranial\s+(?:pfs|progression[\s-]+free\s+survival)\b/i],
  [/\bIDFS\b/, /\binvasive\s+disease[\s-]+free\s+survival\b/i],
  [/\bDMFS\b/, /\bdistant\s+metastasis[\s-]+free\s+survival\b/i],
  [/\bBCSS\b/, /\bbreast\s+cancer[\s-]+specific\s+survival\b/i],
  [/\bOS\b/, /\boverall\s+survival\b/i],
  [/\bPFS\b/, /(?<!intracranial\s)\bprogression[\s-]+free\s+survival\b/i],
  [/\bDFS\b/, /(?<!invasive\s)\bdisease[\s-]+free\s+survival\b/i],
  [/\bRFS\b/, /\brecurrence[\s-]+free\s+survival\b/i],
  [/\bEFS\b/, /\bevent[\s-]+free\s+survival\b/i],
  [/\bMFS\b/, /(?<!distant\s)\bmetastasis[\s-]+free\s+survival\b/i],
  [/\bCSS\b/, /(?<!breast\s)\bcancer[\s-]+specific\s+survival\b/i],
  [/\bLC\b/, /\blocal\s+control\b/i],
  [/\bLRC\b/, /\bloco-?regional\s+control\b/i],
  [/\bLF\b/, /\blocal\s+failure\b/i],
  [/\bBCR\b/, /\bbiochemical\s+(?:recurrence|failure|relapse)\b/i],
  [/\bpCR\b/, /\bpatholog\w*\s+complete\s+response\b/i],
  // Intracranial response: "iORR", "icORR", "intracranial ORR", "INTRACRANIAL
  // RESPONSE" (2026-12-11 checkpoint, ESAONA).
  [/\bic?ORR\b|\bintracranial\s+ORR\b/i, /\bintracranial\s+(?:objective\s+)?response(?:\s+rate)?\b/i],
  // opus r10: a bare "response rate" let a PSA, complete or pathologic
  // complete response rate stand as ORR.
  [/\bORR\b/, /\b(?:objective|overall)\s+response\b/i],
  [/\bQoL\b/i, /\bquality\s+of\s+life\b/i],
];

// The event an endpoint counts, as papers print it in a table header or a
// hazard-ratio sentence.
const ENDPOINT_EVENT: Record<string, RegExp> = {
  [/\bRFS\b/.source]: /\b(?:recurrence|relapse)\s+or\s+death\b/i,
  [/\bPFS\b/.source]: /\bprogression\s+or\s+death\b/i,
  [/\bDFS\b/.source]: /\bdisease\s+(?:recurrence|relapse)\s+or\s+death\b/i,
  // An unqualified "survival rate" is OS ("Estimated survival rates at 15
  // years", DBCG-IMN2); "disease-free survival rate" is not.
  [/\bOS\b/.source]: /\bdeath\s+from\s+any\s+cause\b|\ball-cause\s+mortality\b/i,
};
// An unqualified "survival rate" is OS ("Estimated survival rates at 15
// years", DBCG-IMN2), read only in the QUOTE that prints the label's value,
// and only when that quote names no other survival endpoint (opus r10: a
// "survival rates did not differ" elsewhere in the sentence or in another
// quote made a DFS value OS; relative, net and cancer survival are not OS).
const SURV_RATE = /(?<!\b(?:free|specific|cause|related|relapse|recurrence|progression|event|metastasis|disease|relative|net|cancer|conditional|expected|observed)[\s-]+)\bsurvival\s+rates?\b(?!\s+(?:free|without)\b)/i;
const OTHER_SURVIVAL = /\b[a-z]{0,4}(?:DFS|PFS|RFS|EFS|MFS|CSS|FFS)\b|\b(?:free|specific|relative|net)[\s-]+survival\b/i;
function osRateQuote(label: string, quotes: string[]): boolean {
  const vals = [...normText(label).matchAll(/(?<![\d.])(\d+(?:\.\d+)?)(?!\s*-?\s*(?:years?|yrs?|months?|mos?|weeks?|wks?|days?)\b)/gi)].map((m) => Number(m[1]));
  return quotes.some((q) => {
    const t = normText(q);
    if (!SURV_RATE.test(t) || OTHER_SURVIVAL.test(t)) return false;
    // opus r11: "local control and survival rates were 90% and 80%,
    // respectively" is a list: survival is its LAST item, so only the last
    // value before "respectively" is OS; without "respectively" none is.
    const list = /(?:\band\b|\bor\b|,|&|\/)\s*survival\s+rates?\b/i.exec(t);
    if (list) {
      const rest = t.slice(list.index + list[0].length);
      const r = /\brespectively\b/i.exec(rest);
      if (!r) return false;
      const last = numbersIn(rest.slice(0, r.index)).pop();
      return last !== undefined && vals.includes(Math.abs(last));
    }
    return vals.length === 0 || vals.some((v) => numbersIn(t).includes(v));
  });
}

function leadIn(q: string, ctx: GroundCtx): string {
  const src = ctx.sourceLines.replace(/\s+/g, ' ');
  const at = src.toLowerCase().indexOf(normText(q).toLowerCase().replace(/\s+/g, ' '));
  return at < 0 ? '' : src.slice(Math.max(0, at - 300), at);
}

export function labelFailure(label: string, quotes: string[], ctx: GroundCtx): string | null {
  if (quotes.length === 0) return null;
  const sentences = quotes.map((q) => normText(wideSentenceOf(q, ctx) ?? q));
  const hay = sentences.join(' | ');
  // Qualified endpoints first (icPFS, IDFS, DMFS, BCSS), each blanked out of
  // the label and the quote once matched, so "intracranial PFS" is not checked
  // again as generic PFS (Codex v0.66 review).
  let l = normText(label);
  let h = hay;
  for (const [abbr, full] of ENDPOINTS) {
    if (!(abbr.test(l) || full.test(l))) continue;
    // The paper's own wording of the event ("hazard ratio for recurrence or
    // death" for RFS) counts in the quote (Fable r2 C1.8, SENOMAC).
    const syn = ENDPOINT_EVENT[abbr.source];
    if ((syn && syn.test(h)) || (abbr.source === /\bOS\b/.source && osRateQuote(label, quotes))) {
      l = l.replace(new RegExp(abbr.source, 'g' + abbr.flags.replace('g', '')), ' ').replace(new RegExp(full.source, 'g' + full.flags.replace('g', '')), ' ');
      continue;
    }
    if (!(abbr.test(h) || full.test(h))) return `label "${label}" names ${l.match(abbr)?.[0] ?? l.match(full)?.[0]}, which its value's quote does not`;
    const blank = (x: string) => x.replace(new RegExp(abbr.source, 'g' + abbr.flags.replace('g', '')), ' ').replace(new RegExp(full.source, 'g' + full.flags.replace('g', '')), ' ');
    l = blank(l);
    h = blank(h);
  }
  // A timepoint in the label is printed in the value's quote sentence or in
  // the 300 characters before it: a paragraph often sets the timepoint once
  // ("Within 12 weeks, bowel ...; urinary ...").
  const lead = quotes.map((q) => leadIn(q, ctx)).join(' | ');
  // The timepoint is printed AS a duration: "24-month" cannot come from "24%"
  // (Codex method review 3).
  for (const m of l.matchAll(/(\d+(?:\.\d+)?)\s*-?\s*(year|yr|month|mo|week)s?\b/gi)) {
    const unit = m[2]!.toLowerCase().startsWith('y') ? '(?:years?|yrs?|y)\\b' : m[2]!.toLowerCase().startsWith('w') ? '(?:weeks?|wks?)\\b' : '(?:months?|mos?)\\b';
    const n = m[1]!.replace('.', '\\.');
    // "9.14 (IQR 9.04-9.20) years", and the list form "1-, 2-, and 3-year"
    // (Fable r2 C1.8).
    const re = new RegExp(
      `(?<![\\d.])${n}\\s*(?:\\([^)]*\\)\\s*)?-?\\s*${unit}|(?<![\\d.])${n}\\s*-(?:\\s*\\([^)]*\\))?(?:\\s*,?\\s*(?:and|or)?\\s*\\d+(?:\\.\\d+)?\\s*-?(?:\\s*\\([^)]*\\))?){0,4}?\\s*,?\\s*(?:and|or)?\\s*\\d+(?:\\.\\d+)?\\s*-?\\s*${unit}`,
      'i',
    );
    const word = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 10: 'ten' }[Number(m[1]) as 1] as string | undefined;
    const reWord = word ? new RegExp(`\\b${word}[\\s-]+${unit}`, 'i') : null;
    const all = `${hay} | ${lead}`;
    // A decimal ("18.2 months") is a value, not a timepoint: on a slide table
    // its unit sits in the column header ("median icPFS / month (95% CI)").
    // It passes when its number and the unit word are both in its quotes
    // (2026-12-11 checkpoint, Wait or Treat).
    // opus r10: only a VALUE ("18.2 months"), never a timepoint ("2.5-year",
    // "at 1.5 years"), and only a bare table cell ("18.2" alone on its line or
    // before its CI), not "2.5 ng/mL" or a CI bound "0.33-1.5)".
    const asValue = !/-/.test(m[0]) && !/\b(?:at|by|after|within|over|beyond|to)\s*$/i.test(l.slice(0, m.index));
    const bareCell = quotes.some((q) => q.split('\n').some((line) => new RegExp(`^\\s*${n}\\s*(?:\\([^)]*\\)?)?\\s*$`).test(line)));
    if (m[1]!.includes('.') && asValue && bareCell && new RegExp(`\\b${unit}`, 'i').test(hay)) continue;
    if (!re.test(all) && !(reWord && reWord.test(all))) return `label "${label}" says ${m[0]}, which its value's quote does not`;
  }
  return null;
}

/** "Favours X" in a title or caption must be printed in the sources. */
export function favoursFailure(text: string, sourceHay: string): string | null {
  const m = /\bfavou?rs?\s+[A-Za-z0-9-]+(?:\s+[A-Za-z0-9-]+)?/i.exec(text);
  if (!m) return null;
  const phrase = m[0].toLowerCase().replace(/favours/, 'favo(?:u)?rs').replace(/favors/, 'favo(?:u)?rs');
  return new RegExp(phrase.replace(/\s+/g, '\\s+')).test(sourceHay) ? null : `"${m[0]}" is not printed in the sources`;
}
