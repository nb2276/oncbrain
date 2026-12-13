// v0.65: the clinic-brief card. Schema, shape guard and the deterministic
// grounding gate for `card_brief`, the Phase 2 field behind the question-first
// study card (spec: docs/plans/v0.65-card-brief.md).
//
// The card rests at: evidence label, title, topic, paper link, the question
// (ASKED), the arms or the population (ARMS / GROUPS / WHO / PANEL), who the
// result fits and who it is not for, ONE chart, and what is not known yet.
// Depth sits in three closed folds named as questions.
//
// Every value that carries a number is a G (grounded-text.ts): display text
// plus verbatim source quotes. This gate runs AFTER the resume cache in
// buildDigest, so a cached study always meets the current rules, and it is
// pure: no I/O, no clock, no model. What it refuses:
//   - a quote that is not a span of the sources;
//   - a number in a G that is not in its own quotes (derived numbers);
//   - a hedged source number ("such as p=0.002") stated firmly;
//   - an acronym beside a number that the sources never print;
//   - an exclusion whose anchor is not stated, or a "scope" anchor taken from
//     a result sentence, or a built numeric range, or an endpoint under Not for,
//     or a patient group under Not yet;
//   - a chart cell whose plotted value is not the first number of its label, a
//     bound drawn as a point, a forest row with no CI, a single value with no
//     comparator, a value below the no-data edge not marked as outside;
//   - a share line that binds a value to an arm the chart does not give it.
// Withhold policy: one failing chart cell makes the whole chart abstain (half a
// comparison misleads); a failing fold or exclusion item is dropped; a failing
// share line falls back to the title and link; when every Not-for item fails
// the card says "Not available", never "None found".

import {
  gFailure,
  gText,
  hasDigit,
  normText,
  numbersIn,
  parseG,
  sentenceOf,
  wideSentenceOf,
  spanIn,
  stripG,
  type G,
  type GField,
  type GroundCtx,
  dataText,
  labelFailure,
  cardNumbers,
  labelTokens,
} from './grounded-text.ts';
import { basisScope, type SourceBasis } from './source-basis.ts';
import { armFailure, valueHasArm, unitFailure, boundFailure, nonSigFailure, labelFailure as chartLabelFailure, favoursFailure } from './meaning-gate.ts';
import { sourceStatesPrimary, primaryEndpointMismatch, primaryStatMismatch, statedPrimaryPhrases, epKeys, endpointAgrees } from './primary-claim.ts';
import { unlicensedArmWord, type DesignArm, type DesignBrief } from './design-brief.ts';

export type CardKind =
  | 'trial'
  | 'cohort'
  | 'audit'
  | 'pooled'
  | 'modelling'
  | 'review'
  | 'consensus'
  | 'methods'
  | 'editorial';
export const CARD_KINDS: readonly CardKind[] = [
  'trial', 'cohort', 'audit', 'pooled', 'modelling', 'review', 'consensus', 'methods', 'editorial',
];

export type Anchor =
  | { kind: 'quote'; span: string }
  | { kind: 'scope'; span: string }
  | { kind: 'absent'; terms: string[] };

/** A Fits / Not for / Not yet item. `anchor` is stripped before publish. */
export type ExclusionItem = { text: string; anchor?: Anchor };

export type NotYetLabel = 'not_yet' | 'not_reported' | 'not_analysed' | 'not_given' | 'not_studied' | 'not_modelled';
const NOT_YET_LABELS: readonly NotYetLabel[] = ['not_yet', 'not_reported', 'not_analysed', 'not_given', 'not_studied', 'not_modelled'];

type Quoted = { quotes?: string[]; field?: GField };

export type BarRow = Quoted & { arm: string; value: number; display: string };
export type BarGroup = { label: G; stat: G | null; note: G | null; rows: BarRow[] };
export type ForestRow = Quoted & {
  label: G;
  sub: G | null;
  warn: G | null;
  est: number;
  lo: number;
  hi: number;
  display: string;
};
export type RangeCi = Quoted & { lo: number; hi: number; display: string };
export type RangeBound = Quoted & { value: number; display: string; dir: 'gt' | 'lt' };
export type RangeRef = Quoted & { value: number; display: string };
export type DoseRow = Quoted & { arm: string; value: number; display: string; conv: string; outside: boolean };
export type DoseGroup = { label: string; rows: DoseRow[]; stat?: G | null };
export type IconItem = Quoted & { kind: 'ok' | 'fail'; count: number };
export type IconGroup = { label: string; right: G; items: IconItem[] };

type ChartCommon = { title: string; caption: G | null };
export type CardChart =
  | { kind: 'abstain'; reason: string }
  | (ChartCommon & { kind: 'arm_bars'; groups: BarGroup[] })
  | (ChartCommon & { kind: 'ratio_forest'; rows: ForestRow[]; margin?: { value: number; label: G } | null })
  | (ChartCommon & { kind: 'range_axis'; label: string; ci: RangeCi | null; bound: RangeBound | null; ref: RangeRef | null })
  | (ChartCommon & {
      kind: 'dose_rows';
      unit: string;
      domain: [number, number];
      ticks: number[];
      zone: (Quoted & { edge: number }) | null;
      groups: DoseGroup[];
      axis_label: G | null;
    })
  | (ChartCommon & { kind: 'icon_array'; groups: IconGroup[] });
export type ChartKind = CardChart['kind'];

export type CardFolds = { more: G[]; sure: G[]; compare: G[]; methods: G[] };

export type CardBrief = {
  card_kind: CardKind;
  label_reason: G | null;
  topic_subject: string | null;
  question: string | null;
  key_point: string | null;
  who: G | null;
  /** v0.66: the endpoint the sources call primary and whether it was met,
   *  in one quoted line ("Primary: intracranial PFS, not met (HR 0.82, p=0.26)"). */
  primary?: G | null;
  /** v0.66: median follow-up, quoted. */
  follow_up?: G | null;
  /** v0.66: the headline safety finding (grade 3 or higher), quoted. */
  safety?: G | null;
  /** Set when the gate withheld the model's Who line, so the card can say
   *  "unknown" instead of showing nothing (missing data renders as unknown). */
  who_withheld?: boolean;
  /** Set at build when the share line was withheld and the TL;DR passed the
   *  number and arm-binding checks, so the card may show it as the Result. */
  result_from_tldr?: boolean;
  fits: ExclusionItem[];
  not_for: ExclusionItem[];
  /** Build-stamped: 'none' = the model listed none; 'unavailable' = every
   *  item it listed failed the gate. Absent before grounding. */
  not_for_status?: 'listed' | 'none' | 'unavailable';
  not_yet: ExclusionItem[];
  not_yet_label: NotYetLabel | null;
  chart: CardChart;
  share_line: G | null;
  folds: CardFolds;
};

// ── shape guard ──────────────────────────────────────────────────────────────

function str(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : null;
}
function num(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}
function quotesOf(o: Record<string, unknown>): Quoted {
  const raw = o.quotes ?? o.quote;
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const quotes = list.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).map((q) => q.trim());
  const out: Quoted = {};
  if (quotes.length > 0) out.quotes = quotes.slice(0, 8);
  if (o.field === 'card') out.field = 'card';
  return out;
}
function obj(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
// Result-line sentences: a split needs an upper-case letter or a digit after
// it (case-sensitive: "12 mo. with SRS" is one sentence), never after an
// abbreviation ("vs.", "approx."; Opus r8, r9).
const splitShareSentences = (text: string): string[] => text.split(/(?<!\b(?:[Vv]s|[Aa]pprox|[Cc]a|al|[Ff]ig|[Rr]ef|[Nn]o|e\.g|i\.e)\.)(?<=[.!?])\s+(?=[A-Z0-9])/);
// Keeping sents[0..k) and dropping the rest is refused when the dropped part
// qualifies the kept result (Opus r8, r9). Shared by the gate's trim and the
// >45-word parse trim (opus r10: the parse trim had only the contrast check).
function trimBlocked(sents: string[], k: number): boolean {
  const kept = sents.slice(0, k).join(' ');
  const dropped = sents.slice(k).join(' ');
  const contrast = /^(?:however|but|although|though|yet|only|this|that|these|those|it)\b/i.test(sents[k] ?? '');
  const qualifier = /not\s+(?:statistically\s+)?significant|non-?significant|\bNS\b|\bp\s*[=<>≤≥]|\bHR\b|hazard|respectively|non-?inferior\w*|margin|favou?r\w*/i.test(dropped);
  const ownStats = /\bp\s*[=<>≤≥]|\bCI\b|\bHR\b|significan|non-?inferior/i.test(kept);
  const keptKeys = epKeys(kept);
  const nonSigOfKept = sents.slice(k).some((x) => /not\s+(?:statistically\s+)?significant|non-?significant|\bNS\b/i.test(x) && (epKeys(x).size === 0 || [...epKeys(x)].some((y) => keptKeys.has(y))));
  const sigOwn = /\bp\s*[=<>≤≥]|\bCI\b|significan/i.test(kept);
  const scope = /\bonly\s+(?:in|among|for|when|if|after)\b|\b(?:confined|limited|restricted)\s+to\b|\bsubgroups?\b|per-?protocol|as-treated/i.test(dropped);
  return contrast || scope || (qualifier && !ownStats) || (nonSigOfKept && !sigOwn);
}

function parseAnchor(raw: unknown): Anchor | undefined {
  const o = obj(raw);
  if (!o) return undefined;
  if ((o.kind === 'quote' || o.kind === 'scope') && typeof o.span === 'string' && o.span.trim()) {
    return { kind: o.kind, span: o.span.trim() };
  }
  if (o.kind === 'absent' && Array.isArray(o.terms)) {
    const terms = o.terms.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim());
    if (terms.length > 0) return { kind: 'absent', terms: terms.slice(0, 8) };
  }
  return undefined;
}

