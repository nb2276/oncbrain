// Contact details printed on a speaker's slide (an email, a phone number)
// are public on the slide but are not ours to republish. Slide OCR text is
// redacted before it is written to any artifact, API file or note.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// OCR can split an address across a line ("wangweis\n@sysucc.org.cn").
const EMAIL_TAIL = /(^|\s)@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/gm;
// A phone number needs a cue ("Tel", "Phone", "Fax") or a leading "+country
// code", and stays on one line: at-risk counts in a table ("591\n452\n354")
// and confidence intervals are research data (Codex v0.66 r4).
const PHONE_CUED = /(?<=\b(?:tel|phone|ph|fax|mobile|cell)\.?:?[ \t]{0,3})\+?\(?\d[\d \t().-]{6,}\d/gi;
const PHONE_INTL = /(?<![\w.])\+\d{1,3}[ \t.-]\(?\d{1,4}\)?(?:[ \t.-]\d{2,4}){2,4}(?!\w|\.\d)/g;

export function redactContacts(text: string): string {
  return text.replace(EMAIL, '[email]').replace(EMAIL_TAIL, '$1[email]').replace(PHONE_CUED, '[phone]').replace(PHONE_INTL, '[phone]');
}
