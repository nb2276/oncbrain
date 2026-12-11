// Contact details printed on a speaker's slide (an email, a phone number)
// are public on the slide but are not ours to republish. Slide OCR text is
// redacted before it reaches the model or any artifact, API file or note.
//
// Phone numbers need positive evidence, because slides are full of digit
// runs that are research data (at-risk rows, CIs, lab values, doses):
//   - a phone word before it ("Tel", "Telephone", "Tél", "Phone number",
//     "Fax", "Mobile"), on the same line or the line above;
//   - or the North American shape (415) 555-0123 / 415-555-0123 / 415.555.0123;
//   - or "+country code" with 10 to 15 digits in all.
// Number-at-risk rows are never touched (KM tables, where OCR reads a censor
// tick as "+"). Reviews: Codex r4, Opus r4.
// OCR can put spaces around the "@" ("j.smith @ mskcc.org", "j.smith  @  mskcc.org")
// and before a dot ("jsmith@mskcc .org").
// Spaces at the "@" or before a dot, not both; a hashtag is no address
// ("#ASCO24 @ASCO .org"; Opus r7).
const EMAIL = /(?<![#\w.%+-])[A-Za-z0-9._%+-]+(?:[ \t]{0,3}@[ \t]{0,3}[A-Za-z-][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}|@(?![\d.]*\d\.\d)[A-Za-z0-9-]+(?:[ \t]?\.[A-Za-z0-9-]+)*[ \t]?\.[A-Za-z]{2,})\b/g;
// OCR can split an address across a line ("wangweis\n@sysucc.org.cn").
const EMAIL_TAIL = /(^|\s)@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z][A-Za-z0-9-]+/gm;
// Strong cue words need a ":" or "." after them; then the whole phone-shaped
// run is taken ("Tel: 13812345678", "Tel: 020-87343088"), unless it holds a
// decimal in brackets, which is a table value ("Telephone: 81 (57.9)").
// Weak cues ("ph", "cell", "mob", "p", "m") need a ":" and take only a plain
// run of digits, spaces and dashes, so "pH: 7.32 (7.28-7.36)" and "CD8+ T
// cell: 245 (180-310)" stay (Opus r5, r6).
const STRONG = 'tel(?:ephone)?|t[ée]l|phone(?:[ \\t]*(?:no\\.?|number))?|fax|mobile|cell[ \\t]*phone|office|contact|direct(?:[ \\t]+line)?';
const PHONE_CUED = new RegExp(`(?<=\\b(?:${STRONG})[ \\t]*[.:][ \\t]*\\n?[ \\t]*)\\+?\\(?\\d[\\d \\t().\\-–]{5,}\\d`, 'gi');
const PHONE_WEAK = /(?<=\b(?:ph|cell|mob|p|m|t)[ \t]*:[ \t]*)\+?(?:\(\d{2,4}\)[ \t]?)?\d[\d \t\-–]{5,}\d(?![\d(]|\.\d)/gi;
// A cue with no separator ("Telephone 020 8734 3088", "Direct line 0412 345
// 678") takes only a plain run: a table row labelled "Telephone 45 (32.1)" is data.
const PHONE_CUED_BARE = new RegExp(`(?<=\\b(?:${STRONG})(?:[ \\t]+|[ \\t]*\\n[ \\t]*))\\+?\\d[\\d \\t\\-–]{5,}\\d(?![\\d(]|\\.\\d)`, 'gi');
const PHONE_NANP = /(?<![\d.])(?:\(\d{3}\)[ \t]?|\d{3}[.\-–])\d{3}[.\-– ]\d{4}(?!\d)/g;
const PHONE_INTL = /(?<![\w.+])\+\d{1,3}(?:[ \t.\-–]?\(?\d{1,4}\)?){1,6}/g;

const digits = (m: string) => m.replace(/\D/g, '').length;
// A phone shape for the short and bare cues ("P:", "M:", "Direct", "Contact
// 020 ..."): a leading +, ( or 0<digit>, or a block of 4+ digits. A row of
// counts ("M: 0 6 12 18 24", "Direct 120 110 98 87") is not one (Opus r7).
const phoneShape = (m: string) => /^\s*(?:\+|\(|0\d)/.test(m) || /\d{4}/.test(m);
// Number-at-risk rows under a KM plot (OCR reads a censor tick as "+"). The
// label is "Number at risk", "No. at risk", "Patients at risk" or a bare "At
// risk" line; the rows are an optional arm label then numbers. The value's
// line counts when it is such a row and the at-risk label sits directly above
// a run of such rows (Opus r6: a blank-line lookback covered a whole slide,
// and "that risk" matched).
const AT_RISK_LABEL = /\b(?:number|no\.?|n|patients?|pts)\s*(?:at|@)\s*risk\b|^\s*at\s+risk\b/i;
// A row: an optional label, then 3 or more counts (each may carry an OCR "+"
// tick and a bracketed censored count) that never go up. A phone number goes up
// ("+39 055 794 7264", "415 555 0123") and is never a row.
const RISK_ROW = /^(.{0,30}?)[\s:–-]*((?:\+?\d+(?:[.,]\d+)?\+?(?:\s*\(\s*\d*\s*\)?)?\s*){3,})$/;
const PHONE_WORD = /\b(?:tel|t[ée]l|phone|fax|mobile|mob|cell|contact|office|direct|ph)\b/i;
const isRiskRow = (line: string) => {
  const m = RISK_ROW.exec(line.trim());
  if (!m || PHONE_WORD.test(m[1]!)) return false;
  const counts = m[2]!.replace(/\([^)]*\)?/g, ' ').match(/\d+(?:[.,]\d+)?/g)!.map((x) => Number(x.replace(',', '')));
  // A time axis ("0 6 12 18 24") under the label is part of the table too.
  if (counts[0] === 0 && counts.every((c, i) => i === 0 || c > counts[i - 1]!)) return true;
  // Up to 2 leading numbers may belong to the label ("Gleason 8-10", "Group 1").
  let k = counts.length - 1;
  while (k > 0 && counts[k - 1]! >= counts[k]!) k--;
  return counts.length - k >= 3 && k <= 2;
};
// A short label-only line (an arm name the OCR split from its counts).
const nonRising = (line: string) => {
  const c = line.replace(/\([^)]*\)?/g, ' ').match(/\d+(?:[.,]\d+)?/g)?.map((x) => Number(x.replace(',', ''))) ?? [];
  return c.length >= 3 && c.every((v, i) => i === 0 || v <= c[i - 1]!);
};
// An OCR censor tick ("120 +110 98") is a "+" right after a count, under an at-risk label.
// opus r10: and the count before it and the counts after it never go up
// ("120 +110 98 80"), so a contact line under a KM table ("MA 02215 +1 617
// 632 3000", "Room 4 +44 20 7352 8171") is still a phone.
const riskTick = (s: string, i: number) => {
  if (!/\d[ \t]$/.test(s.slice(Math.max(0, i - 2), i))) return false;
  if (!s.slice(0, i).split('\n').slice(-8).some((l) => AT_RISK_LABEL.test(l))) return false;
  const ls = s.lastIndexOf('\n', i - 1) + 1;
  const le = s.indexOf('\n', i) < 0 ? s.length : s.indexOf('\n', i);
  const prev = /(\d+)[ \t]+$/.exec(s.slice(ls, i))?.[1];
  const tail = s.slice(i, le).replace(/\([^)]*\)?/g, ' ').match(/\d+/g) ?? [];
  const seq = [prev, ...tail].map(Number);
  return seq.length >= 3 && seq.every((v, k) => k === 0 || v <= seq[k - 1]!);
};
const isRiskLabel = (line: string) => line.trim().length > 0 && line.trim().length <= 30 && !/\d{2}/.test(line) && !PHONE_WORD.test(line);
function atRisk(s: string, i: number): boolean {
  // A phone word just before the number wins over the at-risk label on its line
  // ("Number at risk  Tel. +1 415 555 0123"; Opus r7).
  if (/\b(?:tel|t[ée]l|phone|fax|mobile|mob|cell|contact|office|direct(?:\s+line)?|ph)\b[\s.:]*$/i.test(s.slice(Math.max(0, i - 16), i))) return false;
  // A one-letter label (T:, P:, M:) is also an arm label: it wins only over a dialled form (Opus r8).
  if (/\b[tpm]\b[\s.:]*$/i.test(s.slice(Math.max(0, i - 16), i)) && /^\s*(?:\+|\(|0\d)/.test(s.slice(i))) return false;
  const lines = s.slice(0, i).split('\n');
  const end = s.indexOf('\n', i);
  lines[lines.length - 1] += s.slice(i, end < 0 ? s.length : end);
  let k = lines.length - 1;
  if (AT_RISK_LABEL.test(lines[k]!)) return true;
  // A line that opens with an international prefix is a phone, not a row (Opus r8).
  // A "+"-led line has no label, so no leading number may belong to one: its
  // counts never go up ("+118 100 80 60 45" is a row; "+33 1 44 32 10 00" is not; Opus r9).
  if (!isRiskRow(lines[k]!) || (/^\s*\+\d/.test(lines[k]!) && !nonRising(lines[k]!))) return false;
  for (k -= 1; k >= 0; k--) {
    if (AT_RISK_LABEL.test(lines[k]!)) return true;
    if (!isRiskRow(lines[k]!) && !isRiskLabel(lines[k]!)) return false;
  }
  return false;
}

export function redactContacts(text: string): string {
  let t = text.replace(EMAIL, '[email]').replace(EMAIL_TAIL, '$1[email]');
  // After "Office", "Contact" or "Direct" (words that also label data rows)
  // the run must have a phone shape (Opus r7: "Direct: 45 46 47 48 49 50 51").
  const dataCue = (s: string, i: number) => /\b(?:office|contact|direct(?:\s+line)?)[ \t]*[.:][ \t]*\n?[ \t]*$/i.test(s.slice(Math.max(0, i - 24), i));
  t = t.replace(PHONE_CUED, (m, i: number, s: string) => (digits(m) >= 7 && !/\d\.\d+\s*\)/.test(m) && (!dataCue(s, i) || phoneShape(m)) && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_WEAK, (m, i: number, s: string) => (digits(m) >= 7 && digits(m) <= 15 && phoneShape(m) && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_CUED_BARE, (m, i: number, s: string) => (digits(m) >= 7 && digits(m) <= 15 && phoneShape(m) && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_NANP, (m, i: number, s: string) => (atRisk(s, i) ? m : '[phone]'));
  t = t.replace(PHONE_INTL, (m, i: number, s: string) => (digits(m) >= 10 && digits(m) <= 15 && !riskTick(s, i) && !atRisk(s, i) ? '[phone]' : m));
  return t;
}