function parseItems(raw: unknown, max: number): ExclusionItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ExclusionItem[] = [];
  for (const it of raw) {
    const o = obj(it);
    const text = o ? str(o.text, 90) : str(it, 90);
    if (!text) continue;
    const item: ExclusionItem = { text };
    const anchor = o ? parseAnchor(o.anchor) : undefined;
    if (anchor) item.anchor = anchor;
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

function parseGList(raw: unknown, max: number): G[] {
  if (!Array.isArray(raw)) return [];
  const out: G[] = [];
  for (const it of raw) {
    const g = parseG(it, 300);
    if (g) out.push(g);
    if (out.length >= max) break;
  }
  return out;
}

// A label the model may write as a plain string or as a grounded item
// ({text, quotes}); only its text is drawn. Labels carry no numbers that the
// chart plots, and the literal sweep still checks every digit on the card.
function labelText(raw: unknown, max: number): string | null {
  if (typeof raw === 'string') return str(raw, max);
  const o = obj(raw);
  return o ? str(o.text, max) : null;
}

function parseChart(raw: unknown): CardChart {
  const o = obj(raw);
  const abstain = (reason: string): CardChart => ({ kind: 'abstain', reason });
  if (!o || typeof o.kind !== 'string') return abstain('No chart.');
  if (o.kind === 'abstain') return abstain(str(o.reason, 120) ?? 'No chart.');
  const title = str(o.title, 120) ?? '';
  const caption = o.caption === null || o.caption === undefined ? null : parseG(o.caption, 200);
  // Every refusal names its cause, so a withheld chart is diagnosable from the
  // build log instead of only "malformed" (holdout build, 2026-12-08).
  const bad = (why = 'shape') => abstain(`No chart: the chart data was malformed (${o.kind}: ${why}).`);
  if (o.kind === 'arm_bars') {
    if (!Array.isArray(o.groups)) return bad('groups');
    const groups: BarGroup[] = [];
    for (const g of o.groups.slice(0, 3)) {
      const go = obj(g);
      const label = go ? parseG(go.label, 120) : null;
      if (!go || !label || !Array.isArray(go.rows)) return bad('bar group label or rows');
      const rows: BarRow[] = [];
      for (const r of go.rows.slice(0, 4)) {
        const ro = obj(r);
        const arm = ro ? str(ro.arm, 60) : null;
        const value = ro ? num(ro.value) : null;
        const display = ro ? str(ro.display, 20) : null;
        if (!ro || !arm || value === null || !display) return bad('bar row needs arm, value and display');
        rows.push({ arm, value, display, ...quotesOf(ro) });
      }
      groups.push({
        label,
        stat: go.stat ? parseG(go.stat, 60) : null,
        note: go.note ? parseG(go.note, 160) : null,
        rows,
      });
    }
    return { kind: 'arm_bars', title, caption, groups };
  }
  if (o.kind === 'ratio_forest') {
    if (!Array.isArray(o.rows)) return bad('rows');
    const rows: ForestRow[] = [];
    for (const r of o.rows.slice(0, 5)) {
      const ro = obj(r);
      if (!ro) return bad('forest row');
      const label = parseG(ro.label, 80);
      const est = num(ro.est);
      const lo = num(ro.lo);
      const hi = num(ro.hi);
      const display = str(ro.display, 40);
      if (!label || est === null || !display) return bad('forest row needs label, est and display');
      rows.push({
        label,
        sub: ro.sub ? parseG(ro.sub, 120) : null,
        warn: ro.warn ? parseG(ro.warn, 120) : null,
        est,
        lo: lo ?? NaN,
        hi: hi ?? NaN,
        display,
        ...quotesOf(ro),
      });
    }
    // A noninferiority margin the source prints ("HR had to be below 1.44"),
    // drawn as a dashed line (six-card evaluation: SENOMAC).
    const mo = obj(o.margin);
    const mv = mo ? num(mo.value) : null;
    const ml = mo ? parseG(mo.label, 80) : null;
    const margin = mv !== null && mv > 0 && ml ? { value: mv, label: ml } : null;
    return { kind: 'ratio_forest', title, caption, rows, margin };
  }
  if (o.kind === 'range_axis') {
    const ci = obj(o.ci);
    const bound = obj(o.bound);
    const ref = obj(o.ref);
    const label = str(o.label, 80) ?? '';
    const out: CardChart = {
      kind: 'range_axis',
      title,
      caption,
      label,
      ci: ci && num(ci.lo) !== null && num(ci.hi) !== null && str(ci.display, 40)
        ? { lo: ci.lo as number, hi: ci.hi as number, display: str(ci.display, 40)!, ...quotesOf(ci) }
        : null,
      bound: bound && num(bound.value) !== null && str(bound.display, 60) && (bound.dir === 'gt' || bound.dir === 'lt')
        ? { value: bound.value as number, display: str(bound.display, 60)!, dir: bound.dir, ...quotesOf(bound) }
        : null,
      ref: ref && num(ref.value) !== null && str(ref.display, 60)
        ? { value: ref.value as number, display: str(ref.display, 60)!, ...quotesOf(ref) }
        : null,
    };
    return out;
  }
  if (o.kind === 'dose_rows') {
    const domain = Array.isArray(o.domain) && o.domain.length === 2 ? [num(o.domain[0]), num(o.domain[1])] : null;
    if (!domain || domain[0] === null || domain[1] === null || !Array.isArray(o.groups)) return bad('domain or groups');
    const ticks = Array.isArray(o.ticks) ? o.ticks.map(num).filter((t): t is number => t !== null).slice(0, 12) : [];
    const zo = obj(o.zone);
    const groups: DoseGroup[] = [];
    for (const g of o.groups.slice(0, 3)) {
      const go = obj(g);
      const label = go ? labelText(go.label, 80) : null;
      if (!go || !label || !Array.isArray(go.rows)) return bad('group label or rows');
      const rows: DoseRow[] = [];
      for (const r of go.rows.slice(0, 4)) {
        const ro = obj(r);
        const arm = ro ? str(ro.arm, 60) : null;
        const value = ro ? num(ro.value) : null;
        const display = ro ? str(ro.display, 20) : null;
        // The converted schedule ("31.7 Gy/5 fx") is optional: a source that
        // prints only the EQD2 still gives a drawable row.
        const conv = ro ? str(ro.conv, 30) ?? '' : '';
        if (!ro || !arm || value === null || !display) return bad('dose row needs arm, value and display');
        rows.push({ arm, value, display, conv, outside: ro.outside === true, ...quotesOf(ro) });
      }
      groups.push({ label, rows, stat: go.stat ? parseG(go.stat, 60) : null });
    }
    return {
      kind: 'dose_rows',
      title,
      caption,
      unit: str(o.unit, 12) ?? 'Gy',
      domain: [domain[0], domain[1]],
      ticks,
      zone: zo && num(zo.edge) !== null ? { edge: zo.edge as number, ...quotesOf(zo) } : null,
      groups,
      axis_label: o.axis_label ? parseG(o.axis_label, 160) : null,
    };
  }
  if (o.kind === 'icon_array') {
    if (!Array.isArray(o.groups)) return bad('groups');
    const groups: IconGroup[] = [];
    for (const g of o.groups.slice(0, 3)) {
      const go = obj(g);
      const label = go ? labelText(go.label, 80) : null;
      const right = go ? parseG(go.right, 40) : null;
      if (!go || !label || !right || !Array.isArray(go.items)) return bad('icon group label, right or items');
      const items: IconItem[] = [];
      for (const it of go.items.slice(0, 4)) {
        const io = obj(it);
        const count = io ? num(io.count) : null;
        if (!io || (io.kind !== 'ok' && io.kind !== 'fail') || count === null) return bad('icon item needs kind ok|fail and a count');
        items.push({ kind: io.kind, count, ...quotesOf(io) });
      }
      groups.push({ label, right, items });
    }
    return { kind: 'icon_array', title, caption, groups };
  }
  return abstain('No chart.');
}

/** Shape guard for the Phase 2 field and for an artifact read back from disk. */
export function parseCardBrief(raw: unknown): CardBrief | null {
  const o = obj(raw);
  if (!o) return null;
  const kind = typeof o.card_kind === 'string' ? (o.card_kind.trim() as CardKind) : null;
  if (!kind || !CARD_KINDS.includes(kind)) return null;
  const foldsRaw = obj(o.folds) ?? {};
  const labelReason = o.label_reason ? parseG(o.label_reason, 60) : null;
  const question = str(o.question, 120);
  const topic = str(o.topic_subject, 70);
  const keyPoint = str(o.key_point, 200);
  const notYetLabel =
    typeof o.not_yet_label === 'string' && NOT_YET_LABELS.includes(o.not_yet_label as NotYetLabel)
      ? (o.not_yet_label as NotYetLabel)
      : null;
  const brief: CardBrief = {
    card_kind: kind,
    label_reason: labelReason && words(labelReason.text) <= 6 ? labelReason : null,
    topic_subject: topic && words(topic) <= 8 ? topic : null,
    question: question && words(question) <= 16 && question.endsWith('?') ? question : null,
    key_point: keyPoint && words(keyPoint) <= 26 ? keyPoint : null,
    who: o.who ? parseG(o.who, 200) : null,
    primary: o.primary ? parseG(o.primary, 240) : null,
    follow_up: o.follow_up ? parseG(o.follow_up, 120) : null,
    safety: o.safety ? parseG(o.safety, 240) : null,
    who_withheld: o.who_withheld === true,
    // Set by the build (groundCardBrief), read back from a stored artifact.
    result_from_tldr: o.result_from_tldr === true,
    fits: parseItems(o.fits, 2),
    not_for: parseItems(o.not_for, 3),
    // Items the model listed but parsing refused (too long, malformed) are
    // not "no exclusions": the card says "Not available" (Codex r5).
    ...(Array.isArray(o.not_for) && o.not_for.length > 0 && parseItems(o.not_for, 3).length === 0 ? { not_for_status: 'unavailable' as const } : {}),
    not_yet: parseItems(o.not_yet, 3),
    not_yet_label: notYetLabel,
    chart: parseChart(o.chart),
    share_line: o.share_line ? parseG(o.share_line, 320) : null,
    folds: {
      more: parseGList(foldsRaw.more, 6),
      sure: parseGList(foldsRaw.sure, 6),
      compare: parseGList(foldsRaw.compare, 6),
      methods: parseGList(foldsRaw.methods, 6),
    },
  };
  if (brief.not_for_status !== 'unavailable' && (o.not_for_status === 'none' || o.not_for_status === 'unavailable' || o.not_for_status === 'listed')) {
    brief.not_for_status = o.not_for_status;
  }
  // A Result line over 45 words keeps its leading sentences that fit, unless
  // the first sentence it would drop opens with a contrast; the gate checks
  // what is left (2026-12-11 checkpoint: Wait or Treat's 50-word line was
  // dropped with no note).
  if (brief.share_line && words(brief.share_line.text) > 45) {
    const sents = splitShareSentences(brief.share_line.text);
    let k = sents.length - 1;
    while (k >= 1 && words(sents.slice(0, k).join(' ')) > 45) k--;
    const fits = k >= 1 && words(sents.slice(0, k).join(' ')) <= 45 && !trimBlocked(sents, k);
    brief.share_line = fits ? { ...brief.share_line, text: sents.slice(0, k).join(' ') } : null;
  }
  return brief;
}

// ── the gate ─────────────────────────────────────────────────────────────────

export type RegistryRecord = { nct: string; brief_title?: string | null };

export type CardGroundOptions = {
  ctx: GroundCtx;
  /** The token-level source number check (llm-pipeline sourceNumberCheck). */
  numberCheck: (text: string) => string | null;
  /** The sources as one raw string (for the design-word licence check). */
  sourceText: string;
  /** The grounded design brief: its arm names bind the chart and share line. */
  designBrief?: DesignBrief | null;
  /** Build-stamped registry records + discussed trials (ROADS exception). */
  registry?: { related: RegistryRecord[]; discussed: string[] };
  /** v0.66: what the study rests on; an "absent" anchor needs full text. */
  sourceBasis?: SourceBasis | null;
  /** The study TL;DR: shown as the Result when the share line is withheld,
   *  only if it passes the checks below (result_from_tldr). */
  tldr?: string | null;
  /** v0.66 (Fable r2 C2.7): the model's arm names when the design gate
   *  withheld the Arms row, so the arm check still runs on the card. */
  checkArms?: Array<{ name: string; aliases?: string[] }>;
};

const ACRO = /\b[A-Z][A-Za-z0-9]*(?:[-/][A-Za-z0-9]+)*\b/g;
const upperCount = (t: string) => (t.match(/[A-Z]/g) ?? []).length;

/**
 * Comparator rule: in a text with a number, every acronym-like token (two or
 * more capitals, three or more characters) is printed in the sources. A
 * "(ClinicalTrials.gov)" sentence is checked against the registry record
 * instead, and only for a registered trial whose title names a trial that the
 * sources print and the card lists as discussed (ROADS passes; a shared word
 * such as "PSMA" does not).
 */
// Standard abbreviations a source often prints only in full. A term the
// model abbreviates is not a trial name when its full form is in the sources
// (SENOMAC: "recurrence-free survival" printed 13 times, "RFS" never).
const ABBREVIATIONS: Record<string, string> = {
  OS: 'overall survival', PFS: 'progression free survival', DFS: 'disease free survival', RFS: 'recurrence free survival',
  EFS: 'event free survival', MFS: 'metastasis free survival', DMFS: 'distant metastasis free survival',
  BCSS: 'breast cancer specific survival', CSS: 'cancer specific survival', IDFS: 'invasive disease free survival',
  LRR: 'loco-?regional recurrence', LC: 'local control', IBTR: 'ipsilateral breast tumou?r recurrence', BCR: 'biochemical recurrence',
  DSMB: 'data (?:and )?safety monitoring (?:board|committee)', IDMC: 'independent data monitoring committee', ITT: 'intention to treat',
  QOL: 'quality of life', AE: 'adverse event', ORR: 'objective response rate', PCR: 'pathologic(?:al)? complete response',
  SLNB: 'sentinel (?:lymph )?node biopsy', ALND: 'axillary (?:lymph )?node dissection', ICR: 'intracranial response',
};
function expandedInSource(tok: string, src: string): boolean {
  const full = ABBREVIATIONS[tok.toUpperCase()];
  // The full form must stand alone: "disease-free survival" inside "invasive
  // disease-free survival" is IDFS, not DFS; "locoregional recurrence" before
  // "-free survival" is the reverse quantity (adversarial review 2.5).
  const qualifier = '(?<!(?:invasive|distant|breast|local|loco-?regional|biochemical|intracranial|cancer|disease)[\\s\\u2010-\\u2015-]+)';
  const tail = /free survival$/.test(full) ? '' : '(?![\\s\\u2010-\\u2015-]*free)';
  return !!full && new RegExp(`${qualifier}\\b${full.replace(/ /g, '[\\s\\u2010-\\u2015-]+')}${tail}`, 'i').test(src);
}

export function comparatorFailure(text: string, opts: CardGroundOptions): string | null {
  if (!hasDigit(dataText(text))) return null;
  const src = opts.ctx.source;
  const ncts = text.match(/NCT\d{8}/g) ?? [];
  const registryOk = (nct: string): RegistryRecord | null => {
    if (!/ClinicalTrials\.gov/.test(text)) return null;
    const rec = (opts.registry?.related ?? []).find((r) => r.nct === nct);
    if (!rec) return null;
    const names = opts.registry?.discussed ?? [];
    const title = rec.brief_title ?? '';
    const ok = names.some(
      (n) => n && title.includes(n) && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(normText(opts.sourceText)),
    );
    return ok ? rec : null;
  };
  if (ncts.length > 0 && ncts.every((n) => registryOk(n))) {
    const rec = `${opts.ctx.card} clinicaltrials.gov`;
    for (const tok of text.match(ACRO) ?? []) {
      if (upperCount(tok) >= 2 && tok.length >= 3 && !rec.includes(tok.toLowerCase()) && !src.includes(tok.toLowerCase())) {
        return `${tok} is in neither the sources nor the registry record`;
      }
    }
    return null;
  }
  for (const tok of text.match(ACRO) ?? []) {
    if (upperCount(tok) < 2 || tok.length < 3) continue;
    for (const part of tok.split('/')) {
      if (upperCount(part) < 2 || part.length < 3) continue;
      // A plain-English suffix on a sourced term ("SRS-only", "PTV-edge") is
      // a description, not a trial name: check the term itself. A suffix
      // with a capital ("ORIOLE-II") is still part of the name.
      const base = part.replace(/(?:-[a-z]+)+$/, '');
      if (expandedInSource(part, src)) continue;
      if (!src.includes(part.toLowerCase()) && !(base !== part && upperCount(base) >= 2 && base.length >= 3 && src.includes(base.toLowerCase()))) {
        return `${part} is named beside a number but never appears in the sources`;
      }
    }
  }
  return null;
}

/** The arms a value may be bound to: the grounded arms, else the model's. */
export function armsForCheck(opts: CardGroundOptions): Array<{ name: string; aliases?: string[] }> {
  const a = opts.designBrief?.arms ?? [];
  return a.length >= 2 ? a : (opts.checkArms ?? a);
}

/** Full check of a G: quote + number + hedge rules, then the comparator rule. */
export function groundedFailure(g: G | string | null | undefined, opts: CardGroundOptions): string | null {
  if (g === null || g === undefined) return null;
  const base = gFailure(g, opts.ctx) ?? comparatorFailure(gText(g), opts);
  if (base || typeof g === 'string' || !g.quotes || g.quotes.length === 0 || g.field === 'card') return base;
  // v0.66: the number keeps its meaning (meaning-gate.ts).
  return (
    unitFailure(g.text, g.quotes) ??
    armFailure(g.text, g.quotes, armsForCheck(opts), true, opts.ctx, true) ??
    boundFailure(g.text, g.quotes) ??
    nonSigFailure(g.text, g.quotes) ??
    // An item that names an endpoint or a timepoint must find it in its own
    // quotes' sentences (Codex method review 2: a PFS quote vouched for OS).
    chartLabelFailure(g.text, g.quotes, opts.ctx)
  );
}

// Endpoint words. Wider after Codex showed "Biochemical failure" passing as a
// patient exclusion.
const ENDPOINT =
  /\b(control|survival|OS|PFS|DFS|MFS|bPFS|bFFS|FFBR|BCR|side effects?|toxicit\w*|response|outcomes?|recurrence|failure|relapse|progression|mortality|death|quality of life|QoL|function|incontinence|myelopathy|necrosis|pneumonitis)\b/i;
// Words that STATE an exclusion. Round 4 removed the broad ones added in the
// holdout rounds ('only', 'required', 'must be', 'without', 'no prior',
// 'limited to', 'outside / beyond the'): with a 200-character look-back they let
// an unrelated nearby sentence vouch for an exclusion the paper never made.
const EXCLUSION_WORDS = new RegExp(
  [
    'exclu\\w*', 'ineligib\\w*', 'left out', 'omitted', '(?:was|were) removed', '(?:was|were) dropped', 'discarded', 'barred',
    '(?:was|were) not used', 'only (?:[\\w-]+ ){0,16}?(?:are |were |is |was )?(?:covered|included|considered|used|studied|eligible|enrolled)',
    'not (?:eligible|included|considered|enrolled|enroll?ed|recruited|allowed|permitted|studied|covered|addressed|applicable|valid)',
    'did not (?:include|consider|enrol|enroll|address|cover)', 'may (?:or may )?not (?:hold|apply|be applicable|generali[sz]e|be valid)',
    'does not apply', 'do not apply', 'not apply', '(?:do|does|did) not address', 'precluded',
    // A model's own conditions: narrow phrasings only ("holds only when",
    // "the model also needs"), never a bare "only" or "needs".
    '(?:holds?|valid|applies|apply) only (?:when|if|to|for)', '(?:only|solely) (?:apply|applies|hold|holds) (?:to|for|when|if)', '(?:the model|it) (?:also )?(?:needs|requires)',
    // Guideline scope and contraindication sentences (Fable r2 C1.6).
    'not intended (?:to (?:address|cover|apply|be used|guide)|for)', '(?:is|are) not (?:routinely )?recommended', 'not routinely recommended',
    '(?:relative|absolute) contraindications?', 'contraindicat\\w*', 'should not be (?:used|offered|considered|treated)',
    '(?:beyond|outside) (?:the|this) scope', 'not within (?:the|this) scope',
  ].map((w) => `\\b${w.replace(/ /g, '\\s+')}\\b`).join('|'),
  'i',
);
// A patient's history or state, not an endpoint: "Prior pneumonitis",
// "Inadequate organ function", "Local recurrence after prior RT" (Codex 17,
// Fable r2 B17).
const PATIENT_HISTORY = /^\s*(?:prior|previous|history\s+of|pre-?existing|active|inadequate|poor|impaired|insufficient|abnormal|reduced|uncontrolled|severe)\b|\b(?:after|on|following|despite)\s+(?:prior|previous)\b|\bprior\s+(?:rt|radiotherapy|radiation|therapy|treatment|surgery|irradiation)\b/i;
// A guideline's scope sentence governs the list after it: "This guideline is
// not intended to address surgical management, ..., or bladder preservation
// techniques that do not include RT" (Fable r2 C1.6).
const SCOPE_HEAD = /\bnot\s+intended\s+to\s+(?:address|cover)\b|\b(?:beyond|outside)\s+(?:the|this)\s+scope\b|\b(?:does|do)\s+not\s+(?:address|cover)\b/i;
// A core exclusion: an "Applies to" line may not cite one.
const CORE_EXCLUSION = /\bexclu\w*|\bineligib\w*|\bnot\s+(?:eligible|included|enrolled)\b|\bleft\s+out\b|\bomitted\b/i;
// A "Not yet" quote anchor must say the thing is missing or immature.
const NOT_YET_WORDS = new RegExp(
  [
    // Fable r2 C1.6: guideline and modelling wording for what is not known.
    '(?:has|have)\\s+yet\\s+to\\s+be', 'yet\\s+to\\s+be', 'remains?\\s+to\\s+be', 'remains?\\s+(?:unclear|unknown|uncertain|unproven|undefined|to)',
    'there\\s+(?:are|is|were|was)\\s+no\\s+(?:\\w+\\s+){0,3}(?:data|evidence|trials?|studies)', 'no\\s+(?:\\w+\\s+){0,2}(?:data|evidence)\\s+(?:on|for|exist|are|is)',
    'will\\s+not\\s+(?:separate|address|assess|evaluate|include|distinguish)', 'not\\s+separate', 'awaited', 'await(?:s|ing)?',
    'not\\s+(?:\\w+\\s+){0,2}(?:yet|reported|mature|available|assessed|evaluated|analy[sz]ed|modell?ed|recorded|collected|examined|studied|included|used|defined|known|established|incorporated|considered|sufficient|adequate|captured|quantified|explored|investigated|tested|specified|address|addressed)',
    'precluded',
    'immature', 'pending', 'ongoing', 'unavailable', 'insufficient', 'unclear', 'incomplete', 'unknown', 'uncertain',
    // "Lack of OS benefit" is a reported result, not a missing one.
    'lack(?:ed|ing|s)?\\s+(?:of\\s+)?(?:data|information|reporting|follow-up|maturity|mature)',
    'did\\s+not\\s+(?:\\w+\\s+)?(?:report|assess|evaluate|analy[sz]e|model|record|collect|provide|include|examine)',
    'not\\s+enough', 'may\\s+not\\s+reflect', 'will\\s+be\\s+reported', 'keeps?\\s+following', 'continu\\w+\\s+to\\s+follow',
    'outside\\s+(?:the|this)\\s+(?:work|study|scope|analysis|paper)', 'cannot\\s+be\\s+(?:set|made|determined|established|derived|estimated)',
    'only\\s+reported\\s+in\\s+(?:some|a\\s+few|few)', 'exclude[sd]?\\s+(?:such\\s+)?(?:variables|factors|parameters)',
  ].map((w) => `\\b${w}\\b`).join('|'),
  'i',
);
const UP_WORDS = /\b(?:above|over|greater|more\s+than|higher|older|at\s+least)\b|[>≥]/i;
const DOWN_WORDS = /\b(?:below|under|less\s+than|lower|younger|at\s+most|fewer)\b|[<≤]/i;
// Words that do not identify what an item is about.
const STOP_WORDS = new Set([
  'with', 'from', 'that', 'this', 'were', 'than', 'more', 'less', 'only', 'after', 'before', 'into', 'have', 'been', 'their', 'such', 'other',
  'disease', 'patients', 'patient', 'treated', 'treatment', 'cancer', 'prior', 'previous', 'history', 'known', 'active', 'recent', 'those',
  'without', 'people', 'men', 'women', 'receiving', 'received', 'having', 'cases', 'any', 'all', 'who', 'had', 'studies', 'study', 'the', 'and',
  'not', 'non', 'for', 'are', 'was', 'any', 'within', 'between', 'under', 'over', 'above', 'below', 'least', 'most',
]);
const NEGATED_BEFORE = /\b(?:not|no|never|nor|neither)\s+(?:\w+\s+){0,2}$/i;
const EXCLUSION_G = new RegExp(EXCLUSION_WORDS.source, 'gi');
const CORE_G = new RegExp(CORE_EXCLUSION.source, 'gi');

/** Does the text state an exclusion that is not negated ("were not excluded")? */
function statesExclusion(x: string, re: RegExp = EXCLUSION_G): RegExpExecArray | null {
  re.lastIndex = 0;
  for (let m = re.exec(x); m; m = re.exec(x)) {
    if (/^not\b/i.test(m[0]) || !NEGATED_BEFORE.test(x.slice(Math.max(0, m.index - 30), m.index))) return m;
  }
  return null;
}

const CLAUSE_VERB = /\b(?:were|was|are|is|had|have|has|did|received|underwent|included|excluded|enrolled)\b/i;
/** Split a sentence into clauses at ";", ", and", ", but", "while", "whereas",
 *  only where both sides carry a verb (a criteria list is one clause). */
function clausesOf(x: string): Array<{ s: number; e: number }> {
  const cuts = [...x.matchAll(/;|,\s*(?:and|but)\b|\b(?:while|whereas)\b/gi)].map((m) => m.index!);
  const out: Array<{ s: number; e: number }> = [];
  let start = 0;
  for (const c of cuts) {
    if (CLAUSE_VERB.test(x.slice(start, c)) && CLAUSE_VERB.test(x.slice(c))) {
      out.push({ s: start, e: c });
      start = c;
    }
  }
  out.push({ s: start, e: x.length });
  return out;
}

/**
 * For each occurrence of `span` in the source: its whole sentence, and the
 * clauses of that sentence the span overlaps. Line breaks read as spaces; a
 * criteria heading ("Exclusion criteria") starts a new sentence, so an
 * inclusion list cannot borrow the exclusion heading after it.
 */
function anchorContexts(span: string, ctx: GroundCtx): Array<{ sentence: string; unit: string }> {
  // A line with no end punctuation followed by a line that starts a
  // capitalised word is a new sentence (a criteria list item, a heading), unless
  // the line ends on a comma or a joining word, as a wrapped sentence does.
  const JOIN = /\b(?:and|or|of|the|with|in|to|for|a|an|by|at|from|than|were|was|is|are|that|who|which|as|on|vs)$/i;
  const lined = ctx.sourceLines.replace(/([^\n]*?)([^\s.?!,;:(\-–])[ \t]*\n\s*(?=[A-Z][a-z]+\b)/g, (m, pre: string, last: string) =>
    JOIN.test(`${pre}${last}`) ? m : `${pre}${last}. `,
  );
  const flat = lined.replace(/\s+/g, ' ').replace(/\b((?:inclusion|exclusion|eligibility)\s+criteria)\b/gi, '. $1');
  const lower = flat.toLowerCase();
  // A quote's own closing stop is the sentence end, not part of the needle.
  const needle = normText(span).toLowerCase().replace(/\s+/g, ' ').replace(/[.?!;,:\s]+$/, '');
  const out: Array<{ sentence: string; unit: string }> = [];
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + 1)) {
    if (!spanIn(needle, lower.slice(Math.max(0, at - 1), at + needle.length + 2))) continue;
    const ends = sentenceEnds(lower);
    const a = Math.max(0, ...ends.filter((e) => e < at)) ;
    const b = Math.min(lower.length, ...ends.filter((e) => e >= at + needle.length));
    const sentence = flat.slice(a === 0 ? 0 : a + 1, b === lower.length ? b : b + 1);
    // Each clause the span overlaps is its own unit: a span that runs across
    // "were included, and ... were excluded" does not lend the second clause's
    // verb to the first clause's group.
    const off = a === 0 ? at : at - a - 1;
    const cl = clausesOf(sentence).filter((c) => c.s < off + needle.length && c.e > off);
    for (const c of cl.length > 0 ? cl : [{ s: 0, e: sentence.length }]) out.push({ sentence: sentence.trim(), unit: sentence.slice(c.s, c.e).trim() });
  }
  return out;
}

