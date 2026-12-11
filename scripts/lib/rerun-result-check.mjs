// Hold a rebuilt date when a card lost its result (Fable r3 B3): a TL;DR that
// says the result was withheld, or a question-first card with no Result line,
// where the live card's TL;DR printed a number. Prints one line per card and
// exits 1 when any card lost its result. Usage: node rerun-result-check.mjs <old.json> <new.json>
import { readFileSync } from 'node:fs';
const studies = (p) => {
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'));
    return (j.digest ?? j).sites.flatMap((s) => s.studies);
  } catch {
    return [];
  }
};
const [oldPath, newPath] = process.argv.slice(2);
const oldStudies = studies(oldPath);
const bySlug = new Map(oldStudies.map((s) => [s.slug, s]));
const byName = new Map(oldStudies.map((s) => [String(s.name ?? '').toLowerCase(), s]));
// A live card "had a result" when it had a Result line, or (an older card with
// no card_brief) a TL;DR with a number. A live card with neither (a review
// with no Result line) cannot lose one (Opus r6: unchanged dates were held).
const hadResult = (p) => Boolean(p && (p.card_brief ? p.card_brief.share_line : /\d/.test(p.tldr ?? '') && !/withheld/i.test(p.tldr ?? '')));
let lost = 0;
for (const s of studies(newPath)) {
  if (s.content_type === 'presentation') continue;
  const withheld = /result withheld|withheld, it could not be checked/i.test(s.tldr ?? '');
  const noResult = Boolean(s.card_brief) && !s.card_brief.share_line;
  if (!withheld && !noResult) continue;
  // Matched by slug, else by name (a rebuilt card can get a new slug).
  const prev = bySlug.get(s.slug) ?? byName.get(String(s.name ?? '').toLowerCase());
  // A withheld TL;DR is held even with no match: the slug and name may both change (Opus r7).
  if (hadResult(prev) || (withheld && !prev)) {
    console.log(`${s.slug}: ${withheld ? 'TL;DR says the result was withheld' : 'no Result line'}; live TL;DR: ${String(prev?.tldr ?? '(no matching live card)').slice(0, 80)}`);
    lost++;
  }
}
process.exit(lost > 0 ? 1 : 0);
