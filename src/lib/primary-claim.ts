// v0.62.3: never call an endpoint "primary" unless the sources say so.
//
// The Phase 2 output template opened every card with a `📊 1° EP: ...` bullet,
// and the model filled it from the headline endpoint whether or not the source
// named a primary. ARANOTE's tweet ("median rPFS NR vs 22.4mo, HR 0.55") became
// "1° EP rPFS"; the eval judge capped two runs at 5.0 for it, and 7 of the 55
// published cards carrying "1° EP" assert a primary their sources never state
// (TALAPRO-3, EORTC 22033, ...). Which endpoint a trial was powered on is a
// design fact, and asserting it from memory is the fabrication VOICE.md bans.
//
// When the sources state no primary, the LABEL is removed and the content
// kept: "📊 1° EP rPFS: HR 0.55" → "📊 rPFS: HR 0.55". The number is still
// grounded (other gates check numbers); only the unsupported design claim goes.

// What counts as a source stating a primary. Deliberately phrase-level: the
// bare word "primary" is everywhere in oncology ("primary tumour", "primary
// RT", "primary prostate cancer") and says nothing about endpoints.
import type { DesignArm } from './design-brief.ts';
import type { CardBrief } from './card-brief.ts';
import type { G } from './grounded-text.ts';

// v0.66: "primary analysis" is a timing, not an endpoint, and "Site of
// primary:" is a tumour (method reviews 2026-12-09).
const SOURCE_STATES_PRIMARY =
  /\bprimary\s+(?:efficacy\s+)?(?:end\s?-?points?|outcomes?|objectives?|aims?|variables?)\b|\bco-?primary\b|1°\s?(?:EP|end\s?point|outcome)|(?<!\b(?:site|sites|origin|unknown)\s+of\s+)(?<!\btumou?r\s+)\bprimary\s*:|\bprimary\s+EP\b/i;

/**
 * The endpoint phrases the sources call primary: "the primary end point was
 * X", "Primary: X" (a slide list, possibly on the next line), "1° EP: X".
 */