// Sentence ends: "." or "?" before a space or the end, never after an
// abbreviation ("vs.", "e.g.", "et al.", "Fig.") or between digits.
const ABBREV = /(?:\bvs|\be\.g|\bi\.e|\bet\s+al|\bfig|\bno|\bapprox|\bca|\bcf|\bdr|\bref)$/i;
function sentenceEnds(x: string): number[] {
  const out: number[] = [];
  for (const m of x.matchAll(/[.?](?=\s|$)/g)) {
    if (m[0] === '.' && ABBREV.test(x.slice(Math.max(0, m.index! - 8), m.index!))) continue;
    out.push(m.index!);
  }
  return out;
}

// Head nouns that name the setting, not the subgroup: "Benign tumours" is
// about "benign", "Central tumours" about "central" (gate review round 5).
const GENERIC = new Set(['tumor', 'tumors', 'tumour', 'tumours', 'lesion', 'lesions', 'cancer', 'cancers', 'disease', 'therapy', 'treatment',
  'radiotherapy', 'radiation', 'series', 'studies', 'study', 'cases', 'case', 'patients', 'dose', 'doses', 'sbrt', 'srs', 'fsrs', 'sabr', 'rt',
  'ebrt', 'imrt', 'regimen', 'regimens', 'course', 'courses', 'model', 'models', 'data', 'region', 'target', 'targets', 'group', 'groups', 'risk']);
const SPELLED: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12' };

const spell = (w: string) => w.toLowerCase().replace(/our/g, 'or').replace(/ae/g, 'e').replace(/oe/g, 'e').replace(/is(e|ed|es|ing)$/, 'iz$1');

/**
 * Is the item about this text? Most of its content tokens (words by
 * word-start stem, short capital terms as whole words, numbers, stage
 * shorthand) must appear. A 4-letter substring anywhere was enough before:
 * "Central tumours" matched "tumors larger than 5 cm" (gate review round 5).
 */
function itemRelatesTo(item: string, text: string, loose = false): boolean {
  const { hit, total } = itemRelateScore(item, text, loose);
  // A Not-yet item names a missing outcome; one shared word is enough there.
  return hit >= 1 && (loose || hit * 2 > total);
}

function itemRelateScore(item: string, text: string, loose = false): { hit: number; total: number } {
  const t = normText(text);
  const tl = t.toLowerCase();
  const tWords = (t.match(/[A-Za-z][A-Za-z]*/g) ?? []).map(spell);
  const tNums = numbersIn(dataText(t));
  const checks: boolean[] = [];
  const it = normText(item);
  for (const m of it.matchAll(/\b([NMT])\+/g)) checks.push(new RegExp(`\\b${m[1]!.toLowerCase()}[1-4]`).test(tl));
  for (const w of it.replace(/\b[NMT]\+/g, ' ').match(/[A-Za-z][A-Za-z]*/g) ?? []) {
    if (GENERIC.has(w.toLowerCase()) || GENERIC.has(spell(w))) continue;
    const digit = SPELLED[w.toLowerCase()];
    if (digit) {
      checks.push(tNums.includes(Number(digit)) || new RegExp(`\\b${w.toLowerCase()}\\b`).test(tl));
      continue;
    }
    if (/^[A-Z]{2,5}s?$/.test(w)) {
      checks.push(new RegExp(`\\b${w.replace(/s$/, '').toLowerCase()}s?\\b`).test(tl));
      continue;
    }
    const lw = spell(w);
    if (lw.length < 3 || STOP_WORDS.has(lw)) continue;
    const stem = lw.slice(0, Math.max(4, lw.length - 3));
    checks.push(tWords.some((x) => x.startsWith(stem)));
  }
  for (const n of numbersIn(dataText(it))) checks.push(tNums.includes(n));
  // Stage and dose labels ("T2", "V12") as whole labels.
  for (const lab of labelTokens(it)) checks.push(new RegExp(`(?<![\\w.])${escapeRe(lab.toLowerCase())}`).test(tl));
  // An item made only of setting words ("RION risk after prior RT" has RION;
  // "Prior RT to the region" has nothing) is checked on those words in loose mode.
  // An item made only of history and setting words ("Prior radiotherapy") is
  // checked on those words, for Not for too (Codex method review 17).
  if ((loose || checks.length === 0) && checks.filter(Boolean).length === 0) {
    for (const w of it.match(/[A-Za-z][A-Za-z]*/g) ?? []) {
      const lw = spell(w);
      if (!GENERIC.has(lw) && !GENERIC.has(w.toLowerCase())) continue;
      const alt = lw === 'rt' ? '(?:rt|radiotherapy|radiation)' : escapeRe(lw.slice(0, Math.max(4, lw.length - 3)));
      checks.push(new RegExp(`\\b${alt}`).test(tl.replace(/our/g, 'or')));
    }
  }
  return { hit: checks.filter(Boolean).length, total: checks.length };
}

const PATIENTS = /\b(?:[Pp]atients?|[Mm]en|[Ww]omen|[Pp]ts|N1|M1|[Ss]tage)\b/;
// "OR" and "HR" are case-sensitive: with /i the word "or" made every
// eligibility sentence ("Gleason 8-10 or PSA above 20") look like a result.
const MAX_CHART_ROWS = 8;
/** The direction a quote prints a bound in, read just before the value. */
function quoteBoundDir(v: number, quotes: string[]): 'gt' | 'lt' | null {
  for (const q of quotes) {
    const t = normText(q).toLowerCase();
    for (const m of t.matchAll(/(?<![\d.])\d*\.?\d+(?![\d.])/g)) {
      if (Number(m[0]) !== v) continue;
      const before = t.slice(Math.max(0, m.index! - 18), m.index!);
      if (/(?:>=?|=>|≥|\bmore\s+than|\bgreater\s+than|\bat\s+least|\bover|\babove|\bexceed\w*)\s*$/.test(before)) return 'gt';
      if (/(?:<=?|=<|≤|\bless\s+than|\bfewer\s+than|\bat\s+most|\bunder|\bbelow|\bup\s+to)\s*$/.test(before)) return 'lt';
    }
  }
  return null;
}

const QUOTE_BOUND_BEFORE = /(?:[<>≤≥]|\b(?:less|more|fewer|greater)\s+than|\bunder|\bover|\bat\s+(?:least|most)|\bup\s+to|\bbelow|\babove)\s*$/i;
const BOUND_WORDS = /[<>≤≥]|\b(?:less|more|fewer|greater)\s+than\b|\bunder\b|\bover\b|\bat\s+(?:least|most)\b|\bup\s+to\b|\bbelow\b|\babove\b/i;

/**
 * Does the row's quote give its value to a different arm? Contradiction only:
 * a quote that names no arm is accepted (a table cell often does not). The
 * value's nearest arm name within the quote, on either side, must not be
 * another arm of the chart.
 */
