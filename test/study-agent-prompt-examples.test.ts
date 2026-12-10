// The two worked examples in the Phase 2 prompt are run through the real
// parser and gates. The prompt they replaced carried one example stitched from
// four trials (a mCRPC result under an RCC verdict, phase-2 beside "Phase 3
// RCT", HR 0.62 for both PFS and OS), and the model learned that fields need
// not agree. An example the gate would cut teaches the same thing, so each
// example must pass with nothing withheld, against its own source text.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  parseStudyAgentResponse,
  sourceNumberCheck,
  validateCardBrief,
  validateDesignBrief,
  validatePrimaryEndpoint,
  type DigestInputTweet,
} from '../src/lib/llm-pipeline.ts';
import { capVerdict, checkMethodology } from '../src/lib/evidence-caps.ts';
import { gateStudyProse, type ProseStudy } from '../src/lib/prose-gate.ts';
import { postBasis, studyBasis, type SourceBasis } from '../src/lib/source-basis.ts';
import { primaryEndpointMismatch, stripUngroundedPrimaryClaims } from '../src/lib/primary-claim.ts';

const PROMPT = readFileSync(resolve(process.cwd(), 'prompts/digest-v5-study-agent.txt'), 'utf8');
const A = /EXAMPLE A:[\s\S]*?```text\n([\s\S]*?)\n```\s*\n```json\n([\s\S]*?)\n```/.exec(PROMPT);
const B = /EXAMPLE B:[\s\S]*?```json\n([\s\S]*?)\n```\s*\n```json\n([\s\S]*?)\n```/.exec(PROMPT);

type Case = { name: string; raw: string; tweets: DigestInputTweet[]; basis: SourceBasis; chart: string };

function cases(): Case[] {
  if (!A || !B) throw new Error('the prompt examples were not found');
  const post = JSON.parse(B[1]!) as { author: string; text: string; note: string | null; images: Array<{ url: string; ocr_text: string }> };
  return [
    {
      name: 'A (full paper)',
      raw: A[2]!,
      tweets: [{ id: 1_000_000_001, author: null, text: A[1]!, note: null, image_urls: [], image_ocr_texts: [], basis: 'full_text' }],
      basis: 'full_text',
      chart: 'ratio_forest',
    },
    {
      name: 'B (X post with a slide)',
      raw: B[2]!,
      tweets: [{ id: 1, author: post.author, text: post.text, note: post.note, image_urls: post.images.map((i) => i.url), image_ocr_texts: post.images.map((i) => i.ocr_text) }],
      basis: 'post_slides',
      chart: 'arm_bars',
    },
  ];
}

describe('Phase 2 prompt examples agree with their own sources', () => {
  for (const c of cases()) {
    it(`example ${c.name} passes every gate with nothing withheld`, () => {
      const written = JSON.parse(c.raw) as Record<string, any>;
      const cluster = { slug: 'example', name: 'EXAMPLE', disease_site: 'other', tweet_ids: c.tweets.map((t) => t.id), content_type: 'study_report' as const };
      let study = parseStudyAgentResponse(c.raw, cluster as Parameters<typeof parseStudyAgentResponse>[1]);

      // The parser keeps everything the example wrote.
      const cb = study.card_brief!;
      for (const k of ['label_reason', 'topic_subject', 'question', 'follow_up', 'share_line', 'primary', 'safety'] as const) {
        expect(Boolean(cb[k]), `card_brief.${k}`).toBe(Boolean(written.card_brief[k]));
      }
      for (const k of ['fits', 'not_for', 'not_yet'] as const) expect(cb[k]).toHaveLength(written.card_brief[k].length);
      for (const k of ['more', 'sure', 'compare', 'methods'] as const) expect(cb.folds[k]).toHaveLength(written.card_brief.folds[k].length);
      expect(cb.chart.kind).toBe(c.chart);
      expect(study.design_brief?.arms).toHaveLength(written.design_brief.arms.length);
      expect(study.primary_endpoint).toBeTruthy();
      expect(study.consort).toBeTruthy();

      // Basis, design tag and verdict cap, as buildDigest applies them.
      const basis = studyBasis(c.tweets.map((t) => t.basis ?? postBasis((t.image_urls ?? []).length)));
      expect(basis).toBe(c.basis);
      study.source_basis = basis;
      const isDoc = (t: DigestInputTweet) => /^\[(?:PAPER|SLIDE)/.test(t.text);
      const evidence = c.tweets.map((t) => (isDoc(t) ? t.text : (t.image_ocr_texts ?? []).join('\n'))).join('\n');
      const postText = c.tweets.filter((t) => !isDoc(t)).map((t) => t.text).join('\n');
      const mc = checkMethodology(study.methodology ?? null, evidence, postText);
      expect(mc).toEqual({ methodology: written.methodology, perPost: false, note: null });
      expect(capVerdict(study.verdict?.soc_implication, mc.methodology, basis)).toBeNull();

      // The card head: no item, arm, chart or line withheld.
      const notes: string[] = [];
      study = validateDesignBrief(study, c.tweets, undefined, notes);
      study = validateCardBrief(study, c.tweets, undefined, notes);
      expect(notes).toEqual([]);
      expect(study.arms_withheld).toBeFalsy();
      expect(study.card_brief?.result_from_tldr).toBe(true);

      // The primary endpoint, the "primary" label and every prose field.
      const src = c.tweets.map((t) => [t.text, ...(t.image_ocr_texts ?? [])].join('\n')).join('\n');
      expect(validatePrimaryEndpoint(study, c.tweets).primary_endpoint).toEqual(study.primary_endpoint);
      expect(primaryEndpointMismatch(study.primary_endpoint?.name, src)).toBeNull();
      expect(stripUngroundedPrimaryClaims(structuredClone(study) as Parameters<typeof stripUngroundedPrimaryClaims>[0], src)).toEqual([]);
      const tldr = study.tldr;
      expect(gateStudyProse(study as unknown as ProseStudy, sourceNumberCheck(c.tweets))).toEqual([]);
      expect(study.tldr).toBe(tldr);
    });
  }

  it('the examples are checked against real gates: a swapped arm is refused', () => {
    const c = cases()[1]!;
    const swapped = c.raw.replace(
      '"share_line": {"text": "Intracranial PFS at 12 months was 61% with SRS + osimertinib vs 54% with osimertinib alone.',
      '"share_line": {"text": "Intracranial PFS at 12 months was 54% with SRS + osimertinib vs 61% with osimertinib alone.',
    );
    expect(swapped).not.toBe(c.raw);
    const cluster = { slug: 'example', name: 'EXAMPLE', disease_site: 'other', tweet_ids: [1], content_type: 'study_report' as const };
    let study = parseStudyAgentResponse(swapped, cluster as Parameters<typeof parseStudyAgentResponse>[1]);
    study.source_basis = 'post_slides';
    const notes: string[] = [];
    study = validateCardBrief(validateDesignBrief(study, c.tweets, undefined, notes), c.tweets, undefined, notes);
    expect(notes.join('\n')).toMatch(/share_line withheld/);
  });
});