export function statedPrimaryPhrases(sourceText: string): string[] {
  const out: string[] = [];
  const t = sourceText.replace(/[•·▪●]/g, ' ');
  const res = [
    // "Primary endpoint: OS" has no space before the colon (Codex r18).
    /\bprimary\s+(?:efficacy\s+)?(?:end\s?-?points?|outcomes?|objectives?)(?:\s+(?:was|were|is|of\s+the\s+(?:study|trial)\s+was)|\s*:)\s*([^.;\n]{3,90})/gi,
    /(?<!\b(?:site|sites|origin|unknown)\s+of\s+)\bprimary\s*:\s*\n?\s*([^\n.;]{3,80})/gi,
    /1°\s?(?:EP|end\s?point|outcome)\s*[:=]?\s*([^\n.;]{3,80})/gi,
    // A slide list: "Primary" (or "Primary endpoint") alone on a line, the
    // endpoint on the next.
    /(?:^|\n)\s*primary(?:\s+(?:end\s?-?points?|outcomes?|objectives?))?\s*:?\s*\n\s*([^\n]{3,60})/gi,
  ];
  // "Primary endpoint: OS, key secondary endpoint PFS": the phrase stops where a secondary one starts (r19).
  for (const re of res) for (const m of t.matchAll(re)) out.push(m[1]!.split(/[,(]?\s*\b(?:(?:key|main|other)\s+)?(?:secondary|exploratory|tertiary)\b/i)[0]!.trim());
  return out;
}

const EP_WORDS: Array<[RegExp, string]> = [
  [/\bicpfs\b|\bintracranial\s+(?:pfs|progression[\s-]+free)/i, 'icpfs'],
  // Cumulative incidence of intracranial progression (death competing) is
  // not icPFS (Fable r2 C2.2, Wait or Treat).
  [/\bintracranial\s+progression\b(?![\s-]+free)|\bcumulative\s+incidence\s+of\s+(?:intracranial|cns|brain)/i, 'icprog'],
  [/\bos\b|\boverall\s+survival\b/i, 'os'],
  [/\brpfs\b|\bradiographic\s+(?:progression|pfs\b)/i, 'rpfs'],
  [/\bmpfs\b|\bmetastatic\s+(?:progression|pfs\b)/i, 'mpfs'],
  [/(?<![a-z])pfs\b(?<!icpfs)(?<!rpfs)(?<!mpfs)(?<!radiographic\spfs)(?<!metastatic\spfs)(?<!intracranial\spfs)|(?<!radiographic\s)(?<!intracranial\s)(?<!metastatic\s)\bprogression[\s-]+free\b/i, 'pfs'],
  [/\bdfs\b|\bdisease[\s-]+free\b/i, 'dfs'],
  [/\b(?:lr|lrr|l)?rfs\b|\brecurrence[\s-]+free\b/i, 'rfs'],
  [/\bmfs\b|\bmetastasis[\s-]+free\b/i, 'mfs'],
  [/\bpcr\b|\bcomplete\s+(?:pathologic\w*\s+)?response\b/i, 'pcr'],
  [/\blocal\s+control\b|\blc\b/i, 'lc'],
  [/\btoxicit|\badverse\s+events?\b|\bctcae\b/i, 'tox'],
  [/\bquality\s+of\s+life\b|\bqol\b|\bepic\b/i, 'qol'],
];
export const epKeys = (x: string) => new Set(EP_WORDS.filter(([re]) => re.test(x)).map(([, k]) => k));

/**
 * Does an endpoint shown on the card agree with one the sources call primary?
 * A generic "PFS" agrees with a stated rPFS / mPFS / icPFS (the source's own
 * shorthand; Opus r6), unless the shown text qualifies it as another PFS
 * ("extracranial PFS"; Opus r7).
 */
export function endpointAgrees(shown: Set<string>, stated: Set<string>, shownText: string, lead = false): boolean {
  const otherPfs = /\b(?:extra-?cranial|systemic|distant|extra-?hepatic|non-?cns)\b/i.test(shownText) || (lead && /\b(?:overall|psa|biochemical|clinical)\s+(?:pfs|progression)/i.test(shownText));
  // A Result line's generic "PFS" is not a stated icPFS: brain-metastasis
  // sources report overall PFS beside it as its own endpoint (r19).
  const qualified = lead ? ['rpfs', 'mpfs'] : ['rpfs', 'mpfs', 'icpfs'];
  return [...shown].some((k) => stated.has(k) || (k === 'pfs' && !otherPfs && qualified.some((q) => stated.has(q))));
}

/**
 * Does the card's primary endpoint name match an endpoint the sources call
 * primary? Unknown (no stated phrase, or no recognised endpoint word on
 * either side) is not a mismatch.
 */
export function primaryEndpointMismatch(name: string | null | undefined, sourceText: string): string | null {
  if (!name) return null;
  const phrases = statedPrimaryPhrases(sourceText);
  if (phrases.length === 0) return null;
  const mine = epKeys(name);
  if (mine.size === 0) return null;
  const stated = new Set(phrases.flatMap((p) => [...epKeys(p)]));
  if (stated.size === 0) return null;
  for (const k of mine) if (stated.has(k)) return null;
  return `the card's primary endpoint "${name}" is not the one the sources call primary ("${phrases[0]}")`;
}

/**
 * v0.66 (Fable r2 C2.2): the headline statistic belongs to the endpoint the
 * card names. The nearest endpoint word printed before the statistic (within
 * 800 characters of the same source) must be that endpoint. Abstains when the
 * statistic or any endpoint word is not found.
 */
export function primaryStatMismatch(ep: { name?: string | null; stat_value?: string | null } | null | undefined, sourceText: string): string | null {
  if (!ep?.name || !ep.stat_value) return null;
  const mine = epKeys(ep.name);
  if (mine.size === 0) return null;
  const v = /\d+\.\d+|\d+/.exec(ep.stat_value)?.[0];
  if (!v) return null;
  const re = new RegExp(`(?<![\\d.])${v.replace('.', '\\.')}(?![\\d])`, 'g');
  let seen = false;
  for (const frag of sourceText.split('␞')) {
    for (const m of frag.matchAll(re)) {
      seen = true;
      // Codex v066 branch: "PFS and OS were 88% and 93%, respectively" is an
      // ordered list; the last endpoint word does not own every value. The
      // k-th value is the k-th endpoint's; a list it cannot pair abstains.
      const listed = respectivelyEndpoint(frag, m.index!, m.index! + m[0].length);
      // adv-b721de3: an endpoint list it cannot pair is no evidence for the
      // card's endpoint. Returning null here let any value in such a sentence
      // pass under any name; this occurrence now vouches for nothing.
      if (listed === 'abstain') continue;
      if (listed) {
        if (mine.has(listed) || (listed === 'pfs' && ['rpfs', 'mpfs', 'icpfs'].some((k) => mine.has(k)))) return null;
        continue;
      }
      const back = frag.slice(Math.max(0, m.index! - 800), m.index!);
      // The LAST endpoint word before the value.
      let last: { at: number; key: string } | null = null;
      for (const [r, k] of EP_WORDS) {
        for (const h of back.matchAll(new RegExp(r.source, 'gi'))) if (!last || h.index! > last.at) last = { at: h.index!, key: k };
      }
      // A generic "progression-free survival" label over a qualified PFS card
      // (a KM axis printing "Progression-free Survival" for rPFS) agrees.
      if (!last || mine.has(last.key) || (last.key === 'pfs' && ['rpfs', 'mpfs', 'icpfs'].some((k) => mine.has(k)))) return null;
      // "46% (PFS)": a bracketed endpoint right after the value labels it (Opus r9).
      const lab = /^\s*%?\s*\(([^()]{1,30})\)/.exec(frag.slice(m.index! + m[0].length, m.index! + m[0].length + 40));
      if (lab && [...epKeys(lab[1]!)].some((k) => mine.has(k))) return null;
    }
  }
  return seen ? `its statistic ${v} is printed under another endpoint, not "${ep.name}"` : null;
}

/**
 * The endpoint a value has in an "EP1 and EP2 were x and y, respectively"
 * sentence: the endpoint key, 'abstain' when the sentence is such a list but
 * its endpoints and values do not pair, or null when it is no endpoint list.
 *
 * adv-b721de3: only a COORDINATED run of two or more endpoint words ("PFS and
 * OS", "rPFS, MFS and OS") is an endpoint list. "PFS was 60% and 40% in arms
 * A and B, respectively" lists arms under one endpoint, and "With OS as the
 * primary endpoint, PFS was 88% and 80% ..." names OS outside the list: both
 * are no endpoint list (null), so the nearest-endpoint rule gives the value
 * to PFS. The run may also follow the values ("88% and 93% for PFS and OS,
 * respectively"). More values than endpoints pair only in a layout the
 * punctuation shows: "x vs y and z vs w" (one chain per endpoint) or
 * "x and y, z and w" (one group per cohort, endpoints in order).
 */
function respectivelyEndpoint(frag: string, at: number, end: number): string | 'abstain' | null {
  const tail = /^[^;]*?\brespectively\b/i.exec(frag.slice(end, end + 300).replace(/\.(?!\d)\s[\s\S]*$/, ''));
  if (!tail) return null;
  const sStart = Math.max(0, ...[...frag.slice(0, at).matchAll(/;|\.(?!\d)\s/g)].map((x) => x.index! + x[0].length));
  const sEnd = end + tail[0].length;
  const sent = frag.slice(sStart, sEnd);
  const hits: Array<{ s: number; e: number; key: string }> = [];
  for (const [r, k] of EP_WORDS) for (const h of sent.matchAll(new RegExp(r.source, 'gi'))) hits.push({ s: h.index!, e: h.index! + h[0].length, key: k });
  hits.sort((a, b) => b.e - b.s - (a.e - a.s) || a.s - b.s);
  const eps: typeof hits = [];
  for (const h of hits) if (!eps.some((o) => h.s < o.e && h.e > o.s)) eps.push(h);
  eps.sort((a, b) => a.s - b.s);
  const valAt = at - sStart;
  // The coordinated run that contains endpoint i: neighbours joined only by
  // a comma, "and", "or", "/" or "&".
  const SEP = /^\s*(?:,\s*)?(?:(?:and|or|&|\/)\s*)?$/i;
  const runAround = (i: number): typeof eps => {
    let a = i;
    let b = i;
    while (a > 0 && SEP.test(sent.slice(eps[a - 1]!.e, eps[a]!.s))) a--;
    while (b < eps.length - 1 && SEP.test(sent.slice(eps[b]!.e, eps[b + 1]!.s))) b++;
    return eps.slice(a, b + 1);
  };
  const lastBefore = eps.map((h, i) => ({ h, i })).filter((x) => x.h.e <= valAt).pop();
  const firstAfter = eps.findIndex((h) => h.s >= valAt);
  let run: typeof eps = [];
  let from = 0;
  let to = sent.length;
  if (lastBefore && runAround(lastBefore.i).length >= 2 && runAround(lastBefore.i).at(-1) === lastBefore.h) {
    run = runAround(lastBefore.i);
    from = lastBefore.h.e;
    // The values end where the next endpoint word starts.
    to = firstAfter >= 0 ? eps[firstAfter]!.s : sent.length;
  } else if (firstAfter >= 0 && runAround(firstAfter).length >= 2 && runAround(firstAfter)[0] === eps[firstAfter]) {
    // "88% and 93% for PFS and OS, respectively": the run follows the values.
    run = runAround(firstAfter);
    from = lastBefore ? lastBefore.h.e : 0;
    to = eps[firstAfter]!.s;
  } else return null;
  const n = run.length;
  // The values: numbers between `from` and `to`, outside brackets, not a p
  // value or a timepoint.
  const region = sent.slice(from, to).replace(/\([^()]*\)|\[[^\[\]]*\]/g, (x) => ' '.repeat(x.length));
  const vals = [...region.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/g)]
    .filter((x) => !/\bp\s*[=<>≤≥]\s*$/i.test(region.slice(Math.max(0, x.index! - 5), x.index!)))
    // A timepoint is "5-year" or "at 5 years"; "12.1 and 30.2 months" are
    // the values of a median list, not a timepoint.
    .filter((x) => {
      const after = region.slice(x.index! + x[0].length, x.index! + x[0].length + 10);
      if (/^\s*-\s*(?:years?|yrs?|months?|mos?|weeks?|days?)\b/i.test(after)) return false;
      const unit = /^\s*(?:years?|yrs?|months?|mos?|weeks?|days?)\b/i.test(after);
      return !(unit && /\b(?:at|by|after|within|through|beyond|until|over|of)\s*$/i.test(region.slice(Math.max(0, x.index! - 9), x.index!)));
    })
    .map((x) => ({ at: from + x.index!, end: from + x.index! + x[0].length }));
  const i = vals.findIndex((v) => v.at === valAt);
  if (i < 0) return 'abstain';
  if (vals.length === n) return run[i]!.key;
  if (vals.length % n !== 0) return 'abstain';
  const k = vals.length / n;
  const gaps = vals.slice(1).map((v, j) => sent.slice(vals[j]!.end, v.at));
  // Split the values where `split` says a gap starts a new group.
  const groups = (split: (g: string) => boolean): number[][] => {
    const out: number[][] = [[0]];
    gaps.forEach((g, j) => (split(g) ? out.push([j + 1]) : out[out.length - 1]!.push(j + 1)));
    return out;
  };
  if (gaps.some((g) => /\b(?:vs\.?|versus)\s*$/i.test(g))) {
    const chains = groups((g) => !/\b(?:vs\.?|versus)\s*$/i.test(g));
    if (chains.length === n && chains.every((c) => c.length === k)) return run[chains.findIndex((c) => c.includes(i))]!.key;
    return 'abstain';
  }
  const cohorts = groups((g) => /[,;]/.test(g));
  if (cohorts.length === k && cohorts.every((c) => c.length === n)) {
    const c = cohorts.find((x) => x.includes(i))!;
    return run[c.indexOf(i)]!.key;
  }
  return 'abstain';
}