function rowArmContradiction(r: { arm: string; display: string; quotes?: string[] }, arms: string[], ctx?: GroundCtx): string | null {
  const v = numbersIn(dataText(r.display))[0];
  if (v === undefined) return null;
  // "D10 and D20 were 50.6 Gy and 63.1 Gy, respectively" binds by ORDER.
  // Read it that way: the n-th arm named takes the n-th value with the row's
  // unit. If arm and value counts differ, the order cannot be read and the
  // row is refused (holdout round 5: nearest-arm read it as a swap).
  // Whole sentences across PDF line breaks ("50.6 Gy\nand 63.1 Gy, respectively").
  const sents = [...new Set((r.quotes ?? []).map((q) => (ctx ? anchorContexts(q, ctx)[0]?.sentence : null) ?? q))];
  const resp = sents.find((x) => /\brespectively\b/i.test(x));
  if (resp) {
    const t = normText(resp).toLowerCase();
    const names = [...new Set(arms.map((x) => normText(x).toLowerCase()))];
    const hits: Array<{ at: number; name: string }> = [];
    for (const nm of names) for (const h of t.matchAll(new RegExp(`(?<![\\w-])${escapeRe(nm)}(?![\\w-])`, 'g'))) hits.push({ at: h.index!, name: nm });
    hits.sort((x, y) => x.at - y.at);
    const unit = (/%|gy|cc|months?|years?/i.exec(r.display)?.[0] ?? '').toLowerCase();
    const vals = [...t.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(%|gy|cc|months?|years?)?/g)]
      .filter((m) => (unit ? (m[2] ?? '').toLowerCase().replace(/s$/, '') === unit.replace(/s$/, '') : true))
      .map((m) => Number(m[1]));
    const idx = hits.findIndex((h) => h.name === normText(r.arm).toLowerCase());
    if (hits.length >= 2 && hits.length === vals.length && idx >= 0) {
      return vals[idx] === v ? null : `its "respectively" sentence gives ${v} to ${hits[vals.indexOf(v)]?.name ?? 'another value'}`;
    }
    // Fewer than two arms named: nothing to read by order, and the nearest-arm
    // read below would misbind a "respectively" list. No contradiction shown.
    if (hits.length < 2) return null;
    return 'its "respectively" sentence cannot be read by order';
  }
  const others = arms.filter((x) => normText(x).toLowerCase() !== normText(r.arm).toLowerCase());
  const own = normText(r.arm).toLowerCase();
  for (const q of r.quotes ?? []) {
    const t = normText(q).toLowerCase();
    // Clause boundaries, as in the share-line binding: "93% with A and 65%
    // with B" gives 65 to B's clause, never to A before it.
    const bounds = [...t.matchAll(/;|,(?!\d)|\.(?!\d)|\bvs\.?(?=\s)|\bversus\b|\band\b|\bor\b|\bwhile\b/g)].map((b) => b.index!);
    const pct = /%/.test(r.display);
    for (const m of t.matchAll(/(?<![\d.])\d*\.?\d+(?![\d.])/g)) {
      if (Math.abs(Number(m[0])) !== Math.abs(v)) continue;
      // A percentage row reads only the percentages: "15%" is not ">15 cc".
      if (pct && !/^\s*%/.test(t.slice(m.index! + m[0].length))) continue;
      const at = m.index!;
      const end = at + m[0].length;
      const cs = Math.max(0, ...bounds.filter((b) => b < at));
      const ce = Math.min(t.length, ...bounds.filter((b) => b > at));
      let after: { d: number; name: string } | null = null;
      let before: { d: number; name: string } | null = null;
      for (const name of [own, ...others.map((x) => normText(x).toLowerCase())]) {
        for (const h of t.matchAll(new RegExp(`(?<![\\w-])${escapeRe(name)}(?![\\w-])`, 'g'))) {
          if (h.index! < cs || h.index! >= ce) continue;
          if (h.index! >= end) {
            const d = h.index! - end;
            if (!after || d < after.d) after = { d, name };
          } else if (h.index! + h[0].length <= at) {
            const d = at - (h.index! + h[0].length);
            if (!before || d < before.d) before = { d, name };
          }
        }
      }
      // Orientation: in "SBRT 85 Conventional 70" a label precedes its value;
      // in "85% with SBRT" it follows. Read it from the clause: an arm name
      // before the clause's first number means label-first.
      const clause = t.slice(cs, ce);
      const firstNum = clause.search(/\d/);
      const labelFirst = [own, ...others.map((x) => normText(x).toLowerCase())].some((nm) => {
        const i = clause.search(new RegExp(`(?<![\\w-])${escapeRe(nm)}(?![\\w-])`));
        return i >= 0 && (firstNum < 0 || i < firstNum);
      });
      const best = labelFirst ? before ?? after : after ?? before;
      if (best && best.name !== own) return `its quote gives ${m[0]} to ${best.name}`;
      // A bound in the quote ("less than 5%") is not a point either, even when
      // the display drops the words (gate review round 5).
      if (QUOTE_BOUND_BEFORE.test(t.slice(Math.max(0, at - 16), at))) return `its quote prints ${m[0]} as a bound`;
    }
  }
  return null;
}
const RESULT_WORDS = /\d+(\.\d+)?\s*%|\bp\s*[=<]|\bshould\b|\bagree/i;
const RESULT = { test: (s: string) => RESULT_WORDS.test(s) || /\b(?:OR|HR)\b/.test(s) };

