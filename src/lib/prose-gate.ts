// v0.66: a number check on every prose field, sentence by sentence.
//
// Fable and Opus method reviews (2026-12-09): card_brief items carry quotes and
// a strict gate, but tldr, significance, analysis_sections, interpretation,
// the verdict rationale, monday_clinic, open_questions and the detail bullets
// had no number check at all, and a fabricated "HR 0.52, p=0.003" in
// significance was kept. Those fields feed the folds, RSS, the share image,
// search, the JSON API and Phase 3. The check here is the token-level source
// match (sourceNumberCheck): weaker than a quote, but it stops an invented
// number, and graders found none in the gated fields, so it rarely fires.
//
// A failing sentence is removed; a field left empty becomes null. The TL;DR is
// never left empty: it falls back to the grounded Result line, then the name.

import { namedTrialsIn } from './comparator-grounding.ts';
import { epKeys } from './primary-claim.ts';

export type ProseCheck = (text: string) => string | null;

/**
 * A question is not a claim: "Does local control hold at 10 years?" asks about
 * a time, it asserts no result (Fable r2 C1.9). Durations in a question are
 * not checked; any other number in it is ("Will HR 0.52 hold?").
 */
export function questionCheck(check: ProseCheck): ProseCheck {
  return (text: string) =>
    /\?\s*$/.test(text.trim())
      ? check(
          text
            // A time the question asks about is exempt: "at 10 years", "beyond
            // the first 10 years", "for 18 months", "6 months of ADT", "10-year
            // OS". A claimed result is not: "improve to 50 months", "extended by
            // 12 months", "median OS of 50 months" (Codex r4, Opus r4).
            // Only "the first / next / initial / further" may sit between the
            // word and the number: "beyond the observed 50 months" claims a
            // result (Opus r5).
            .replace(/\b(?:at|beyond|after|past|through|until|within|for)\s+(?:(?:the\s+)?(?:first|next|initial|further)\s+)?(?:(?:at\s+least|up\s+to|about|approximately|around|nearly|more\s+than|over|less\s+than)\s+)?\d+(?:\.\d+)?\s*-?\s*(?:years?|yrs?|months?|mos?|weeks?|wks?|days?)\b/gi, ' ')
            // "6 months of ADT" names a treatment length; "14 months of added
            // survival" is a claimed result (Opus r5).
            .replace(/\b\d+(?:\.\d+)?\s*(?:years?|months?|weeks?|days?)\s+of\s+(?:adt|androgen|hormon\w*|endocrine|therapy|treatment|maintenance|adjuvant|neoadjuvant|immunotherapy|chemotherapy|chemo|radiotherapy|rt|abiraterone|enzalutamide|apalutamide|darolutamide|tamoxifen|\w+mab|\w+inib|\w+parib)\b/gi, ' ')
            .replace(/\b\d+(?:\.\d+)?-(?:year|month|week|day)\s+(?=(?:os|pfs|dfs|mfs|efs|rfs|bcss|css|lc|lrc|ibtr|overall|progression|disease|metastasis|event|recurrence|local|survival|control|rate|risk|incidence|toxicity|outcomes?)\b)/gi, ' '),
        )
      : check(text);
}

type Detail = string | { text?: string; subdetails?: string[]; [k: string]: unknown };

const ABBREV_END = /(?:\bvs|\be\.g|\bi\.e|\bet al|\bfig|\bno|\bapprox|\bca|\bcf|\bdr|\bref|\bmo|\byr|\bpts?)$/i;

/** Split prose into sentences without breaking decimals or common abbreviations. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?](?=\s+[A-Z(“"'])/g)) {
    const end = m.index! + 1;
    if (ABBREV_END.test(text.slice(Math.max(0, m.index! - 8), m.index!))) continue;
    out.push(text.slice(start, end).trim());
    start = end;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push(tail);
  return out.filter(Boolean);
}

/** The text with every sentence that fails the check removed, and the failures. */
export function gateText(text: string, check: ProseCheck): { text: string; failed: string[] } {
  const failed: string[] = [];
  const kept = splitSentences(text).filter((s) => {
    // "1°" / "2°" are endpoint ranks, not data.
    const bad = check(s.replace(/\b\d\s?°/g, ' '));
    if (bad) failed.push(`${bad} in "${s.length > 90 ? `${s.slice(0, 87)}...` : s}"`);
    return !bad;
  });
  return { text: kept.join(' '), failed };
}

