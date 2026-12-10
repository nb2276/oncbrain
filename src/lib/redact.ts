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
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// OCR can split an address across a line ("wangweis\n@sysucc.org.cn").
const EMAIL_TAIL = /(^|\s)@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/gm;
const PHONE_CUED =
  /(?<=\b(?:tel(?:ephone)?|t[ée]l|phone(?:[ \t]*(?:no\.?|number))?|fax|mobile|cell[ \t]*phone)[ \t]*[.:]?[ \t]*\n?[ \t]*)\+?\(?\d{1,4}\)?(?:[ \t.\-–]{1,2}\(?\d{1,4}\)?){1,6}/gi;
const PHONE_NANP = /(?<![\d.])(?:\(\d{3}\)[ \t]?|\d{3}[.\-–])\d{3}[.\-–]\d{4}(?!\d)/g;
const PHONE_INTL = /(?<![\w.+])\+\d{1,3}(?:[ \t.\-–]?\(?\d{1,4}\)?){1,6}/g;

function lineAt(s: string, i: number): string {
  const a = s.lastIndexOf('\n', i - 1) + 1;
  const b = s.indexOf('\n', i);
  return s.slice(a, b < 0 ? s.length : b);
}
const digits = (m: string) => m.replace(/\D/g, '').length;
const atRisk = (s: string, i: number) => /at\s*risk/i.test(lineAt(s, i)) || /at\s*risk/i.test(lineAt(s, Math.max(0, s.lastIndexOf('\n', i - 1))));

export function redactContacts(text: string): string {
  let t = text.replace(EMAIL, '[email]').replace(EMAIL_TAIL, '$1[email]');
  t = t.replace(PHONE_CUED, (m, i: number, s: string) => (digits(m) >= 7 && digits(m) <= 15 && !atRisk(s, i) ? '[phone]' : m));
  t = t.replace(PHONE_NANP, (m, i: number, s: string) => (atRisk(s, i) ? m : '[phone]'));
  t = t.replace(PHONE_INTL, (m, i: number, s: string) => (digits(m) >= 10 && digits(m) <= 15 && !atRisk(s, i) ? '[phone]' : m));
  return t;
}