/** The first reason an exclusion item fails, or null. */
export function exclusionFailure(
  line: 'fits' | 'not_for' | 'not_yet',
  item: ExclusionItem,
  opts: CardGroundOptions,
): string | null {
  const { ctx } = opts;
  const a = item.anchor;
  if (!a) return 'no anchor';
  const allowed = line === 'not_yet' ? ['quote', 'absent'] : ['quote', 'scope'];
  if (!allowed.includes(a.kind)) return `a "${a.kind}" anchor is not allowed under ${line}`;
  if (a.kind === 'quote' || a.kind === 'scope') {
    if (!spanIn(a.span, ctx.source)) return `anchor not in sources: "${a.span}"`;
    // adv-b721de3: the gate's own rewrite of an inverted eligibility line
    // (Outside “ECOG 0-1”) passes a second pass. The repair pass puts the
    // first answer's kept items back, and the final gate re-checks them.
    const own = /^Outside “(.+)”$/.exec(item.text)?.[1];
    if (
      line === 'not_for' &&
      own !== undefined &&
      own === normText(a.span).replace(/[.;,:]+$/, '') &&
      !anchorContexts(a.span, ctx).every((c) => statesExclusion(c.unit)) &&
      isEligibilityContext(own, a.span, ctx)
    ) {
      (item as ExclusionItem & { complement_of?: string }).complement_of = own;
      return null;
    }
    // The exact inverse of an eligibility line is a stated exclusion. It is
    // checked first: its numbers and labels are derived by rule ("ECOG 0-1" ->
    // "ECOG 2 or higher", "M0" -> "M1"), so the generic number and label checks
    // below would refuse every true inversion (Fable probe2: 8 of 9 refused).
    if (
      line === 'not_for' &&
      !anchorContexts(a.span, ctx).every((c) => statesExclusion(c.unit)) &&
      isEligibilityContext(item.text, a.span, ctx) &&
      anchorLineTails(a.span, ctx).some((t) => isComplementOf(item.text, t))
    ) {
      // Shown as the source's own criterion, never a derived value ("ECOG 2
      // or higher" from "ECOG 0-1" prints a number the source does not;
      // Codex method review 9). groundCardBrief rewrites the text.
      (item as ExclusionItem & { complement_of?: string }).complement_of = normText(a.span).replace(/[.;,:]+$/, '');
      return null;
    }
    // A patient line (fits / not_for) is about who was studied. Its anchor,
    // quote or scope, may not come from a result sentence: Codex passed
    // "Before prostatectomy" as Not covered by re-labelling the Delphi result
    // sentence as a "quote" anchor.
    if (a.kind === 'scope' || line !== 'not_yet') {
      const sent = sentenceOf(a.span, ctx);
      // An exclusion sentence may print its own counts ("were excluded (n=14,
      // 3%)"): that is the clearest exclusion a paper writes (Fable probe4).
      if (sent && RESULT.test(sent) && !(line === 'not_for' && statesExclusion(sent, CORE_G))) {
        return `"${a.kind}" anchor comes from a result sentence, not the cohort: "${sent.trim().slice(0, 90)}"`;
      }
    }
    const anchorNums = numbersIn(a.span, true);
    for (const n of numbersIn(dataText(item.text))) if (!anchorNums.includes(n)) return `${n} not in its anchor`;
  } else {
    // v0.66: "the source never mentions X" is only a claim about the trial when
    // the card holds the full text; on an abstract, article or post it is a
    // claim about an excerpt (Fable method review, probe A9).
    if (opts.sourceBasis && opts.sourceBasis !== 'full_text') return `an "absent" anchor needs the full text; this card rests on ${opts.sourceBasis.replace('_', ' ')}`;
    // The absent terms must be about the item: "HR" cannot vouch that
    // "Node-positive disease" is not reported. At least one term shares a
    // word stem (first 4 letters) with the item text.
    const stems = new Set((normText(item.text).toLowerCase().match(/[a-z]{3,}/g) ?? []).map((w) => w.slice(0, 4)));
    const related = a.terms.some((t) =>
      (normText(t).toLowerCase().match(/[a-z]{2,}/g) ?? []).some((w) => stems.has(w.slice(0, 4)) || (w.length <= 3 && normText(item.text).toLowerCase().includes(w))),
    );
    // An endpoint item ("Cancer control outcomes") is vouched for by endpoint
    // terms ("biochemical failure", "bDFS") that share no word with it.
    const endpointPair = ENDPOINT.test(item.text) && a.terms.some((t) => ENDPOINT.test(t));
    if (!related && !endpointPair) return `"absent" terms (${a.terms.join(', ')}) are not about "${item.text}"`;
    for (const t of a.terms) {
      const nt = normText(t).toLowerCase();
      const re = /^[a-z]/i.test(nt) ? new RegExp(`\\b${nt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) : null;
      if (re ? re.test(ctx.source) : ctx.source.includes(nt)) return `"absent" term "${t}" IS in the sources`;
    }
    const srcNums = numbersIn(ctx.source);
    for (const n of numbersIn(dataText(item.text))) if (!srcNums.includes(n)) return `${n} not in sources`;
  }
  const flatSrc = ctx.source.replace(/\s*-\s*/g, '-');
  const lbl = labelFailure(item.text, ctx.source);
  if (lbl) return `label ${lbl} is not printed in the sources`;
  for (const m of dataText(item.text).matchAll(/\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?/g)) {
    const r = m[0].replace(/\s*-\s*/g, '-');
    if (!flatSrc.includes(r.toLowerCase())) return `range ${m[0]} is built, not printed`;
  }
  // "Prior pneumonitis" is a patient history, not an endpoint (Codex 17).
  if (line === 'not_for' && ENDPOINT.test(item.text) && !PATIENT_HISTORY.test(item.text)) return 'an endpoint is not a patient exclusion';
  if (a && (a.kind === 'quote' || a.kind === 'scope')) {
    // The anchor's own sentence, and within it the anchor's own clause (gate
    // review rounds 4-5: a look-back crossed sentences, and "aged 18 or older
    // were included, and those with prior RT were excluded" lent the
    // exclusion verb to the included group).
    const ctxs = anchorContexts(a.span, ctx);
    if (ctxs.length === 0) return `anchor not in sources: "${a.span}"`;
    if (line === 'not_yet') {
      if (!ctxs.some((c) => itemRelatesTo(item.text, c.sentence, true))) return `"${item.text}" shares no word with its anchor sentence`;
      // The missing-word and the item share ONE clause: "PFS was not reported;
      // OS was mature" does not make OS missing (Codex method review 8).
      // The clause that best matches the item must be the one saying it is
      // missing: "PFS was not reported; OS was mature" is about OS in clause 2.
      if (a.kind === 'quote' && !ctxs.some((c) => {
        const cls = clausesOf(c.sentence).map((cl) => c.sentence.slice(cl.s, cl.e));
        const scored = cls.map((t) => {
          const r = itemRelateScore(item.text, t, true);
          return { t, score: r.total > 0 ? r.hit / r.total : 0 };
        });
        const best = Math.max(...scored.map((x) => x.score));
        return best > 0 && scored.some((x) => x.score === best && NOT_YET_WORDS.test(x.t));
      })) return 'a "Not yet" quote must say, in the clause about the item, that it is missing or immature';
    } else {
      // The exact inverse of an eligibility line is a stated exclusion:
      // "No positive lateral lymph node" -> "Positive lateral lymph nodes",
      // "Completely asymptomatic BM" -> "Symptomatic BM", "Age 18-75 years" ->
      // "Age over 75" (six-card evaluation: Not for emptied on 4 of 6 cards).
      // Applies to may not contradict a qualifier its anchor states
      // ("Metastatic" vs "localized ... were eligible"; Codex method review 8).
      if (line === 'fits') {
        for (const [x, y] of OPPOSITE_QUALIFIERS) {
          for (const [mine, theirs] of [[x, y], [y, x]] as const) {
            if (mine.test(item.text) && ctxs.every((c) => theirs.test(c.sentence) && !mine.test(c.sentence))) {
              return `"${item.text}" contradicts its anchor ("${c0(ctxs).match(theirs)?.[0]}")`;
            }
          }
        }
      }
      // Not for: most of the item's own words; Applies to: at least one.
      const related = ctxs.filter((c) => itemRelatesTo(item.text, c.unit, line === 'fits'));
      if (related.length === 0) return `"${item.text}" is not what its anchor clause is about`;
      // Direction: an exclusion clause and its item run the same way ("PSA
      // above 50 ... excluded" -> "PSA above 50"); an inclusion clause and its
      // complement run opposite ways ("a gap of at least 5 months" -> "gaps
      // under 5 months"). Checked only where the clause states a direction.
      const up = UP_WORDS.test(item.text);
      const down = DOWN_WORDS.test(item.text);
      const dirOk = (x: string) => {
        if (up === down) return true;
        const xu = UP_WORDS.test(x);
        const xd = DOWN_WORDS.test(x);
        if (!xu && !xd) return true;
        const same = up ? xu : xd;
        const opposite = up ? xd : xu;
        // Applies to runs with its clause: "aged 18 or older were included"
        // never vouches for "younger than 18" (gate review round 5).
        if (line === 'fits') return same;
        // Not for: a restriction ("only ... included", "applies only when")
        // is inverted; a stated exclusion is kept as is.
        const restrictive = /\b(?:only|solely)\b|\b(?:apply|applies|holds?|valid|needs?|requires?|required)\b/i.test(x);
        return restrictive ? opposite : statesExclusion(x) ? same : opposite;
      };
      const directed = related.filter((c) => dirOk(c.unit));
      if (directed.length === 0) return `"${item.text}" runs the other way from its anchor clause`;
      if (line === 'not_for') {
        const ok = directed.some((c) => {
          // A scope head earlier in the same sentence governs this list item,
          // when no inclusion word sits between them.
          const head = SCOPE_HEAD.exec(c.sentence);
          const at = normText(c.sentence).toLowerCase().indexOf(normText(c.unit).toLowerCase().trim().slice(0, 40));
          if (head && at > head.index && !/\b(?:includ\w*|eligible|enroll?ed|recommend\w*)\b/i.test(c.sentence.slice(head.index + head[0].length, Math.max(at, head.index + head[0].length)))) return true;
          const m = statesExclusion(c.unit);
          if (!m) return false;
          // "Studies of patients with ONLY glioma ... were excluded" does not
          // exclude glioma; the item must keep the "only" (gate review round 5).
          const core = statesExclusion(c.unit, CORE_G);
          if (core && /\bonly\b/i.test(c.unit.slice(0, core.index)) && !/\b(?:only|alone|solely|exclusively)\b/i.test(item.text)) return false;
          return true;
        });
        if (!ok) return 'the anchor clause does not state an exclusion of this item';
      }
      if (line === 'fits' && directed.every((c) => statesExclusion(c.unit, CORE_G))) return 'an "Applies to" line cannot cite an exclusion clause';
    }
  }
  if (line === 'not_yet' && PATIENTS.test(item.text)) return 'a patient group is not a missing endpoint';
  return null;
}

/** The (value text, arm) pairs a chart prints, for share-line binding. */
export function chartCells(chart: CardChart): Array<{ value: string; arm: string }> {
  if (chart.kind === 'arm_bars') return chart.groups.flatMap((g) => g.rows.map((r) => ({ value: r.display, arm: r.arm })));
  if (chart.kind === 'dose_rows') {
    // The converted schedule when there is one, else the printed value (conv
    // became optional; an empty value bound nothing and failed every share line).
    return chart.groups.flatMap((g) => g.rows.map((r) => ({ value: r.conv || r.display, arm: r.arm })));
  }
  return [];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Share-line binding. Walking left to right, the first arm named within 40
 * characters after each charted value must be an arm the chart gives that
 * value. Aliases from the design brief bind to their arm.
 */
export function bindingFailure(chart: CardChart, text: string, arms: DesignArm[] = []): string | null {
  const cells = chartCells(chart);
  if (cells.length === 0) return null;
  // "85% and 70% with A and B, respectively" binds by order, which this check
  // cannot read; it bound them in reverse (gate review round 5).
  if (/\brespectively\b/i.test(text) && numbersIn(dataText(text)).some((v) => chartCells(chart).some((c) => numbersIn(dataText(c.value))[0] === v))) {
    return '"respectively" binds values by order; name each arm beside its value';
  }
  const n = (s: string) => normText(s).toLowerCase();
  const t = n(dataText(text));
  // Arm names are normalised like the text (label digits dropped), so
  // "BED >100 Gy10" in the text still finds its arm.
  const an = (s: string) => n(dataText(s));
  const canon = new Map<string, string>();
  for (const c of cells) canon.set(an(c.arm), an(c.arm));
  for (const a of arms) {
    const key = an(a.name);
    if (!canon.has(key)) continue;
    for (const al of a.aliases ?? []) canon.set(an(al), key);
  }
  const names = [...canon.keys()].sort((x, y) => y.length - x.length);
  // Bind by NUMERIC value, not display string: "28%" and "21.30%" are the
  // chart's 28.0% and 21.3% and must bind the same way (Codex review).
  const cellNums = cells
    .map((c) => ({ v: numbersIn(dataText(c.value))[0], arm: an(c.arm), armNum: numbersIn(an(c.arm))[0] }))
    .filter((c) => c.v !== undefined);
  const charted = new Set(cellNums.map((c) => c.v));
  // Digits inside an arm name ("V12 10 cc") are part of the name, not a value:
  // mask every arm name before scanning for values (holdout build).
  let masked = t;
  for (const name of names) {
    masked = masked.replace(new RegExp(`(?<![\\w-])${escapeRe(name)}(?![\\w-])`, 'g'), (m) => m.replace(/[\d.]/g, '#'));
  }
  // Arm-name occurrences in the text, longest names first, non-overlapping.
  const armSpans: Array<{ s: number; e: number; arm: string }> = [];
  for (const name of names) {
    for (const h of t.matchAll(new RegExp(`(?<![\\w-])${escapeRe(name)}(?![\\w-])`, 'g'))) {
      const s0 = h.index!;
      const e0 = s0 + h[0].length;
      if (armSpans.some((x) => s0 < x.e && e0 > x.s)) continue;
      armSpans.push({ s: s0, e: e0, arm: canon.get(name)! });
    }
  }
  // Clause boundaries: ; , . (not a decimal point), "vs", "versus", "and",
  // "while", ignoring any that sit inside an arm name ("HCC, CCA and mets").
  const bounds: number[] = [];
  for (const b of t.matchAll(/;|,(?!\d)|\.(?!\d)|\bvs\.?(?=\s)|\bversus\b|\band\b|\bor\b|\bwhile\b/g)) {
    if (!armSpans.some((x) => b.index! >= x.s && b.index! < x.e)) bounds.push(b.index!);
  }
  const clauseOf = (at: number): [number, number] => {
    let cs = 0;
    let ce = t.length;
    for (const b of bounds) {
      if (b < at) cs = Math.max(cs, b);
      else if (b > at) ce = Math.min(ce, b);
    }
    return [cs, ce];
  };
  let unbound = 0;
  const unboundArms = new Set<string>();
  for (const m of masked.matchAll(/(?<![\d.#])\d+(?:\.\d+)?(?![\d.#])/g)) {
    const v = Number(m[0]);
    if (!charted.has(v)) continue;
    const at = m.index!;
    const end = at + m[0].length;
    const [cs, ce] = clauseOf(at);
    // The nearest arm name on EITHER side, within the value's clause: "SBRT
    // 70%" and "70% with SBRT" bind the same way, and a swap written arm-first
    // ("Local control: SBRT 70%, conventional 85%") fails (gate review round 4).
    let best: { d: number; arm: string } | null = null;
    // On a tie ("SBRT 85 conventional 70"), the clause's orientation decides:
    // an arm before its first number means a label precedes its value.
    const inClause = armSpans.filter((x) => x.e > cs && x.s < ce);
    const firstNum = t.slice(cs, ce).search(/\d/);
    const labelFirst = inClause.some((x) => firstNum < 0 || x.s - cs < firstNum);
    for (const x of inClause) {
      const isAfter = x.s >= end;
      const d = isAfter ? x.s - end : at - x.e;
      if (d < 0) continue;
      const tieWin = best && d === best.d && (labelFirst ? !isAfter : isAfter);
      if (!best || d < best.d || tieWin) best = { d, arm: x.arm };
    }
    if (best) {
      if (!cellNums.some((c) => c.v === v && c.arm === best!.arm)) return `${m[0]} is bound to ${best.arm}, which the chart does not give that value`;
      continue;
    }
    // A numbered arm ("LC 15%" at "26.8 Gy") binds by its own number, within
    // the clause, when that number is the nearest arm number.
    const distTo = (x: number): number => {
      let d = Infinity;
      for (const k of t.slice(cs, ce).matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/g)) {
        const kat = cs + k.index!;
        if (Number(k[0]) !== x || kat === at) continue;
        const gap = kat < at ? at - (kat + k[0].length) : kat - end;
        if (gap >= 0) d = Math.min(d, gap);
      }
      return d;
    };
    const own = Math.min(...cellNums.filter((c) => c.v === v && c.armNum !== undefined).map((c) => distTo(c.armNum!)), Infinity);
    const rival = Math.min(...cellNums.filter((c) => c.v !== v && c.armNum !== undefined).map((c) => distTo(c.armNum!)), Infinity);
    if (rival < own) return `${m[0]} sits closer to another arm's number than to its own`;
    if (own <= 25) continue;
    unbound += 1;
    for (const c of cellNums) if (c.v === v) unboundArms.add(c.arm);
  }
  // Two or more charted values with no arm in their clause, in a line that
  // does name arms, cannot be checked: the reader binds them by order.
  // Arms named only by role ("the experimental arm") or by order cannot be
  // checked either (gate review round 5).
  // Only ambiguous when those values belong to different arms: "20.0 and
  // 25.1 Gy (pooled fit)" are both the pooled fit's (holdout round 6).
  if (unbound >= 2 && unboundArms.size >= 2) return `${unbound} charted values have no arm in their clause`;
  return null;
}

function firstNumber(s: string): number | undefined {
  return numbersIn(dataText(s))[0];
}

function cellFailure(display: string, q: Quoted, opts: CardGroundOptions): string | null {
  return groundedFailure({ text: display, quotes: q.quotes, field: q.field }, opts);
}

/**
 * The first reason a chart fails, or null. Every printed value is grounded in
 * its own quote; every plotted coordinate is the number its label prints.
 */
export function chartFailure(chart: CardChart, brief: CardBrief, opts: CardGroundOptions): string | null {
  const weak = (s: string, what: string) => {
    const bad = opts.numberCheck(s);
    return bad !== null ? `${what}: "${bad}" not in source` : null;
  };
  const caption =
    chart.kind !== 'abstain'
      ? (groundedFailure(chart.caption, opts) ?? favoursFailure(`${chart.title} ${gText(chart.caption)}`, opts.ctx.source))
      : null;
  if (caption) return `caption: ${caption}`;
  // On a modelling card the reader must see that the values are model
  // estimates, not observed results (holdout graders: dose rows looked like
  // data). The visible title or caption says so.
  if (chart.kind !== 'abstain' && brief.card_kind === 'modelling') {
    const visible = `${chart.title} ${gText(chart.caption)}`;
    if (!/\bmodel|\bmodelled|\bmodeled|\bfit(?:ted)?\b|\bestimat/i.test(visible)) return 'a modelling chart must say in its title or caption that the values are model estimates';
  }
  if (chart.kind !== 'abstain') {
    const t = weak(chart.title, 'title');
    if (t) return t;
  }
  // A short chart label with no quote is checked like a title (its numbers are
  // source numbers); with a quote it meets the full G rule.
  const label = (g: G | null | undefined) =>
    !g ? null : g.quotes && g.quotes.length > 0 ? groundedFailure(g, opts) : weak(g.text, 'label');
  const designArms = opts.designBrief?.arms ?? [];
  const armKnown = (arm: string) =>
    designArms.some((a) => a.name.toLowerCase() === arm.toLowerCase() || (a.aliases ?? []).some((al) => al.toLowerCase() === arm.toLowerCase()));
  const mustUseArms = designArms.length >= 2 && (brief.card_kind === 'trial' || brief.card_kind === 'cohort');
  switch (chart.kind) {
    case 'abstain':
      return hasDigit(dataText(chart.reason)) ? 'abstain reason carries a number' : null;
    case 'arm_bars': {
      if (chart.groups.length === 0) return 'no groups';
      if (chart.groups.reduce((n, g) => n + g.rows.length, 0) > MAX_CHART_ROWS) return `more than ${MAX_CHART_ROWS} rows is a table, not a card chart`;
      for (const g of chart.groups) {
        const why =
          label(g.label) ??
          groundedFailure(g.stat, opts) ??
          groundedFailure(g.note, opts) ??
          chartLabelFailure(gText(g.label), g.rows.flatMap((r) => r.quotes ?? []), opts.ctx);
        if (why) return `group "${g.label.text}": ${why}`;
        if (g.rows.length < 2) return `group "${g.label.text}": a single value has no comparator`;
        for (const r of g.rows) {
          const w = weak(r.arm, `arm ${r.arm}`);
          if (w) return w;
          if (mustUseArms && !armKnown(r.arm)) return `arm "${r.arm}" is not an arm of the study`;
          const c = cellFailure(r.display, r, opts);
          if (c) return `${r.arm}: ${c}`;
          if (!/%/.test(r.display)) return `${r.arm}: a bar on the 0-100 axis needs a percentage`;
          // A bound is not a point: "less than 5%" drawn as a bar ending at 5
          // reads as exactly 5% (Codex). Use range_axis for a bound.
          if (BOUND_WORDS.test(r.display)) return `${r.arm}: "${r.display}" is a bound, not a value a bar can draw`;
          // The row's own evidence must not give its value to a different arm
          // (Codex: swapping only the arm names passed with quotes saying the
          // reverse).
          const contra = rowArmContradiction(r, chart.groups.flatMap((gg) => gg.rows.map((x) => x.arm)), opts.ctx);
          if (contra) return `${r.arm}: ${contra}`;
          if (firstNumber(r.display) !== r.value) return `${r.arm}: plotted ${r.value} but labelled ${r.display}`;
          if (r.value < 0 || r.value > 100) return `${r.arm}: ${r.value} is off the 0-100 axis`;
        }
      }
      return null;
    }
    case 'ratio_forest': {
      if (chart.rows.length === 0) return 'no rows';
      for (const r of chart.rows) {
        const why = label(r.label) ?? label(r.sub) ?? groundedFailure(r.warn, opts) ?? chartLabelFailure(r.label.text, r.quotes ?? [], opts.ctx);
        if (why) return `row "${r.label.text}": ${why}`;
        if (!Number.isFinite(r.lo) || !Number.isFinite(r.hi)) return `row "${r.label.text}": a forest row needs a CI`;
        const c = cellFailure(r.display, r, opts);
        if (c) return `row "${r.label.text}": ${c}`;
        // "OR 4.2, 95% CI: 1.2-15.0": the 95 names the interval, it is not a bound.
        // "C/" and "Cl" are how slide OCR prints "CI" (LBA8005, ASCO 2026).
        const ns = numbersIn(dataText(r.display.replace(/\b9[059]\s*%\s*(?:C[Il1/|]|confidence\s+interval)(?![A-Za-z]):?/gi, ' '))).slice(0, 3);
        if (ns[0] !== r.est || ns[1] !== r.lo || ns[2] !== r.hi) return `forest: plotted ${r.est} (${r.lo}-${r.hi}) vs label ${r.display}`;
        if (!(r.lo > 0 && r.lo <= r.est && r.est <= r.hi)) return `forest: ${r.display} is not an estimate inside its interval`;
        if (r.hi / r.lo > 4096) return `forest: ${r.display} is too wide to draw`;
      }
      if (chart.margin) {
        const m = groundedFailure(chart.margin.label, opts);
        if (m) return `margin: ${m}`;
        if (!numbersIn(dataText(chart.margin.label.text)).includes(chart.margin.value)) return `margin: plotted ${chart.margin.value} but labelled ${chart.margin.label.text}`;
        if (!/non-?inferiority|margin/i.test(chart.margin.label.text)) return 'margin: the label must say it is a margin';
        // The quote's own sentence must call it a noninferiority margin on a
        // ratio scale: a CI bound or an absolute-difference margin drawn on
        // the HR axis would read as a hazard-ratio limit (adversarial 2.2).
        const msent = (chart.margin.label.quotes ?? []).map((q) => normText(wideSentenceOf(q, opts.ctx) ?? q)).join(' | ');
        if (!/non-?inferior/i.test(msent)) return 'margin: its quote does not say noninferiority';
        if (!/\b(?:HR|OR|RR|hazard\s+ratio|odds\s+ratio|relative\s+risk)\b/i.test(msent)) return 'margin: its quote does not put the margin on a ratio scale';
        if (/%|\babsolute\b|\bdifference\b|\bpercentage\s+points?\b/i.test(`${chart.margin.label.text} ${msent}`) && !/\b(?:HR|hazard\s+ratio)\s+(?:of\s+)?\d/i.test(msent)) {
          return 'margin: an absolute-difference margin cannot be drawn on a ratio axis';
        }
        if (chart.rows.some((r) => r.hi === chart.margin!.value || r.lo === chart.margin!.value)) return 'margin: the value is a confidence bound, not a margin';
      }
      return null;
    }
    case 'range_axis': {
      const w = weak(chart.label, 'label');
      if (w) return w;
      const parts = [chart.ci, chart.bound, chart.ref].filter(Boolean).length;
      if (parts < 2) return 'a single value has no comparator';
      if (chart.ci) {
        const c = cellFailure(chart.ci.display, chart.ci, opts);
        if (c) return `CI: ${c}`;
        const ends = numbersIn(normText(chart.ci.display).replace(/\b\d{2}(?:\.\d)?\s*%\s*CI\b/gi, 'CI'));
        if (ends[0] !== chart.ci.lo || ends[1] !== chart.ci.hi || !(chart.ci.lo < chart.ci.hi)) {
          return `CI: plotted ${chart.ci.lo}-${chart.ci.hi} vs label ${chart.ci.display}`;
        }
        if (chart.ci.lo < 0 || chart.ci.hi > 100) return 'CI is off the 0-100 axis';
      }
      if (chart.bound) {
        const c = cellFailure(chart.bound.display, chart.bound, opts);
        if (c) return `bound: ${c}`;
        const gt = /more than|greater than|at least|over|above|>|≥/i.test(chart.bound.display);
        const lt = /less than|fewer than|at most|under|below|<|≤/i.test(chart.bound.display);
        if (!gt && !lt) return 'bound: a bound must be labelled as a bound, never drawn as a point';
        if ((chart.bound.dir === 'gt' && !gt) || (chart.bound.dir === 'lt' && !lt)) return 'bound: arrow direction does not match its label';
        // The quote decides the direction, not the model's two fields: "More
        // than 5%" with dir gt passed against "less than 5%" (Codex r5).
        const qdir = quoteBoundDir(chart.bound.value, (chart.bound as { quotes?: string[] }).quotes ?? []);
        if (qdir === null) return 'bound: its quote does not print the value as a bound';
        if (qdir !== chart.bound.dir) return `bound: its quote prints ${qdir === 'gt' ? 'a lower' : 'an upper'} bound`;
        if (firstNumber(chart.bound.display) !== chart.bound.value) return `bound: plotted ${chart.bound.value} but labelled ${chart.bound.display}`;
        if (chart.bound.value < 0 || chart.bound.value > 100) return 'bound is off the 0-100 axis';
      }
      if (chart.ref) {
        const c = cellFailure(chart.ref.display, chart.ref, opts);
        if (c) return `reference: ${c}`;
        if (!numbersIn(chart.ref.display).includes(chart.ref.value)) return `reference: plotted ${chart.ref.value} but labelled ${chart.ref.display}`;
        if (chart.ref.value < 0 || chart.ref.value > 100) return 'reference is off the 0-100 axis';
      }
      return null;
    }
    case 'dose_rows': {
      const [lo, hi] = chart.domain;
      if (!(lo < hi)) return 'domain is empty';
      for (const t of chart.ticks) if (t < lo || t > hi) return `tick ${t} is off the axis`;
      const ax = groundedFailure(chart.axis_label, opts);
      if (ax) return `axis label: ${ax}`;
      if (chart.zone) {
        const z = cellFailure(String(chart.zone.edge), chart.zone, opts);
        if (z) return `no-data zone: ${z}`;
        if (chart.zone.edge <= lo || chart.zone.edge > hi) return 'no-data zone edge is off the axis';
      }
      if (chart.groups.length === 0) return 'no groups';
      if (chart.groups.reduce((n, g) => n + g.rows.length, 0) > MAX_CHART_ROWS) return `more than ${MAX_CHART_ROWS} rows is a table, not a card chart`;
      for (const g of chart.groups) {
        const w = weak(g.label, `group ${g.label}`);
        if (w) return w;
        const st = groundedFailure(g.stat ?? null, opts);
        if (st) return `group "${g.label}" stat: ${st}`;
        if (g.rows.length < 2) return `group "${g.label}": a single value has no comparator`;
        for (const r of g.rows) {
          const wa = weak(r.arm, `arm ${r.arm}`);
          if (wa) return wa;
          const c = cellFailure(`${r.display} ${chart.unit}, ${r.conv}`, r, opts);
          if (c) return `${r.arm}: ${c}`;
          if (firstNumber(r.display) !== r.value) return `${r.arm}: plotted ${r.value} but labelled ${r.display}`;
          if (r.value < lo || r.value > hi) return `${r.arm}: ${r.value} is off the axis`;
          if (BOUND_WORDS.test(r.display)) return `${r.arm}: "${r.display}" is a bound, not a point`;
          const contraD = rowArmContradiction(r, chart.groups.flatMap((gg) => gg.rows.map((x) => x.arm)), opts.ctx);
          if (contraD) return `${r.arm}: ${contraD}`;
          if (chart.zone && r.value < chart.zone.edge && !r.outside) {
            return `${r.arm}: ${r.value} lies below the doses studied and must be marked as outside`;
          }
        }
      }
      return null;
    }
    case 'icon_array': {
      if (chart.groups.length === 0) return 'no groups';
      let total = 0;
      for (const g of chart.groups) {
        const w = weak(g.label, `group ${g.label}`);
        if (w) return w;
        const why = groundedFailure(g.right, opts);
        if (why) return `group "${g.label}": ${why}`;
        for (const it of g.items) {
          if (!Number.isInteger(it.count) || it.count < 1) return `group "${g.label}": a count must be a whole number`;
          total += it.count;
          const c = cellFailure(String(it.count), it, opts);
          if (c) return `group "${g.label}" ${it.kind}: ${c}`;
        }
      }
      if (total > 30) return 'an icon array draws at most 30 cells';
      return null;
    }
  }
}

export type CardBriefGrounding = { brief: CardBrief | null; notes: string[] };

/**
 * Ground a parsed card brief. Mutates nothing; returns the kept brief and one
 * note per withheld item (for the build log and the curator DM).
 */
export function groundCardBrief(brief: CardBrief | null | undefined, opts: CardGroundOptions): CardBriefGrounding {
  if (!brief) return { brief: null, notes: [] };
  const notes: string[] = [];
  const o: CardGroundOptions = { ...opts, ctx: { ...opts.ctx, kind: brief.card_kind } };
  const out: CardBrief = { ...brief, folds: { ...brief.folds } };
  const weak = (s: string | null) => (s ? o.numberCheck(s) : null);

  const lr = groundedFailure(out.label_reason, o);
  if (lr) {
    notes.push(`label_reason withheld: ${lr}`);
    out.label_reason = null;
  }
  if (out.topic_subject) {
    const bad = weak(out.topic_subject);
    const word = bad === null ? unlicensedArmWord(out.topic_subject, o.sourceText) : null;
    if (bad !== null || word !== null) {
      notes.push(`topic_subject withheld: ${bad !== null ? `"${bad}" not in source` : `design word "${word}"`}`);
      out.topic_subject = null;
    }
  }
  for (const key of ['question', 'key_point'] as const) {
    const bad = weak(out[key]);
    if (bad !== null) {
      notes.push(`${key} withheld: "${bad}" not in source`);
      out[key] = null;
    }
  }
  if (out.card_kind !== 'methods') out.key_point = null;
  // v0.66: the Primary, Follow-up and Safety rows are quoted items like Who.
  for (const key of ['primary', 'follow_up', 'safety'] as const) {
    const g = out[key] ?? null;
    if (!g) continue;
    let why = groundedFailure(g, o);
    // A "primary" claim must name an endpoint the sources call primary.
    if (!why && key === 'primary' && !sourceStatesPrimary(o.sourceText)) why = 'the sources never say which endpoint was primary';
    if (!why && key === 'primary') why = primaryEndpointMismatch(gText(g).replace(/^primary\s*:?\s*/i, '').split(/[,(;]/)[0], o.sourceText);
    // The row's statistic must be printed under the primary endpoint, not
    // another one (Fable r3 B1, Wait or Treat: "intracranial PFS. Intracranial
    // progression sub-HR 0.35"). The endpoint stays; the statistic goes.
    if (!why && key === 'primary') {
      const prefix = /^primary\s*:?\s*/i.exec(gText(g))?.[0] ?? '';
      const body = gText(g).slice(prefix.length);
      const name = body.split(/[,(;:]|\.\s/)[0]!.trim();
      const stat = body.slice(name.length);
      // Timepoints ("12-month", "at 5 years") are not the statistic (Opus r6).
      const statOnly = stat.replace(/\b\d+(?:\.\d+)?\s*-\s*(?:months?|mos?|years?|yrs?|weeks?|wks?|days?|y|m)\b|\b(?:at|by|after|within)\s+\d+(?:\.\d+)?\s*(?:months?|mos?|years?|yrs?|weeks?|wks?|days?|y|m)\b/gi, ' ')
        // "(2 years)", "12 months 88%": a timepoint label; p, CI and n are not
        // the endpoint's value and may sit in a "respectively" list (Opus r9).
        .replace(/\(\s*\d+(?:\.\d+)?\s*(?:months?|mos?|years?|yrs?|weeks?|wks?|days?)\s*\)|\b\d+(?:\.\d+)?\s*(?:months?|mos?|years?|yrs?)\b(?=\s*[:,]?\s*\d)/gi, ' ')
        .replace(/\bp\s*[=<>≤≥]\s*0?\.\d+|\b9[059]\s*%\s*CI\b[^)\];,]*|\bCI\b[^)\];,]*|\bn\s*=\s*\d+|\b\d+\s*(?:patients|pts|participants|men|women)\b/gi, ' ');
      // Every value, not only the first (Opus r8: "12 months 88% vs 86%" checked only 12).
      const sm = name ? (statOnly.match(/\d+(?:\.\d+)?/g) ?? []).reduce<string | null>((acc, v) => acc ?? primaryStatMismatch({ name, stat_value: v }, o.sourceText), null) : null;
      if (sm) {
        const g2 = { ...(g as G), text: `${prefix}${name}` };
        if (!/\d/.test(name) && groundedFailure(g2, o) === null) {
          notes.push(`primary: statistic removed: ${sm}`);
          out.primary = g2;
        } else why = sm;
      }
    }
    // "Met" / "not met" is the source's adjudication, never inferred from a p
    // value (Codex method review 7).
    // Codex v066 branch P1: the row as the statistic check left it. Rebuilding
    // from the original row put back a statistic that check had removed
    // ("Primary: PFS, met (90%)" with 90 belonging to OS).
    const cur = (key === 'primary' && out.primary ? out.primary : g) as G;
    if (!why && key === 'primary' && /\b(?:not\s+met|met|achieved|failed|positive|negative)\b/i.test(gText(cur))) {
      const said = (cur.quotes ?? []).map((q) => normText(wideSentenceOf(q, o.ctx) ?? q)).join(' | ');
      const notMet = /\bnot\s+met|failed|negative/i.test(gText(cur));
      const ok = notMet
        ? /\bnot\s+met|did\s+not\s+(?:meet|reach|achieve)|failed|negative|not\s+(?:statistically\s+)?significant|no\s+significant/i.test(said)
        : /\bmet\b|\bachieved|\breached|\bpositive\b|\bsignificant(?:ly)?\s+(?:improv|reduc|prolong|longer|better)|\bsuperior|\bnon-?inferior/i.test(said) && !/\bnot\s+met|did\s+not\s+(?:meet|reach)/i.test(said);
      if (!ok) {
        // Fable r2 C1.10: the word goes, the line stays ("Primary: MDADI at
        // 12 months, not met (diff +3.9, p=0.326)" keeps its endpoint and
        // statistic). The stripped line is checked again.
        const stripped = gText(cur)
          .replace(/,?\s*\b(?:not\s+met|met|achieved|failed|positive|negative)\b\s*(?=\(|,|;|$)/i, ' ')
          .replace(/\s+([,;)])/g, '$1')
          .replace(/\(\s+/g, '(')
          .replace(/\s{2,}/g, ' ')
          .trim();
        const g2 = { ...cur, text: stripped };
        if (stripped !== gText(cur) && !/\b(?:not\s+met|met|achieved|failed|positive|negative)\b/i.test(stripped) && groundedFailure(g2, o) === null) {
          notes.push(`primary: "${notMet ? 'not met' : 'met'}" removed, not stated by its quotes`);
          out.primary = g2;
        } else why = `"${notMet ? 'not met' : 'met'}" is not stated by its quotes`;
      }
    }
    if (why) {
      notes.push(`${key} withheld: ${why}`);
      out[key] = null;
    }
  }
  const who = groundedFailure(out.who, o);
  if (who) {
    notes.push(`who withheld: ${who}`);
    out.who = null;
    out.who_withheld = true;
  }

  const keepItems = (line: 'fits' | 'not_for' | 'not_yet', items: ExclusionItem[]) =>
    items
      .map((it) => ({ ...it }))
      .filter((it) => {
        const why = exclusionFailure(line, it, o);
        if (why) notes.push(`${line} "${it.text}" withheld: ${why}`);
        return !why;
      })
      .map((it) => {
        const c = (it as ExclusionItem & { complement_of?: string }).complement_of;
        if (!c) return it;
        const { complement_of: _drop, ...rest } = it as ExclusionItem & { complement_of?: string };
        return { ...rest, text: `Outside “${c}”` };
      });
  out.fits = keepItems('fits', brief.fits);
  out.not_for = keepItems('not_for', brief.not_for);
  out.not_for_status =
    brief.not_for.length === 0 ? (brief.not_for_status === 'unavailable' ? 'unavailable' : 'none') : out.not_for.length === 0 ? 'unavailable' : 'listed';
  out.not_yet = keepItems('not_yet', brief.not_yet);

  const originalChart = brief.chart;
  let chartLostArm = false;
  // A group with one row has no comparator. Drop that group, not the whole
  // chart (holdout build: one single-value group withheld a four-group chart).
  if (brief.chart.kind === 'arm_bars' || brief.chart.kind === 'dose_rows') {
    const kept = (brief.chart.groups as Array<{ rows: unknown[] }>).filter((g) => g.rows.length >= 2);
    const dropped = (brief.chart.groups as Array<{ label: unknown; rows: Array<{ arm: string }> }>).filter((g) => g.rows.length < 2);
    const armNames = new Set([
      ...(brief.chart.groups as Array<{ rows: Array<{ arm: string }> }>).flatMap((g) => g.rows.map((r) => normText(r.arm).toLowerCase())),
      ...(o.designBrief?.arms ?? []).map((x) => normText(x.name).toLowerCase()),
    ]);
    // A dropped group whose label is an arm, or whose one row is an arm the
    // kept groups do not show, is an arm removed from the comparison: withhold
    // the chart instead (gate review round 4: the control arm disappeared).
    const keptArms = new Set((kept as Array<{ rows: Array<{ arm: string }> }>).flatMap((g) => g.rows.map((r) => normText(r.arm).toLowerCase())));
    // Also an arm: a dropped group the chart title or the card's question
    // names ("SBRT vs conventional radiotherapy" with one group per arm).
    const named = normText(`${gText((brief.chart as { title?: G | string }).title ?? '')} ${gText(brief.question)}`).toLowerCase();
    const losesArm = dropped.some((g) => {
      const lab = normText(gText(g.label as G | string)).toLowerCase();
      // In a dose chart the rows are dose or risk levels, not arms: a missing
      // row there is a missing level, not a missing comparator.
      const rowIsArm = originalChart.kind === 'arm_bars' && g.rows.some((r) => !keptArms.has(normText(r.arm).toLowerCase()));
      return armNames.has(lab) || (lab.length >= 3 && named.includes(lab)) || rowIsArm;
    });
    if (losesArm && kept.length > 0) {
      notes.push('chart withheld: a single-value group was an arm of the comparison');
      chartLostArm = true;
    } else if (kept.length > 0 && kept.length < brief.chart.groups.length) {
      notes.push(`chart: dropped ${brief.chart.groups.length - kept.length} group(s) with a single value`);
      brief = { ...brief, chart: { ...brief.chart, groups: kept } as CardChart };
      out.chart = brief.chart;
    }
  }
  const chartWhy = chartLostArm ? 'a single-value group was an arm of the comparison' : chartFailure(brief.chart, brief, o);
  if (chartWhy) {
    notes.push(`chart withheld (${brief.chart.kind}): ${chartWhy}`);
    out.chart = { kind: 'abstain', reason: 'No chart: a charted value could not be matched to its source.' };
  }

  // A chart of another endpoint says so in its caption when the sources state
  // the primary endpoint (Fable r3 B1). No number is added.
  if (out.chart.kind !== 'abstain' && sourceStatesPrimary(o.sourceText)) {
    const stated = new Set(statedPrimaryPhrases(o.sourceText).flatMap((p) => [...epKeys(p)]));
    const labels: string[] = [];
    const walk = (v: unknown, k = ''): void => {
      if (typeof v === 'string') {
        if (/^(?:title|label|endpoint)$/.test(k)) labels.push(v);
      } else if (Array.isArray(v)) v.forEach((x) => walk(x, k));
      else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) if (kk !== 'caption') walk(vv, kk);
    };
    walk(out.chart);
    const shown = epKeys(labels.join(' '));
    const prev = (out.chart as { caption?: G | null }).caption ?? null;
    // A generic PFS label over a stated rPFS / mPFS / icPFS agrees (as in primaryStatMismatch; Opus r6).
    // ...unless the label qualifies it as another PFS ("extracranial PFS"; Opus r7).
    const agrees = endpointAgrees(shown, stated, labels.join(' '));
    if (stated.size > 0 && shown.size > 0 && !agrees && !(prev && /not the primary endpoint/i.test(gText(prev)))) {
      const lead = 'Not the primary endpoint.';
      const caption: G = prev ? { ...(prev as G), text: `${lead} ${gText(prev)}` } : ({ text: lead, quotes: [] } as unknown as G);
      out.chart = { ...out.chart, caption } as typeof out.chart;
      notes.push(`chart: caption marked "Not the primary endpoint" (shows ${[...shown].join('/')}, primary ${[...stated].join('/')})`);
    }
  }

  const leadsWithSecondary = (text: string, quotes: string[] = []): string | null => {
    if (!sourceStatesPrimary(o.sourceText)) return null;
    const stated = new Set(statedPrimaryPhrases(o.sourceText).flatMap((p) => [...epKeys(p)]));
    const lead = dataText(text).split(/(?<=[.;])\s/)[0] ?? '';
    const first = epKeys(lead);
    // A generic "PFS" result over a stated rPFS agrees, as on the chart (Codex r18).
    // The words before each quote in the source too: a card that drops "PSA" from "PSA PFS" (r19).
    // Only the quote's own sentence: "Clinical PFS was also assessed." before
    // "Radiographic PFS was 60%" is another endpoint (Codex r19).
    // The quote's own line, from its sentence start. A line break joins only
    // where it splits a qualifier from its endpoint ("PSA\nPFS was 60%", a PDF
    // wrap) (Codex r19b); a list line before it ("Secondary: clinical PFS\n")
    // is another entry (Codex r19c).
    const QUAL = /\b(?:overall|psa|biochemical|clinical|radiographic|intracranial|extra-?cranial|systemic|distant|extra-?hepatic|non-?cns)\s*$/i;
    const before = quotes.map((q) => {
      const i = o.sourceText.indexOf(q);
      if (i <= 0) return '';
      const lines = o.sourceText.slice(Math.max(0, i - 40), i).split('\n');
      const own = lines[lines.length - 1]!;
      const prev = lines.length > 1 ? lines[lines.length - 2]! : '';
      // A quote that starts a line in lower case continues the line above's
      // sentence ("PSA progression-free\nsurvival was 60%") (Codex r19d).
      // Not an abbreviation that starts in lower case ("rPFS was 60%"): that is a
      // new entry (Codex r19e).
      const wrapped = own.trim() === '' && (QUAL.test(prev) || /^[a-z][a-z-]*\b/.test(q));
      const w = wrapped ? `${prev} ${own}` : own;
      return w.slice(w.search(/[^.;]*$/));
    }).join(' ');
    if (stated.size === 0 || first.size === 0 || endpointAgrees(first, stated, `${before} ${lead}`, true)) return null;
    return `it leads with ${[...first].join('/')}, but the sources' primary endpoint is ${[...stated].join('/')} (lead with the primary result)`;
  };
  if (out.share_line) {
    const shareWhy = (g: G): string | null =>
      groundedFailure(g, o) ??
      // Fable r2 C2.2: the Result line leads with the endpoint the sources
      // call primary (Wait or Treat led with a secondary result).
      leadsWithSecondary(g.text, g.quotes ?? []) ??
      // Bound against the ORIGINAL chart, so a value from a dropped group still
      // has to sit beside its own arm (gate review round 4).
      bindingFailure(originalChart, g.text, o.designBrief?.arms ?? []) ??
      // A withheld chart cannot vouch for the values the share line binds to
      // it; compared as numbers, so "85.0%" matches the chart's "85%".
      // A value the line's OWN quotes hold is vouched for by them (and the arm
      // check above has bound it through them); only a value the chart alone
      // held is refused (2026-12-11 checkpoint: EORTC 22922 lost a quoted OS
      // result because the chart failed on a "respectively" sentence).
      // opus r10: the quote rule already puts every number of the line in its
      // own quotes, so "own quotes hold it" exempted every value. Exempt only
      // a line whose quotes BIND each arm value to its arm (no proximity
      // fallback): a line repeating the withheld chart's swap stays refused.
      // opus r11: and a repeated value must sit beside an arm the check
      // recognises; "30% with osimertinib and SRS" names none, so the strict
      // check had nothing to refuse.
      (chartWhy &&
      chartCells(originalChart).some((c) => {
        const v = numbersIn(dataText(c.value))[0];
        return v !== undefined && numbersIn(dataText(g.text)).includes(v) && (armFailure(g.text, g.quotes ?? [], armsForCheck(o), true, o.ctx, true) !== null || !valueHasArm(g.text, Math.abs(v), armsForCheck(o)));
      })
        ? 'it repeats a value from the withheld chart'
        : null);
    const why = shareWhy(out.share_line);
    if (why) {
      // A true first sentence is not lost to an unquoted second one
      // ("...BCSS and OS were not significantly different", "Breast cancer
      // mortality was lower"): the longest run of leading sentences that passes
      // every check is kept (2026-12-10 checkpoint: EORTC 22922, adjuvant
      // bladder RT). Each candidate is the model's own words, gated in full.
      // No split after an abbreviation ("vs. 54%", "approx. 61%"; Opus r8).
      // Case-sensitive: a lower-case word after a period ("12 mo. with SRS") is no new sentence (Opus r9).
      const sents = splitShareSentences(out.share_line.text);
      let kept: G | null = null;
      for (let k = sents.length - 1; k >= 1 && !kept; k--) {
        const cand: G = { ...out.share_line, text: sents.slice(0, k).join(' ') };
        // Never drop a qualifier of the kept result (Opus r8): a dropped part
        // that opens with a contrast ("However", "But", "This"), or one that
        // carries significance, a p value, an HR, a margin or "respectively"
        // when the kept part has no statistic of its own. A kept line with its
        // own HR / p / CI may lose a sentence about other endpoints (EORTC
        // 22922, adjuvant bladder RT). The kept line must name an endpoint.
        if (trimBlocked(sents, k)) break;
        if (/\d/.test(cand.text) && epKeys(cand.text).size > 0 && shareWhy(cand) === null) kept = cand;
      }
      if (kept) {
        notes.push(`share_line trimmed to its first ${kept.text === sents[0] ? 'sentence' : 'sentences'}: ${why}`);
        out.share_line = kept;
      } else {
        notes.push(`share_line withheld: ${why}`);
        out.share_line = null;
      }
    }
  }

  for (const key of ['more', 'sure', 'compare', 'methods'] as const) {
    out.folds[key] = brief.folds[key].filter((g) => {
      const why = groundedFailure(g, o);
      if (why) notes.push(`fold ${key} item withheld: ${why}`);
      return !why;
    });
  }
  // The TL;DR may stand in for a withheld share line. It carries no quotes, so
  // every number in it must already be on the card in a grounded item or the
  // kept chart (a token-level source match let "3 points lower" pass on
  // "Grade 3"), it must bind to the ORIGINAL chart, and "respectively" fails.
  // Computed for every card, so a share line the comparator gate removes later
  // falls back correctly (gate review round 5).
  out.result_from_tldr = false;
  if (typeof o.tldr === 'string' && o.tldr.trim()) {
    const kept = [
      gText(out.key_point), gText(out.who), gText(out.share_line),
      ...out.fits.map((x) => x.text), ...out.not_for.map((x) => x.text), ...out.not_yet.map((x) => x.text),
      ...(['more', 'sure', 'compare', 'methods'] as const).flatMap((k) => out.folds[k].map((g) => gText(g))),
      ...(chartWhy ? [] : chartCells(out.chart).map((c) => c.value)),
    ].join(' | ');
    const keptNums = numbersIn(dataText(kept));
    const tl = dataText(o.tldr);
    const why =
      o.numberCheck(o.tldr) ??
      (cardNumbers(tl).find((x) => !keptNums.includes(x)) !== undefined ? `${cardNumbers(tl).find((x) => !keptNums.includes(x))} is not on the card` : null) ??
      bindingFailure(originalChart, o.tldr, o.designBrief?.arms ?? []) ??
      // The kept items' quotes vouch for the TL;DR's statistics: a benefit
      // verb over a non-significant quote is refused here too (adversarial 3.2).
      nonSigFailure(o.tldr, keptQuotes(out)) ??
      // ... and for its arms: a TL;DR that reverses the kept items' arms is
      // not a Result line (Fable r2 C2.3, Codex 1 variant).
      armFailure(o.tldr, keptQuotes(out), armsForCheck(o), true, o.ctx, true) ??
      leadsWithSecondary(o.tldr);
    out.result_from_tldr = why === null;
    if (why && !out.share_line) notes.push(`no Result line: share line withheld and the TL;DR failed (${why})`);
  }
  return { brief: out, notes };
}