export type ProseStudy = {
  name: string;
  tldr: string;
  details?: Detail[];
  significance?: string | null;
  significance_by_specialty?: Partial<Record<string, string>> | null;
  monday_clinic?: string | null;
  interpretation?: string | null;
  open_questions?: string[] | null;
  analysis_sections?: Array<{ label: string; body: string }> | null;
  verdict?: { rationale?: string; audience?: string; [k: string]: unknown } | null;
  card_brief?: { share_line?: { text: string } | null; result_from_tldr?: boolean } | null;
};

/** Gate every prose field of one study in place; returns one note per failure. */
export function gateStudyProse(study: ProseStudy, check: ProseCheck): string[] {
  const notes: string[] = [];
  const field = (name: string, value: string | null | undefined): string | null => {
    if (typeof value !== 'string' || !value.trim()) return value ?? null;
    const r = gateText(value, check);
    for (const f of r.failed) notes.push(`${name}: withheld a sentence with ${f}`);
    return r.text.trim() ? r.text : null;
  };

  const brief = study.card_brief;
  // A TL;DR the card gate refused (result_from_tldr false) is not shown as the
  // Result, but it still fed RSS, the share image, search and Phase 3
  // (adversarial review 1.7). Replace it with the grounded Result line.
  if (brief && brief.share_line?.text && brief.result_from_tldr === false) {
    notes.push('tldr: replaced by the grounded Result line (the card gate refused the TL;DR)');
    study.tldr = brief.share_line.text;
  }
  // Both result candidates refused: the TL;DR must not carry the rejected
  // claim onward to RSS, the share image or Phase 3 (Codex method review 1).
  if (brief && !brief.share_line?.text && brief.result_from_tldr === false) {
    notes.push('tldr: withheld (neither the Result line nor the TL;DR passed the card gate)');
    study.tldr = `${study.name}: result withheld, it could not be checked against the source.`;
  }
  study.tldr = field('tldr', study.tldr) ?? brief?.share_line?.text ?? study.name;
  study.significance = field('significance', study.significance);
  study.monday_clinic = field('monday_clinic', study.monday_clinic);
  study.interpretation = field('interpretation', study.interpretation);
  if (study.significance_by_specialty) {
    const out: Partial<Record<string, string>> = {};
    for (const [k, v] of Object.entries(study.significance_by_specialty)) {
      const g = field(`significance_by_specialty.${k}`, v);
      if (g) out[k] = g;
    }
    study.significance_by_specialty = Object.keys(out).length > 0 ? out : null;
  }
  if (study.verdict && typeof study.verdict.rationale === 'string') {
    const g = field('verdict.rationale', study.verdict.rationale);
    // A verdict needs a rationale; a fully withheld one says so plainly.
    study.verdict.rationale = g ?? 'Rationale withheld: it cited a number the sources do not print.';
  }
  if (study.verdict && typeof study.verdict.audience === 'string') study.verdict.audience = field('verdict.audience', study.verdict.audience) ?? undefined;
  if (Array.isArray(study.open_questions)) {
    const qCheck = questionCheck(check);
    const qs = study.open_questions
      .map((q) => {
        if (typeof q !== 'string' || !q.trim()) return q;
        const r = gateText(q, qCheck);
        for (const f of r.failed) notes.push(`open_questions: withheld a sentence with ${f}`);
        return r.text.trim() ? r.text : null;
      })
      .filter((q): q is string => Boolean(q));
    study.open_questions = qs.length > 0 ? qs : null;
  }
  if (Array.isArray(study.analysis_sections)) {
    const secs = study.analysis_sections
      .map((sec) => ({ ...sec, body: field(`analysis_sections.${sec.label}`, sec.body) ?? '' }))
      .filter((sec) => sec.body.trim());
    study.analysis_sections = secs.length > 0 ? secs : null;
  }
  if (Array.isArray(study.details)) {
    const out: Detail[] = [];
    for (const d of study.details) {
      if (typeof d === 'string') {
        const g = field('details', d);
        if (g) out.push(g);
        continue;
      }
      if (!d || typeof d !== 'object') continue;
      // A table row's cells are checked elsewhere (validateStudyTables); the
      // bullet text and its sub-bullets are prose.
      const text = typeof d.text === 'string' ? field('details', d.text) : null;
      const subs = Array.isArray(d.subdetails) ? d.subdetails.map((x) => field('details', x)).filter((x): x is string => Boolean(x)) : undefined;
      if (!text && (!subs || subs.length === 0) && !('table' in d)) continue;
      out.push({ ...d, text: text ?? '', ...(subs ? { subdetails: subs } : {}) });
    }
    study.details = out;
  }
  return notes;
}

