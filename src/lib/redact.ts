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
const EMAIL = /[A-Za-z0-9._%+-]+[ \t]{0,3}@[ \t]{0,3}[A-Za-z0-9-]+(?:[ \t]?\.[A-Za-z0-9-]+)*[ \t]?\.[A-Za-z]{2,}\b/g;
// OCR can split an address across a line ("wangweis\n@sysucc.org.cn").
const EMAIL_TAIL = /(^|\s)@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/gm;
// Strong cue words need a ":" or "." after them; then the whole phone-shaped
// run is taken ("Tel: 13812345678", "Tel: 020-87343088"), unless it holds a
// decimal in brackets, which is a table value ("Telephone: 81 (57.9)").
// Weak cues ("ph", "cell", "mob", "p", "m") need a ":" and take only a plain
// run of digits, spaces and dashes, so "pH: 7.32 (7.28-7.36)" and "CD8+ T
// cell: 245 (180-310)" stay (Opus r5, r6).
const STRONG = 'tel(?:ephone)?|t[ée]l|phone(?:[ \\t]*(?:no\\.?|number))?|fax|mobile|cell[ \\t]*phone|office|contact|direct(?:[ \\t]+line)?';
const PHONE_CUED = new RegExp(`(?<=\\b(?:${STRONG})[ \\t]*[.:][ \\t]*\\n?[ \\t]*)\\+?\\(?\\d[\\d \\t().\\-–]{5,}\\d`, 'gi');
const PHONE_WEAK = /(?<=\b(?:ph|cell|mob|p|m)[ \t]*:[ \t]*)\+?(?:\(\d{2,4}\)[ \t]?)?\d[\d \t\-–]{5,}\d(?![\d(]|\.\d)/gi;
// A cue with no separator ("Telephone 020 8734 3088", "Direct line 0412 345
// 678") takes only a plain run: a table row labelled "Telephone 45 (32.1)" is data.
const PHONE_CUED_BARE = new RegExp(`(?<=\\b(?:${STRONG})(?:[ \\t]+|[ \\t]*\\n[ \\t]*))\\+?\\d[\\d \\t\\-–]{5,}\\d(?![\\d(]|\\.\\d)`, 'gi');
const PHONE_NANP = /(?<![\d.])(?:\(\d{3}\)[ \t]?|\d{3}[.\-–])\d{3}[.\-– ]\d{4}(?!\d)/g;
const PHONE_INTL = /(?<![\w.+])\+\d{1,3}(?:[ \t.\-–]?\(?\d{1,4}\)?){1,6}/g;

const digits = (m: string) => m.replace(/\D/g, '').length;
// Number-at-risk rows under a KM plot (OCR reads a censor tick as "+"). The
// label is "Number at risk", "No. at risk", "Patients at risk" or a bare "At
// risk" line; the rows are an optional arm label then numbers. The value's
// line counts when it is such a row and the at-risk label sits directly above
// a run of such rows (Opus r6: a blank-line lookback covered a whole slide,
// and "that risk" matched).
const AT_RISK_LABEL = /\b(?:number|no\.?|n|patients?|pts)\s*(?:at|@)\s*risk\b|^\s*at\s+risk\b/i;
// A row: an optional label with no phone word, then 3 or more numbers.
const RISK_ROW = /^([^\d\n]{0,30}?)\+?\d+(?:[.,]\d+)?(?:\s+\+?\d+(?:[.,]\d+)?(?:\s*\([^)]*\))?){2,}\s*$/;
const PHONE_WORD = /\b(?:tel|t[ée]l|phone|fax|mobile|mob|cell|contact|office|direct|ph|p|m)\b/i;
const isRiskRow = (line: string) => {
  const m = RISK_ROW.exec(line.trim());
  return Boolean(m) && !PHONE_WORD.test(m![1]!);
};
function atRisk(s: string, i: number): boolean {
  const lines = s.slice(0, i).split('\n');
  const end = s.indexOf('\n', i);
  lines[lines.length - 1] += s.slice(i, end < 0 ? s.length : end);
  let k = lines.length - 1;
  if (AT_RISK_LABEL.test(lines[k]!)) return true;
  if (!isRiskRow(lines[k]!)) return false;
  for (k -= 1; k >= 0; k--) {
    if (AT_RISK_LABEL.test(lines[k]!)) return true;
    if (!isRiskRow(lines[k]!)) return false;
  }
  return false;
}

export function redactContacts(text: string): string {
  let t = text.replace(EMAIL, '[email]').replace(EMAIL_TAIL, '$1[email]');
  t = t.replace(PHONE_CUED, (m, i: number, s: string) => (digits(m) >= 7 && !/\d\.\d+\s*\)/.test(m) && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_WEAK, (m, i: number, s: string) => (digits(m) >= 7 && digits(m) <= 15 && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_CUED_BARE, (m, i: number, s: string) => (digits(m) >= 7 && digits(m) <= 15 && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_NANP, (m, i: number, s: string) => (atRisk(s, i) ? m : '[phone]'));
  t = t.replace(PHONE_INTL, (m, i: number, s: string) => (digits(m) >= 10 && digits(m) <= 15 && !atRisk(s, i) ? '[phone]' : m));
  return t;
}
