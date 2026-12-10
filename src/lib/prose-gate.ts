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

export type ProseCheck = (text: string) => string | null;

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
    const qs = study.open_questions.map((q) => field('open_questions', q)).filter((q): q is string => Boolean(q));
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