const NOT_TRIALS = new Set([
  'SBRT', 'SABR', 'IMRT', 'VMAT', 'IGRT', 'PSMA', 'ECOG', 'NCCN', 'ASTRO', 'ASCO', 'ESMO', 'ESTRO', 'AACR', 'CTCAE', 'EQD2', 'HER2', 'EGFR',
  'PD-L1', 'PD-1', 'CTLA-4', 'TNM', 'MRI', 'PET-CT', 'PSMA-PET', 'FDG-PET', 'QOL', 'EPIC', 'IPSS', 'IPSS-R', 'EORTC', 'RTOG', 'NRG', 'SWOG', 'ADT', 'GU', 'GI',
  'HPV', 'MSI-H', 'MSS', 'BRCA', 'BRCA1', 'BRCA2', 'NSCLC', 'SCLC', 'HCC', 'CRPC', 'HSPC', 'MCRPC', 'MHSPC', 'NMIBC', 'MIBC', 'COVID-19', 'SARS-COV-2', 'WHO', 'FDA', 'EMA',
  'NICE', 'AJCC', 'UICC', 'FIGO', 'ISUP', 'GG4-5', 'T1-T2', 'T3-T4', 'N0-N1', 'IPD', 'RCT', 'RCTS', 'HR', 'OR', 'CI', 'IQR', 'NTCP', 'TCP', 'LQ', 'BED', 'ORR', 'PFS', 'OS', 'DFS', 'MFS', 'LC',
]);
const INSTRUMENTS = new Set(['QLQ-C30', 'QLQ-BR23', 'QLQ-PR25', 'QLQ-H&N35', 'EQ-5D', 'EQ-5D-5L', 'EPIC-26', 'EPIC-CP', 'FACT-G', 'FACT-B', 'FACT-P', 'PRO-CTCAE', 'MDASI-HN', 'DO-IMRT', 'SIB-IMRT', 'IMRT-SIB', 'MR-LINAC', 'CT-SIM', 'PSMA-PET', 'FDG-PET', 'PET-CT', 'CBCT-IGRT', 'SBRT-SIB', 'HDR-BT', 'LDR-BT']);
const TRIAL_TOKEN = /\b[A-Z][A-Za-z0-9]*(?:-[A-Z0-9][A-Za-z0-9]*)+\b|\b[A-Z]{4,}[0-9]*\b/g;