export function sourceStatesPrimary(sourceText: string): boolean {
  // A slide list ("Endpoints / Primary / • Intracranial PFS") states it too
  // (Fable r2 C1.4): the line after "Primary" names a known endpoint.
  const t = sourceText.replace(/[•·▪●]/g, ' ');
  for (const m of t.matchAll(/(?:^|\n)\s*primary(?:\s+(?:end\s?-?points?|outcomes?|objectives?))?\s*:?\s*\n\s*([^\n]{3,60})/gi)) {
    if (epKeys(m[1]!).size > 0) return true;
  }
  // "No primary endpoint was specified" states that there is none (Codex 6).
  const re = new RegExp(SOURCE_STATES_PRIMARY.source, 'gi');
  for (const m of sourceText.matchAll(re)) {
    const before = sourceText.slice(Math.max(0, m.index! - 24), m.index!);
    const after = sourceText.slice(m.index! + m[0].length, m.index! + m[0].length + 40);
    if (/\b(?:no|not|without|neither)\s+(?:\w+\s+){0,2}$/i.test(before)) continue;
    if (/^\s*(?:was|were|is)\s+not\s+(?:specified|stated|reported|defined|pre-?specified)/i.test(after)) continue;
    return true;
  }
  return false;
}

const keepCase = (match: string, replacement: string) =>
  /^[A-Z]/.test(match) ? replacement.charAt(0).toUpperCase() + replacement.slice(1) : replacement;

