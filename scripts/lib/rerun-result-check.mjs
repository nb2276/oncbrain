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
const old = new Map(studies(oldPath).map((s) => [s.slug, s]));
let lost = 0;
for (const s of studies(newPath)) {
  if (s.content_type === 'presentation') continue;
  const withheld = /result withheld|withheld, it could not be checked/i.test(s.tldr ?? '');
  const noResult = s.card_brief && !s.card_brief.share_line;
  if (!withheld && !noResult) continue;
  const prev = old.get(s.slug);
  if (withheld || (prev && /\d/.test(prev.tldr ?? ''))) {
    console.log(`${s.slug}: ${withheld ? 'TL;DR says the result was withheld' : 'no Result line'}${prev ? `; live TL;DR: ${String(prev.tldr).slice(0, 80)}` : ''}`);
    lost++;
  }
}
process.exit(lost > 0 ? 1 : 0);