// Codex/Opus r4: which part of a sentence belongs to a trial name.
// BEFORE the name, the clause starts after the nearest cut (, ; : ( ) and
// while whereas vs versus) or the end of another trial's name. AFTER the name,
// it runs to the next other trial name, the card's own study ("our trial",
// "this study"), ; while whereas, or the sentence end: "SABR-COMET improved
// OS and PFS (HR 0.35)" and "SABR-COMET reported a benefit, with HR 0.35"
// attach 0.35 to SABR-COMET. One exception: "Unlike X, ..." ends at its comma.
const OWN_PHRASE = /\b(?:our|this|the present|the current|the index)\s+(?:trial|study|analysis|cohort|series|report)\b|\bwe\b|\bhere\b/gi;
function trialClause(sentence: string, tok: string, at: number, own: Set<string>): string {
  const otherNames: Array<[number, number]> = [];
  for (const m of sentence.matchAll(TRIAL_TOKEN)) {
    const u = m[0].toUpperCase();
    if (m.index === at || u === tok.toUpperCase()) continue;
    if (own.has(u) || (!NOT_TRIALS.has(u) && !INSTRUMENTS.has(u) && namedTrialsIn(m[0]).length > 0)) otherNames.push([m.index!, m.index! + m[0].length]);
  }
  for (const m of sentence.matchAll(OWN_PHRASE)) otherNames.push([m.index!, m.index! + m[0].length]);
  const before = [...sentence.matchAll(/;|,(?!\d)|:\s|\(|\)|\bwhile\b|\bwhereas\b|\band\b|\bvs\.?\b|\bversus\b/g)].map((m) => m.index! + m[0].length);
  // A citation in brackets after the claim ("HR 0.62 (SABR-COMET)") owns the
  // claim before the bracket: run the clause back past the "(" to the last
  // hard cut (Opus r5).
  // Only a bare citation: "(vs 42% in SABR-COMET)" or "(SABR-COMET: 42%)"
  // holds its own comparison, and the claim before it is the study's own (Opus r6).
  const open = sentence.lastIndexOf('(', at);
  const close = sentence.indexOf(')', at);
  const inside = open >= 0 ? sentence.slice(open + 1, close < 0 ? sentence.length : close).replace(tok, ' ') : '';
  const inParen = open >= 0 && !sentence.slice(open, at).includes(')') && !/\d|\b(?:vs\.?|versus|compared|than|unlike|whereas)\b/i.test(inside.replace(/\b(?:19|20)\d\d\b|\bn\s*=\s*\d+|\b(?:ref(?:erence)?s?\.?|phase)\s*\d+|\bNCT\d{8}\b|\[\s*\d+(?:\s*[,–-]\s*\d+)*\s*\]|\b\d{2,}\s*(?:\(\d+\)\s*)?:\s*\d{2,}(?:\s*[–-]\s*\d+)?/gi, ' '));
  const cuts = inParen
    ? [...sentence.slice(0, open).matchAll(/;|,(?!\d)|:\s|\bwhile\b|\bwhereas\b/g)].map((m) => m.index! + m[0].length)
    : before.filter((c) => c <= at);
  const cs = Math.max(0, ...cuts, ...otherNames.map(([, e]) => e).filter((e) => e <= (inParen ? open : at)));
  const hard = [...sentence.matchAll(/;|\bwhile\b|\bwhereas\b/g)].map((m) => m.index!);
  let ce = Math.min(sentence.length, ...hard.filter((c) => c > at), ...otherNames.map(([st]) => st).filter((st) => st > at));
  if (/\b(?:unlike|compared with|in contrast to|versus|vs\.?)\s+(?:the\s+)?$/i.test(sentence.slice(Math.max(0, at - 25), at))) {
    const comma = sentence.indexOf(',', at + tok.length);
    if (comma >= 0) ce = Math.min(ce, comma);
  }
  // A sentence-initial lead-in naming the trial ("Consistent with SABR-COMET
  // data, ...", "Like the X trial, ...", "Building on X results, ...") ends at
  // its comma; the rest is the card's own study (Opus r5).
  const lead = sentence.slice(at + tok.length).search(/,/);
  // Only a COMPARISON lead-in: "In SABR-COMET, OS was 38%" gives 38 to it.
  const LEAD_IN = /^\s*(?:consistent with|in line with|in keeping with|like|as in|as with|as seen in|similar(?:ly)? to|building on|echoing|mirroring|following)\s+(?:the\s+)?(?:[\w-]+\s+)?$/i;
  const afterComma = sentence.slice(at + tok.length + lead + 1);
  // "Like SABR-COMET, which reported an HR of 0.62, ..." still describes the trial (Opus r6).
  const relative = /^\s*(?:which|where|whose|who|that|reporting|showing|in\s+which|having|whereby)\b|^\s*(?:with|at)\b[^,]*\d[^,]*,/i.test(afterComma);
  if (lead >= 0 && lead <= 25 && !relative && LEAD_IN.test(sentence.slice(0, at)) && !/\d/.test(sentence.slice(at + tok.length, at + tok.length + lead))) {
    ce = Math.min(ce, at + tok.length + lead);
  }
  return sentence.slice(cs, ce);
}

