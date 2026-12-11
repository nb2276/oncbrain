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
// A line that mentions "at risk" is never touched (KM tables, where OCR reads
// a censor tick as "+"). Reviews: Codex r4, Opus r4.
// OCR can put spaces around the "@" ("j.smith @ mskcc.org").
const EMAIL = /[A-Za-z0-9._%+-]+[ \t]?@[ \t]?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// OCR can split an address across a line ("wangweis\n@sysucc.org.cn").
const EMAIL_TAIL = /(^|\s)@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/gm;
// Cue words. The plain ones need a ":" or "." after them; "ph", "cell" and
// "mob" need a ":" ("pH 7.35", "CD4 cell 350" are lab values). After a cue
// with its separator, the whole phone-shaped run is taken, so a run with few
// separators ("Tel: 13812345678", "Tel: 020-87343088") is redacted in full
// (Opus r5).
const STRONG = 'tel(?:ephone)?|t[ée]l|phone(?:[ \\t]*(?:no\\.?|number))?|fax|mobile|cell[ \\t]*phone';
const PHONE_CUED = new RegExp(
  `(?<=\\b(?:(?:${STRONG})[ \\t]*[.:]|(?:ph|cell|mob)[ \\t]*:)[ \\t]*\\n?[ \\t]*)\\+?\\(?\\d[\\d \\t().\\-–]{5,}\\d`,
  'gi',
);
// A cue with no separator ("Telephone 020 8734 3088") takes only a plain run
// of digits, spaces and dashes: a table row labelled "Telephone 45 (32.1)" is
// data (Opus r5).
const PHONE_CUED_BARE = new RegExp(`(?<=\\b(?:${STRONG})(?:[ \\t]+|[ \\t]*\\n[ \\t]*))\\+?\\d[\\d \\t\\-–]{5,}\\d(?![\\d.(])`, 'gi');
const PHONE_NANP = /(?<![\d.])(?:\(\d{3}\)[ \t]?|\d{3}[.\-–])\d{3}[.\-–]\d{4}(?!\d)/g;
const PHONE_INTL = /(?<![\w.+])\+\d{1,3}(?:[ \t.\-–]?\(?\d{1,4}\)?){1,6}/g;

function lineAt(s: string, i: number): string {
  const a = s.lastIndexOf('\n', i - 1) + 1;
  const b = s.indexOf('\n', i);
  return s.slice(a, b < 0 ? s.length : b);
}
const digits = (m: string) => m.replace(/\D/g, '').length;
// The "at risk" label may be several rows above (a 3-row KM table): look back
// to the previous blank line (Opus r5).
const atRisk = (s: string, i: number) => {
  const block = s.lastIndexOf('\n\n', i);
  return /at\s*risk/i.test(s.slice(block < 0 ? 0 : block, i) + lineAt(s, i));
};

export function redactContacts(text: string): string {
  let t = text.replace(EMAIL, '[email]').replace(EMAIL_TAIL, '$1[email]');
  t = t.replace(PHONE_CUED, (m, i: number, s: string) => (digits(m) >= 7 && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_CUED_BARE, (m, i: number, s: string) => (digits(m) >= 7 && digits(m) <= 15 && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_NANP, (m, i: number, s: string) => (atRisk(s, i) ? m : '[phone]'));
  t = t.replace(PHONE_INTL, (m, i: number, s: string) => (digits(m) >= 10 && digits(m) <= 15 && !atRisk(s, i) ? '[phone]' : m));
  return t;
}
