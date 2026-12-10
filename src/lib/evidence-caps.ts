// v0.66: deterministic limits on two model judgements the card shows first.
//
// 1. The methodology tag ("Phase 3 RCT") is a design claim. It must be printed
//    by a paper or a slide; a poster's own words only earn "per the post"
//    (Fable + Opus method reviews, 2026-12-09: the type label came from the
//    poster on post-only cards).
// 2. The verdict becomes the card's top label. It is capped by the evidence:
//    "practice-changing" needs a randomised phase 3 trial or a meta-analysis;
//    a study seen only through posts or a news article is capped at
//    early-signal until the paper or abstract arrives (the preprint rule,
//    extended). The model's prompt once said a tweet reading
//    "practice-changing" IS that verdict; that rule is gone.

import type { MethodologyTag } from './tags.ts';
import { isSecondHand, type SourceBasis } from './source-basis.ts';

type Soc = 'practice-changing' | 'challenges-soc' | 'confirmatory' | 'early-signal' | 'methodologically-limited' | 'consensus' | 'unclear';

const EVIDENCE: Record<MethodologyTag, RegExp> = {
  // Slide OCR reads "III" as "Ill" or "lll" (Wait or Treat).
  'phase-3-rct': /\bphase[\s-]*(?:3|iii|ill|lll|iil|lil)\b/i,
  'phase-2-trial': /\bphase[\s-]*(?:2|ii)\b/i,
  'phase-1': /\bphase[\s-]*(?:1|i)\b|\bdose[- ]escalation\b/i,
  'meta-analysis': /(?<!without\s(?:a\s)?)\bmeta-?analys[ie]s\b|\bpooled analys[ie]s\b|\bindividual (?:patient|participant)[- ]data\b/i,
  'consensus-guideline': /\bguideline|\bconsensus\b|\bdelphi\b|\brecommendations?\b|\bpractice parameter\b/i,
  retrospective: /\bretrospective|\bchart review\b/i,
  'real-world-evidence': /\breal[- ]world\b|\bregistry\b|\bclaims\b|\bdatabase\b|\bSEER\b|\bNCDB\b|\bpopulation[- ]based\b/i,
};
const RANDOM = /\brandomi[sz](?:ed|ation)\b|\brandomly assigned\b|\brandom assignment\b|\bRCT\b/i;

export type MethodologyCheck = { methodology: MethodologyTag | null; perPost: boolean; note: string | null };

/**
 * Keep the tag only when the evidence prints it. `evidence` is paper text and
 * slide/figure OCR; `postText` is what posters typed. A phase 3 RCT also needs
 * "randomised" in the same channel.
 */
export function checkMethodology(tag: MethodologyTag | null | undefined, evidence: string, postText: string): MethodologyCheck {
  if (!tag) return { methodology: null, perPost: false, note: null };
  const re = EVIDENCE[tag];
  if (!re) return { methodology: tag, perPost: false, note: null };
  // The statement must be about THIS report: a design phrase right after
  // "prior", "unlike", "compared with" ... describes another trial (Codex
  // method review 5). Only the 50 characters before the phrase count, so a
  // slide line "No prior brain radiotherapy" elsewhere does not (Fable r2).
  const OTHER_NEAR = /\b(?:prior|previous|earlier|unlike|in\s+contrast\s+to|compared\s+with|other|ongoing|future|planned|reference)\b[^.;\n]{0,50}$/i;
  // Soft PDF line breaks join first ("randomized,\nphase 3 trial").
  const flat = (t: string) => t.replace(/([^\n])\n(?!\n)/g, '$1 ');
  const ok = (t: string) => {
    const f = flat(t);
    for (const m of f.matchAll(new RegExp(re.source, 'gi'))) {
      if (OTHER_NEAR.test(f.slice(Math.max(0, m.index! - 60), m.index!))) continue;
      if (tag !== 'phase-3-rct') return true;
      // "Randomised" within the neighbouring 300 characters, or in the title.
      if (RANDOM.test(f.slice(Math.max(0, m.index! - 300), m.index! + 300)) || /^title:.*\brandomi[sz]ed\b/im.test(t)) return true;
    }
    return false;
  };
  if (ok(evidence)) return { methodology: tag, perPost: false, note: null };
  if (ok(postText)) return { methodology: tag, perPost: true, note: `methodology ${tag} is printed only in post text: shown "per the post"` };
  return { methodology: null, perPost: false, note: `methodology ${tag} withheld: no source prints it` };
}

const STRONG = new Set<Soc>(['practice-changing', 'challenges-soc', 'confirmatory']);

export type VerdictCap = { soc: Soc; rationale: string } | null;

/**
 * The cap, or null when the verdict stands. Rationales are short, plain and
 * free of em dashes (VOICE.md).
 */
export function capVerdict(soc: Soc | null | undefined, methodology: MethodologyTag | null | undefined, basis: SourceBasis | null | undefined): VerdictCap {
  if (!soc) return null;
  if (isSecondHand(basis) && STRONG.has(soc)) {
    const where =
      basis === 'news' ? 'a news article' : basis === 'post_slides' ? 'an X post with slides' : basis === 'post' ? 'an X post' : 'a title-only record';
    return { soc: 'early-signal', rationale: `Seen only in ${where}; verdict capped until the paper or abstract is available.` };
  }
  if (soc === 'practice-changing' && methodology !== 'phase-3-rct' && methodology !== 'meta-analysis') {
    return {
      soc: methodology === 'phase-2-trial' ? 'challenges-soc' : 'early-signal',
      rationale: methodology === 'phase-2-trial'
        ? 'A phase 2 trial cannot change practice alone; verdict capped at challenges standard of care.'
        : 'Not a randomised phase 3 trial or meta-analysis; verdict capped at early signal.',
    };
  }
  if (soc === 'challenges-soc' && (methodology === 'retrospective' || methodology === 'real-world-evidence' || methodology === 'phase-1' || !methodology)) {
    return { soc: 'early-signal', rationale: 'Not a prospective comparative trial; verdict capped at early signal.' };
  }
  return null;
}

/** A news article's text is a journalist's account: its design words are attributed, like a post's. */
export function isNewsText(t: string): boolean {
  return /^Source basis: News article$/m.test(t);
}