// ── publish boundary ─────────────────────────────────────────────────────────

/** The brief with every source excerpt removed: quotes and anchors. */
export function stripCardBriefQuotes(brief: CardBrief | null | undefined): CardBrief | null | undefined {
  if (!brief || typeof brief !== 'object') return brief;
  const items = (xs: ExclusionItem[] | undefined) => (Array.isArray(xs) ? xs.map((x) => ({ text: x.text })) : []);
  const cell = <T extends Quoted>(c: T): Omit<T, 'quotes' | 'field'> => {
    const { quotes: _q, field: _f, ...rest } = c;
    return rest;
  };
  const c = brief.chart;
  let chart: CardChart = c;
  if (c && typeof c === 'object') {
    switch (c.kind) {
      case 'arm_bars':
        chart = { ...c, caption: stripG(c.caption), groups: c.groups.map((g) => ({ label: stripG(g.label), stat: stripG(g.stat), note: stripG(g.note), rows: g.rows.map(cell) })) };
        break;
      case 'ratio_forest':
        chart = { ...c, caption: stripG(c.caption), margin: c.margin ? { value: c.margin.value, label: stripG(c.margin.label)! } : null, rows: c.rows.map((r) => ({ ...cell(r), label: stripG(r.label), sub: stripG(r.sub), warn: stripG(r.warn) })) };
        break;
      case 'range_axis':
        chart = { ...c, caption: stripG(c.caption), ci: c.ci && cell(c.ci), bound: c.bound && cell(c.bound), ref: c.ref && cell(c.ref) };
        break;
      case 'dose_rows':
        chart = { ...c, caption: stripG(c.caption), axis_label: stripG(c.axis_label), zone: c.zone && cell(c.zone), groups: c.groups.map((g) => ({ ...g, stat: stripG(g.stat ?? null), rows: g.rows.map(cell) })) };
        break;
      case 'icon_array':
        chart = { ...c, caption: stripG(c.caption), groups: c.groups.map((g) => ({ ...g, right: stripG(g.right), items: g.items.map(cell) })) };
        break;
    }
  }
  const folds = brief.folds ?? { more: [], sure: [], compare: [], methods: [] };
  return {
    ...brief,
    label_reason: stripG(brief.label_reason),
    who: stripG(brief.who),
    primary: stripG(brief.primary ?? null),
    follow_up: stripG(brief.follow_up ?? null),
    safety: stripG(brief.safety ?? null),
    fits: items(brief.fits),
    not_for: items(brief.not_for),
    not_yet: items(brief.not_yet),
    chart,
    share_line: stripG(brief.share_line),
    folds: {
      more: (folds.more ?? []).map((g) => stripG(g)),
      sure: (folds.sure ?? []).map((g) => stripG(g)),
      compare: (folds.compare ?? []).map((g) => stripG(g)),
      methods: (folds.methods ?? []).map((g) => stripG(g)),
    },
  };
}