// A sentence that hedges about the primary ("No primary endpoint stated in
// source", "not clear whether X was the primary endpoint") is the model being
// honest; stripping "primary" there would turn it into a different, false
// statement ("No endpoint stated"). Only affirmative labels are removed.
const HEDGE =
  /\b(?:not|no|never)\s+(?:\w+\s+){0,4}?(?:stated|reported|specified|given|named|identified|clear|disclosed|designated|prespecified)\b|\bnone\s+of\b|\bneither\b|\bwhether\b|\bunclear\b|\bunstated\b|\bunknown\b|\bno\s+(?:single\s+)?(?:stated\s+)?primary\b|\bdoes(?:n't| not)\s+state\b/i;

/** Remove affirmative "primary" labels from one prose string, sentence by sentence. */
export function stripPrimaryLabels(text: string): string {
  // Split KEEPING the separators (odd indices), so untouched text round-trips
  // byte for byte.
  return text
    .split(/((?<=[.!?])\s+)/)
    .map((sentence, i) => {
      if (i % 2 === 1 || HEDGE.test(sentence)) return sentence;
      const out = sentence
        .replace(/\*\*\s*Primary\s*:\s*\*\*\s*/g, '')
        // "1° EP (not) met" keeps its subject: "endpoint (not) met".
        .replace(/1°\s?EP\s+((?:not\s+)?met)\b/g, 'endpoint $1')
        .replace(/1°\s?EP\s*:?\s*/g, '')
        .replace(/\bco-?primary\s+(end\s?-?points?)\b/gi, (m, ep: string) => keepCase(m, ep.toLowerCase()))
        .replace(/\bprimary\s+(end\s?-?points?|outcomes?)\b/gi, (m, ep: string) => keepCase(m, ep.toLowerCase()))
        .replace(/\bPrimary\s*:\s*/g, '');
      // Tidy the gap a removed label leaves, only where one was removed.
      return out === sentence ? sentence : out.replace(/ {2,}/g, ' ');
    })
    .join('');
}

type Detail = string | { text?: string; subdetails?: unknown[] };
type StudyProse = {
  slug?: string;
  name: string;
  tldr?: string;
  details?: unknown[];
  analysis_sections?: Array<{ label: string; body: string }> | null;
  significance?: string | null;
  monday_clinic?: string | null;
  interpretation?: string | null;
  significance_by_specialty?: Record<string, string> | null;
  verdict?: { rationale?: string } | null;
  presentation?: { summary?: string | null; critique?: string[] } | null;
  design_brief?: { size: string | null; arms: Array<DesignArm | string> } | null;
  card_brief?: CardBrief | null;
};

/**
 * When the sources state no primary endpoint, strip "primary" labels from
 * every prose surface of the study. Mutates; returns the surfaces it changed.
 */
export function stripUngroundedPrimaryClaims(study: StudyProse, sourceText: string): string[] {
  if (sourceStatesPrimary(sourceText)) return [];
  const changed: string[] = [];
  const fix = (surface: string, text: string | null | undefined): string | null | undefined => {
    if (typeof text !== 'string') return text;
    const out = stripPrimaryLabels(text);
    if (out !== text) changed.push(surface);
    return out;
  };

  if (typeof study.tldr === 'string') study.tldr = fix('tldr', study.tldr) as string;
  if (Array.isArray(study.details)) {
    study.details = study.details.map((d, i) => {
      if (typeof d === 'string') return fix(`details[${i}]`, d);
      const det = d as Detail & object;
      if (det && typeof det === 'object') {
        const next: Record<string, unknown> = { ...det };
        if (typeof det.text === 'string') next.text = fix(`details[${i}]`, det.text);
        if (Array.isArray(det.subdetails)) {
          next.subdetails = det.subdetails.map((s, j) => (typeof s === 'string' ? fix(`details[${i}].${j}`, s) : s));
        }
        return next;
      }
      return d;
    });
  }
  if (Array.isArray(study.analysis_sections)) {
    study.analysis_sections = study.analysis_sections.map((s) => ({ ...s, body: fix(`section:${s.label}`, s.body) as string }));
  }
  for (const key of ['significance', 'monday_clinic', 'interpretation'] as const) {
    study[key] = fix(key, study[key]) as string | null;
  }
  if (study.significance_by_specialty) {
    for (const [k, v] of Object.entries(study.significance_by_specialty)) {
      study.significance_by_specialty[k] = fix(`significance:${k}`, v) as string;
    }
  }
  // v0.64: the card head's design line and arms are prose surfaces too.
  if (study.design_brief && typeof study.design_brief === 'object') {
    const b = study.design_brief;
    if (typeof b.size === 'string') b.size = (fix('design_brief.size', b.size) as string) || null;
    if (Array.isArray(b.arms)) {
      b.arms = b.arms.map((a, i) => {
        if (typeof a === 'string') return fix(`design_brief.arms[${i}]`, a) as string;
        // The arm NAME binds the chart and share line, so only the regimen is
        // relabelled.
        if (a && a.regimen && typeof a.regimen.text === 'string') {
          return { ...a, regimen: { ...a.regimen, text: fix(`design_brief.arms[${i}].regimen`, a.regimen.text) as string } };
        }
        return a;
      });
    }
  }
  // v0.65: the clinic-brief card's prose surfaces.
  if (study.card_brief && typeof study.card_brief === 'object') {
    const cb = study.card_brief;
    const fixG = (surface: string, g: G | null): G | null =>
      g && typeof g.text === 'string' ? { ...g, text: fix(surface, g.text) as string } : g;
    cb.share_line = fixG('card_brief.share_line', cb.share_line);
    cb.who = fixG('card_brief.who', cb.who);
    cb.question = (fix('card_brief.question', cb.question) as string | null) ?? null;
    cb.key_point = (fix('card_brief.key_point', cb.key_point) as string | null) ?? null;
    for (const key of ['more', 'sure', 'compare', 'methods'] as const) {
      if (Array.isArray(cb.folds?.[key])) cb.folds[key] = cb.folds[key].map((g, i) => fixG(`card_brief.folds.${key}[${i}]`, g) as G);
    }
    for (const line of ['fits', 'not_for', 'not_yet'] as const) {
      if (Array.isArray(cb[line])) cb[line] = cb[line].map((it, i) => ({ ...it, text: fix(`card_brief.${line}[${i}]`, it.text) as string }));
    }
    // Every other rendered surface of the card head (Codex: a chart titled
    // "Primary endpoint: local control" survived). Arm names are left alone:
    // they bind the chart to the share line.
    const any = cb as unknown as Record<string, unknown>;
    if (typeof any.topic_subject === 'string') any.topic_subject = fix('card_brief.topic_subject', any.topic_subject);
    if (typeof any.label_reason === 'string') any.label_reason = fix('card_brief.label_reason', any.label_reason);
    else if (any.label_reason && typeof any.label_reason === 'object') any.label_reason = fixG('card_brief.label_reason', any.label_reason as G);
    const chart = any.chart as Record<string, unknown> | undefined;
    if (chart && typeof chart === 'object') {
      const fixAny = (surface: string, v: unknown): unknown =>
        typeof v === 'string' ? fix(surface, v) : v && typeof v === 'object' && typeof (v as G).text === 'string' ? fixG(surface, v as G) : v;
      for (const k of ['title', 'caption', 'reason', 'label', 'axis_label'] as const) {
        if (k in chart) chart[k] = fixAny(`card_brief.chart.${k}`, chart[k]);
      }
      if (Array.isArray(chart.groups)) {
        chart.groups = (chart.groups as Array<Record<string, unknown>>).map((g, i) => ({
          ...g,
          label: fixAny(`card_brief.chart.groups[${i}].label`, g.label),
          stat: fixAny(`card_brief.chart.groups[${i}].stat`, g.stat),
          note: fixAny(`card_brief.chart.groups[${i}].note`, g.note),
        }));
      }
      if (Array.isArray(chart.rows)) {
        chart.rows = (chart.rows as Array<Record<string, unknown>>).map((r, i) => ({
          ...r,
          label: fixAny(`card_brief.chart.rows[${i}].label`, r.label),
          sub: fixAny(`card_brief.chart.rows[${i}].sub`, r.sub),
          warn: fixAny(`card_brief.chart.rows[${i}].warn`, r.warn),
        }));
      }
    }
  }
  if (study.verdict && typeof study.verdict.rationale === 'string') {
    study.verdict.rationale = fix('verdict.rationale', study.verdict.rationale) as string;
  }
  if (study.presentation) {
    study.presentation.summary = fix('presentation.summary', study.presentation.summary) as string | null;
    if (Array.isArray(study.presentation.critique)) {
      study.presentation.critique = study.presentation.critique.map((c, i) => fix(`presentation.critique[${i}]`, c) as string);
    }
  }
  return changed;
}