/**
 * v0.66 (Codex method review 13): a trial named in prose must be one the
 * sources name, and a number stated with it must share a source sentence with
 * that name. "SABR-COMET reported HR 0.62" from "Our study reports HR 0.62"
 * passed the comparator gate, even with SABR-COMET absent from every source.
 * The card's own trial (its name, its slug words) is exempt.
 */
export function attributionCheck(sourceText: string, ownNames: string[]): ProseCheck {
  const src = sourceText.replace(/\s+/g, ' ');
  const srcLower = src.toLowerCase();
  const sentences = src.split(/(?<=[.!?;])\s+|␞/).map((s) => s.toLowerCase());
  const own = new Set(ownNames.flatMap((n) => (n.match(TRIAL_TOKEN) ?? []).map((t) => t.toUpperCase())));
  return (sentence: string) => {
    for (const tok of sentence.match(TRIAL_TOKEN) ?? []) {
      const up = tok.toUpperCase();
      if (NOT_TRIALS.has(up) || own.has(up) || /^(?:T|N|M|G|V|D)\d/.test(up) || /\d{4}$/.test(up)) continue;
      // Only identified trial names: a cue word beside it, or an all-capitals
      // hyphenated acronym. Isotopes (Iridium-192, Lu-177), instruments
      // (QLQ-C30, EQ-5D) and techniques (DO-IMRT) are not trials (Codex r3).
      // Fable r2 C1.7: only what the comparator gate treats as a trial name
      // (a 3+ capital lead, not an endpoint, statistic, modality, stage or
      // roman numeral): never "Sub-HR", "Iridium-192", "I-III", "Fine-Gray",
      // "DS-GPA", "HA-WBRT", "T-DM1", nor the study's own arm names.
      // And only where a sentence calls it one: the prose ("SABR-COMET
      // reported ...") or a source ("the PACE-B trial"). PMRT, ALND, IBTR and
      // AAPM are capitals, not trials (corpus: 592 of 6892 sentences flagged
      // before this rule).
      const isotope = /^[A-Z][a-z]?-\d{1,3}$|^[A-Z][a-z]+-\d{2,3}$/.test(tok);
      if (isotope || INSTRUMENTS.has(up) || namedTrialsIn(tok).length === 0) continue;
      const e = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cue = new RegExp(`\\b${e}(?:'s)?\\s+(?:\\w+\\s+){0,1}(?:trials?|study|showed|reported|found|demonstrated|met|enrolled|randomi[sz]ed|investigators)\\b|\\b(?:trials?|study)\\s+(?:\\w+\\s+)?${e}\\b`, 'i').test(sentence);
      const t = tok.toLowerCase();
      if (!srcLower.includes(t)) {
        if (cue) return `${tok} (no source names it)`;
        continue;
      }
      const srcCue = new RegExp(`\\b${e.toLowerCase()}\\b[^.]{0,60}\\b(?:trials?|study|randomi[sz]ed|phase\\s*(?:[123]|i{1,3}))\\b|\\b(?:trials?|study|randomi[sz]ed)\\b[^.]{0,40}\\b${e.toLowerCase()}\\b`).test(srcLower);
      if (!cue && !srcCue) continue;
      // Numbers in the trial name's own clause only, never a year or a digit
      // inside a name ("Z11", "B-51", "GU005").
      const at = sentence.indexOf(tok);
      const clause = trialClause(sentence, tok, at, own);
      // An allocation ratio ("1:1", "2:1") is no trial result (Opus r8 C2).
      const nums = [...clause.matchAll(/(?<![\w.]|[A-Za-z]-|\d:)\d+(?:\.\d+)?(?![\w]|:\d)/g)].map((m) => m[0]).filter((n) => !/^(?:19|20)\d\d$/.test(n));
      if (nums.length === 0) continue;
      const withTok = sentences.filter((s) => s.includes(t));
      for (const n of nums) {
        if (tok.includes(n)) continue;
        if (!withTok.some((s) => new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}(?![\\d]|\\.\\d)`).test(s))) return `${n} beside ${tok} (no source sentence gives ${tok} that number)`;
      }
    }
    return null;
  };
}

// "The slides shown give no survival numbers" while the card prints 2-year OS
// with its CI: the repair pass rewrites card_brief, not the rationale or the
// bullets (Fable r3 B1, Wait or Treat). A sentence that says the sources give
// no <topic> numbers is removed when a card item prints a number for that
// topic.
// The topic may come after the noun ("no data on toxicity"). A sentence with
// no topic, or a scope word (mature, long-term, subgroup, final, per arm), is a
// caveat and stays (Opus r6).
const ABSENCE_SCOPE = /\b(?:mature|immature|long-term|longer-term|subgroups?|final|per[- ]arm|by arm|updated|later|beyond|status|cohorts?|patients with|by\s+(?:arm|subgroups?|stage|status|histology|pd-?l1|age|sex|site|dose|risk))\b|\b(?:at|after)\s+\d|(?<!\b(?:either|both|each|any|all|two)\s+)\bgroups?\b|\bafter\s+(?!randomi[sz]ation|enrol?ment|inclusion|registration|treatment\b)[a-z]/i;
const ABSENCE_AFTER = /\bno\s+(?:\w+\s+){0,2}?(?:numbers?|data|results?|figures?|values?|estimates?)\s+(?:on|for|about|of)\s+((?:[\w-]+\s*){1,4})/i;
const ABSENCE = /\b(?:gives?|reports?|shows?|prints?|provides?|includes?|has|have|offers?)\s+no\s+((?:[\w-]+\s+){0,3}?)(?:numbers?|data|results?|figures?|values?|estimates?)\b|\bno\s+((?:[\w-]+\s+){0,3}?)(?:numbers?|data|results?|figures?)\s+(?:are|were|is|was)\s+(?:shown|given|reported|printed|available)\b/i;
const topicKeys = (words: string): Set<string> => {
  const k = epKeys(words);
  if (/\bsurvival\b/i.test(words) && k.size === 0) k.add('os');
  return k;
};
type CardItems = { card_brief?: Record<string, unknown> | null };
function cardItemTexts(study: CardItems): string[] {
  const cb = study.card_brief;
  if (!cb) return [];
  const out: string[] = [];
  const g = (x: unknown) => (typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x as { text?: unknown }).text === 'string' ? (x as { text: string }).text : null);
  for (const k of ['share_line', 'primary', 'follow_up', 'safety', 'who']) { const t = g(cb[k]); if (t) out.push(t); }
  const folds = cb.folds as Record<string, unknown[]> | undefined;
  for (const items of Object.values(folds ?? {})) for (const it of items ?? []) { const t = g(it); if (t) out.push(t); }
  return out;
}
export function dropContradictedAbsence(study: ProseStudy & CardItems): string[] {
  const items = cardItemTexts(study).filter((t) => /\d/.test(t));
  if (items.length === 0) return [];
  const notes: string[] = [];
  const fix = (field: string, text: string | null | undefined): string | null | undefined => {
    if (typeof text !== 'string' || !ABSENCE.test(text)) return text;
    const kept = splitSentences(text).filter((sent) => {
      const m = ABSENCE.exec(sent);
      if (!m) return true;
      const topic = `${(m[1] ?? m[2] ?? '').trim()} ${ABSENCE_AFTER.exec(sent)?.[1] ?? ''}`.trim();
      const keys = topicKeys(topic);
      const shown = !ABSENCE_SCOPE.test(sent) && keys.size > 0 && items.some((t) => [...topicKeys(t)].some((k) => keys.has(k)));
      if (shown) notes.push(`${field}: removed "${sent.length > 90 ? `${sent.slice(0, 87)}...` : sent}" (the card prints those numbers)`);
      return !shown;
    });
    return kept.join(' ');
  };
  if (study.verdict && typeof study.verdict.rationale === 'string') {
    const before = notes.length;
    const r = fix('verdict.rationale', study.verdict.rationale);
    // A rationale is never left empty: keep it, and drop the note.
    if (r) study.verdict.rationale = r;
    else notes.length = before;
  }
  study.significance = fix('significance', study.significance) ?? study.significance;
  study.interpretation = fix('interpretation', study.interpretation) ?? study.interpretation;
  if (Array.isArray(study.details)) study.details = study.details.map((d) => (typeof d === 'string' ? fix('details', d) ?? d : d)).filter((d) => d !== '');
  return notes;
}