// ── built labels (never written by the model) ───────────────────────────────

export type EvidenceLabel = { label: string; tone: string };

/**
 * The evidence label at the top of the card, from the verdict and the card
 * kind. A methods paper and a commentary are labelled by kind: neither has a
 * result to grade. Early signal splits by kind: a trial or cohort reads "Early
 * follow-up"; an audit, pooled or modelling paper reads "Small study".
 */
export function evidenceLabel(soc: string | null | undefined, kind: CardKind, basis?: SourceBasis | null, methodology?: string | null): EvidenceLabel {
  if (kind === 'methods') return { label: 'Methods paper', tone: 'none' };
  // v0.66 (Codex method review 19): say WHY a label is cautious. Access
  // (posts, news), model estimates and pooled data are not "early follow-up"
  // or a "small study"; an evidence-based guideline is not "expert opinion".
  // What the pipeline could READ, not publication status (Codex v0.66 r3).
  if (soc === 'early-signal' && (basis === 'post' || basis === 'post_slides')) return { label: 'Seen in a post', tone: soc };
  if (soc === 'early-signal' && basis === 'news') return { label: 'News report', tone: soc };
  if (soc === 'early-signal' && basis === 'title_only') return { label: 'Title only', tone: soc };
  if (soc === 'early-signal' && kind === 'modelling') return { label: 'Model estimate', tone: soc };
  if (soc === 'early-signal' && kind === 'pooled') return { label: 'Pooled data', tone: soc };
  if (soc === 'consensus' && methodology === 'consensus-guideline') return { label: 'Guideline', tone: soc };
  if (kind === 'editorial') return { label: 'Commentary', tone: 'none' };
  switch (soc) {
    case 'practice-changing':
      return { label: 'Practice-changing', tone: soc };
    case 'challenges-soc':
      return { label: 'Challenges practice', tone: soc };
    case 'confirmatory':
      return { label: 'Confirms practice', tone: soc };
    case 'early-signal':
      return { label: kind === 'trial' || kind === 'cohort' ? 'Early follow-up' : 'Early signal', tone: soc };
    case 'methodologically-limited':
      return { label: 'Weak design', tone: soc };
    case 'consensus':
      return { label: 'Expert consensus', tone: soc };
    case 'unclear':
      return { label: 'Unclear', tone: soc };
    default:
      return { label: kind === 'review' ? 'Review' : 'Unclear', tone: 'none' };
  }
}

/** Fits / Not for labels by kind. */
export function exclusionLabels(kind: CardKind): { fits: string; notFor: string } {
  if (kind === 'methods') return { fits: 'Covers', notFor: 'Leaves out' };
  if (kind === 'consensus') return { fits: 'Panel covered', notFor: 'Not covered' };
  // A model has applicability conditions, not entry rules (ReTEC: "at least 5
  // months between courses" is when the model may be used, not who was
  // excluded from the data).
  // One pair for every study kind (holdout graders: "Fits" on one card and
  // "Applies to" on the next read as two different things).
  return { fits: 'Applies to', notFor: 'Not for' };
}

/** The Not yet label. "Not in the post" whenever the only source is a post. */
export function notYetLabelText(label: NotYetLabel | null, postOnly: boolean, basis?: SourceBasis | null): string {
  if (postOnly) return 'Not in the post';
  // v0.66: "Not reported" from an abstract or an article is a claim about that
  // text, not about the trial (Fable method review).
  if (basis && basis !== 'full_text' && (label === null || label === 'not_reported')) return `Not ${basisScope(basis)}`;
  switch (label) {
    case 'not_yet':
      return 'Not yet';
    case 'not_analysed':
      return 'Not analysed';
    case 'not_given':
      return 'Not given';
    case 'not_modelled':
      return 'Not modelled';
    case 'not_studied':
      return 'Not studied';
    default:
      return 'Not reported';
  }
}

/**
 * The Not for line when it has no items. An empty list is not proof that the
 * source states no exclusions, so the card says "None found", and when every
 * listed item failed the gate it says "Not available".
 */
export function emptyNotForText(status: CardBrief['not_for_status'], postOnly: boolean, basis?: SourceBasis | null): string {
  if (status === 'unavailable') return 'Not available.';
  // Codex round 2: "None found" under a red cross read as a finding. Say what
  // the absence is: the source states no patient exclusion. v0.66: scoped to
  // what the card actually holds (abstract, article, post).
  // An empty list is what the model extracted, not proof the source is
  // silent (Codex method review 12).
  if (basis) return `None extracted from ${basisScope(basis).replace(/^in /, '')}.`;
  return postOnly ? 'No patient exclusions stated in the post.' : 'No patient exclusions stated in the paper.';
}

/** Every text surface of a card brief, for search, export and scans. */
export function cardBriefTexts(brief: CardBrief | null | undefined): string[] {
  if (!brief) return [];
  const out: string[] = [];
  const push = (v: G | string | null | undefined) => {
    const t = gText(v);
    if (t) out.push(t);
  };
  push(brief.label_reason);
  push(brief.topic_subject);
  push(brief.question);
  push(brief.key_point);
  push(brief.who);
  push(brief.primary ?? null);
  push(brief.follow_up ?? null);
  push(brief.safety ?? null);
  for (const it of [...(brief.fits ?? []), ...(brief.not_for ?? []), ...(brief.not_yet ?? [])]) push(it.text);
  push(brief.share_line);
  for (const key of ['more', 'sure', 'compare', 'methods'] as const) for (const g of brief.folds?.[key] ?? []) push(g);
  const c = brief.chart;
  if (c && c.kind !== 'abstain') {
    push(c.title);
    push(c.caption);
    if (c.kind === 'arm_bars') for (const g of c.groups) { push(g.label); push(g.stat); push(g.note); for (const r of g.rows) push(`${r.arm} ${r.display}`); }
    if (c.kind === 'ratio_forest') { for (const r of c.rows) { push(r.label); push(r.sub); push(r.warn); push(r.display); } if (c.margin) push(c.margin.label); }
    if (c.kind === 'range_axis') { push(c.label); push(c.ci?.display); push(c.bound?.display); push(c.ref?.display); }
    if (c.kind === 'dose_rows') { push(c.axis_label); for (const g of c.groups) { push(g.label); for (const r of g.rows) push(`${r.arm} ${r.display} ${c.unit} ${r.conv}`); } }
    if (c.kind === 'icon_array') for (const g of c.groups) { push(g.label); push(g.right); }
  } else if (c) push(c.reason);
  return out;
}

/**
 * The build-stamped card data a G with field 'card' may quote: registry
 * records (ClinicalTrials.gov title, phase, enrolment) and the discussed-trial
 * names. Never LLM prose: relevance phrases and summaries are left out.
 */
export function cardDataText(
  related: Array<{ nct: string; brief_title?: string | null; phase?: string[] | null; enrollment_count?: number | null; overall_status?: string | null }> | null | undefined,
  discussed: string[] | null | undefined,
): string {
  const lines = (related ?? []).map((r) =>
    [r.nct, r.brief_title ?? '', (r.phase ?? []).join(', '), r.enrollment_count != null ? `enrollment ${r.enrollment_count}` : '', r.overall_status ?? '']
      .filter(Boolean)
      .join(' · '),
  );
  lines.push(`discussed: ${(discussed ?? []).join(', ')}`);
  return lines.join('\n');
}

/** The anchor span, and the span run on to the end of its source line or
 *  clause: a model's anchor is often cut short ("No positive lateral lymph"). */
function anchorLineTails(span: string, ctx: GroundCtx): string[] {
  const out = [span];
  const lines = ctx.sourceLines.split('\n');
  const n = normText(span).toLowerCase().replace(/\s+/g, ' ');
  for (const l of lines) {
    const at = l.toLowerCase().indexOf(n);
    if (at < 0) continue;
    const tail = l.slice(at).split(/[;,.]/)[0]!.trim();
    if (tail.length > span.length && tail.length <= span.length + 25) out.push(tail);
    break;
  }
  return out;
}

const OPPOSITE_QUALIFIERS: Array<[RegExp, RegExp]> = [
  [/(?<!non-?)\bmetastatic\b|\bstage\s+iv\b|\bm1\b/i, /\blocali[sz]ed\b|\bnon-?metastatic\b|\bm0\b|\bearly[- ]stage\b/i],
  [/\bnode-?positive\b|\bn\+|\bpn\+/i, /\bnode-?negative\b|\bn0\b|\bpn0\b/i],
  [/\bhigh[- ]risk\b/i, /\blow[- ]risk\b/i],
  [/\brecurrent\b|\brelapsed\b/i, /\bnewly\s+diagnosed\b|\bde\s+novo\b|\btreatment[- ]na[iï]ve\b/i],
  [/\bcastration[- ]resistant\b|\bcrpc\b/i, /\bcastration[- ]sensitive\b|\bhormone[- ]sensitive\b|\bcspc\b|\bhspc\b/i],
];
const c0 = (ctxs: Array<{ sentence: string }>) => ctxs[0]?.sentence ?? '';

const NEG_PREFIX = /^(?:a|non-?|un|in|im)(?=[a-z]{4,})/;
/**
 * Is the item the exact inverse of its anchor? The same content words with
 * one negation toggled ("No X" / "X", "asymptomatic" / "symptomatic",
 * "measurable" / "non-measurable"), or a number range's open side ("Age
 * 18-75" -> "over 75" / "under 18").
 */
const FILLER = new Set(['patient', 'pt', 'tumour', 'tumor', 'the', 'with', 'of', 'and', 'or', 'any', 'status', 'completely', 'year', 'old', 'disease', 'cancer', 'score', 'performance']);
const STRICT_UP = /\b(?:over|above|older\s+than|more\s+than|greater\s+than|exceeding)\b|>(?!=)/i;
const STRICT_DOWN = /\b(?:under|below|younger\s+than|less\s+than|fewer\s+than)\b|<(?!=)/i;
const OR_HIGHER = /\bor\s+(?:higher|more|above|greater|worse)\b|\+(?!\d)|≥/i;
const UPPER_BOUND = /\b(?:up\s+to|at\s+most|no\s+more\s+than|not\s+exceeding|maximum(?:\s+of)?)\s*(\d+(?:\.\d+)?)|≤\s*(\d+(?:\.\d+)?)/i;
const STAGE_TOGGLE: Array<[RegExp, RegExp]> = [
  [/\bm0\b|\bnon-?metastatic\b/i, /\bm1\w*\b|\bmetastatic\b|\bmetastases\b/i],
  [/\bn0\b|\bnode-?negative\b/i, /\bn[1-3+]\w*\b|\bnode-?positive\b|\bnodal\s+(?:involvement|disease)\b/i],
];

/**
 * Is the item the exact inverse of its anchor? The same content words with
 * one negation toggled ("No X" / "X", "asymptomatic" / "symptomatic",
 * "measurable" / "non-measurable"); a range's open side, strictly ("Age
 * 18-75" or "18 to 75" -> "over 75" / "under 18", never "at least 75"); an
 * integer scale's next step ("ECOG 0-1" -> "ECOG 2 or higher"); an upper bound's
 * excess ("up to 5 cm" -> "over 5 cm"); or a stage toggle (M0 -> M1, N0 -> N+).
 * Callers must also show the anchor is an eligibility statement
 * (isEligibilityContext): an inverse of a cohort description is not an
 * exclusion (adversarial review 2.1).
 */
export function isComplementOf(item: string, anchor: string): boolean {
  const words = (x: string) =>
    (normText(x).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').match(/[a-z][a-z-]*|\d+(?:\.\d+)?/g) ?? [])
      .map((w) => (w === 'aged' ? 'age' : spell(w).replace(/s$/, '')))
      .filter((w) => !FILLER.has(w));
  const iw = words(item);
  const aw = words(anchor);
  const rest = (x: string[]) => x.filter((w) => !/^\d/.test(w) && !/^(?:over|above|under|below|older|younger|than|more|less|or|higher|greater|up|to|at|most|no|exceeding|maximum|worse)$/.test(w));
  const sameSubject = rest(iw).length > 0 && rest(iw).every((w) => rest(aw).includes(w));
  const n = numbersIn(normText(item))[0];
  // Range complement (strict), and an integer scale's next step.
  const r = /(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/.exec(normText(anchor));
  if (r && n !== undefined) {
    const [lo, hi] = [Number(r[1]), Number(r[2])];
    if (sameSubject && n === hi && STRICT_UP.test(item)) return true;
    if (sameSubject && n === lo && STRICT_DOWN.test(item)) return true;
    if (sameSubject && Number.isInteger(hi) && hi <= 5 && n === hi + 1 && OR_HIGHER.test(item)) return true;
  }
  // Upper bound excess: "up to 5 cm" -> "over 5 cm".
  const ub = UPPER_BOUND.exec(normText(anchor));
  if (ub && n !== undefined && n === Number(ub[1] ?? ub[2]) && STRICT_UP.test(item) && sameSubject) return true;
  // Stage toggles.
  // The WHOLE item must be the stage complement: "M1 disease or prior pelvic
  // RT" adds an unsourced exclusion (Codex v0.66 review).
  for (const [neg0, pos] of STAGE_TOGGLE) {
    if (!neg0.test(anchor) || !pos.test(item) || neg0.test(item)) continue;
    const leftover = (normText(item).toLowerCase().replace(new RegExp(pos.source, 'gi'), ' ').match(/[a-z0-9][a-z0-9-]*/g) ?? []).map((w) => spell(w).replace(/s$/, '')).filter(
      (w) => !FILLER.has(w) && !/^(?:on|at|by|staging|stage|imaging|pet|ct|mri|psma|psma-pet|scan|baseline)$/.test(w),
    );
    if (leftover.length === 0) return true;
  }
  // Negation toggle.
  const neg = (x: string[]) => x[0] === 'no' || x[0] === 'not' || x[0] === 'without';
  const strip = (x: string[]) => (neg(x) ? x.slice(1) : x);
  const ib = strip(iw);
  const ab = strip(aw);
  if (neg(iw) !== neg(aw) && ib.length > 0 && ib.length === ab.length && ib.every((w, i) => w === ab[i])) return true;
  if (ib.length === ab.length && ib.length > 0) {
    let diff = 0;
    for (let i = 0; i < ib.length; i++) {
      if (ib[i] === ab[i]) continue;
      const [x, y] = [ib[i]!, ab[i]!];
      if (x.replace(NEG_PREFIX, '') === y || y.replace(NEG_PREFIX, '') === x) diff += 1;
      else return false;
    }
    return diff === 1;
  }
  return false;
}

const ELIGIBILITY_SENTENCE = /\beligib\w*|\binclusion\b|\binclu(?:ded|sion)\s+(?:if|were|criteria)|\bwere\s+included\b|\benrol\w*|\bentry\s+criteria|\brequired\b|\bhad\s+to\b|\bmust\s+(?:have|be)\b|\bkey\s+(?:eligibility|inclusion)/i;
const ELIGIBILITY_HEADING = /\beligib\w*|\binclusion\s+criteria|\bkey\s+(?:eligibility|inclusion)|\bstudy\s+population\b|\bpatient\s+population\b|\bpatients?\s+selection\b/i;

/**
 * Is the anchor an eligibility statement? Its sentence says so, or a heading
 * in the six source lines above it does (a slide's "Key eligibility" list).
 * A sentence that also prints the item's own wording as a treated or
 * enrolled group ("120 men without ADT and 80 men received ADT") is a cohort
 * description, not eligibility.
 */
export function isEligibilityContext(item: string, span: string, ctx: GroundCtx): boolean {
  const ctxs = anchorContexts(span, ctx);
  if (ctxs.length === 0) return false;
  const lines = ctx.sourceLines.split('\n');
  const needle = normText(span).toLowerCase().replace(/[.?!;,:\s]+$/, '');
  // The nearest heading above the anchor (a short line with no full stop)
  // decides: "Key eligibility" yes, "Results" no.
  let headingAbove = false;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]!.toLowerCase().includes(needle)) continue;
    for (let j = i - 1; j >= Math.max(0, i - 8); j--) {
      const l = lines[j]!.trim();
      if (!l) continue;
      const isHeading = l.split(/\s+/).length <= 5 && !/[.;]$/.test(l) && /^[A-Z]/.test(l);
      // r16: an exclusion heading ("Key exclusions") between the anchor and an
      // eligibility heading makes the anchor an EXCLUSION criterion: its
      // complement ("Outside “Prior thoracic radiotherapy”") inverts it.
      if (isHeading && /\bexclu\w*|\bineligib\w*/i.test(l)) {
        headingAbove = false;
        break;
      }
      if (isHeading && (ELIGIBILITY_HEADING.test(l) || /^(?:results?|outcomes?|discussion|conclusions?|methods?|background|safety|efficacy|endpoints?)\b/i.test(l))) {
        headingAbove = ELIGIBILITY_HEADING.test(l);
        break;
      }
    }
    break;
  }
  const itemCore = (normText(item).toLowerCase().match(/[a-z][a-z-]{2,}/g) ?? []).filter((w) => !FILLER.has(w) && !/^(?:over|above|under|below|than|higher|more|less)$/.test(w));
  return ctxs.some((c) => {
    // A sentence about future or hypothetical trials is not this study's
    // eligibility ("Future trials should enroll patients with no prior ...").
    if (/\b(?:should|future|could|would|might|may\s+be|planned|ongoing\s+trials?|further\s+(?:trials?|studies))\b/i.test(c.sentence)) return false;
    const rest = c.sentence.toLowerCase().replace(needle, ' ');
    const restatesItem = itemCore.length > 0 && itemCore.every((w) => rest.includes(w.replace(/s$/, '')));
    if (restatesItem) return false;
    return ELIGIBILITY_SENTENCE.test(c.sentence) || headingAbove;
  });
}

/** Every quote on the kept card items (before they are stripped). */
function keptQuotes(b: CardBrief): string[] {
  const qs: string[] = [];
  const add = (g: G | string | null | undefined) => {
    if (g && typeof g !== 'string') qs.push(...(g.quotes ?? []));
  };
  add(b.share_line);
  add(b.who);
  for (const k of ['more', 'sure', 'compare', 'methods'] as const) for (const g of b.folds[k]) add(g);
  for (const c of chartCells(b.chart)) qs.push(...((c as { quotes?: string[] }).quotes ?? []));
  return qs;
}

/** Test and probe access to the anchor helpers. */
export const __anchorTest = { anchorContexts, itemRelatesTo, statesExclusion };
