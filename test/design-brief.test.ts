// v0.64: the trial question at the top of the card (arms compared + size).
//
// The study type on the card's Design row comes from the closed `methodology`
// enum. The model's free text is limited to what a deterministic check can
// verify: `size` holds numbers and counting words only, and an arm holds no
// design word (placebo / sham only when the source assigns pts to it). Five
// review rounds broke every attempt to ground free design words in text; the
// shapes they found are kept below as cases the new rule cannot fail.

import { describe, it, expect } from 'vitest';
import {
  parseDesignBrief,
  groundDesignBrief,
  unexpectedSizeWord,
  unlicensedArmWord,
  armsLabel,
  designRowText,
} from '../src/lib/design-brief.ts';
import { validateDesignBrief, type DigestStudy, type DigestInputTweet } from '../src/lib/llm-pipeline.ts';
import { stripUngroundedPrimaryClaims } from '../src/lib/primary-claim.ts';
import { withholdUngroundedComparators } from '../src/lib/comparator-grounding.ts';
import { applyOverrides } from '../src/lib/digest-overrides.ts';

/** A number check over a fixed source string: every digit run must appear in it. */
function checkAgainst(source: string): (text: string) => string | null {
  const tokens = new Set(source.match(/\d+\.\d+|\d+/g) ?? []);
  return (text) => (text.match(/\d+\.\d+|\d+/g) ?? []).find((t) => !tokens.has(t)) ?? null;
}

const PACE_SOURCE =
  'Randomisation and masking. Neither participants nor clinicians were masked to allocation. ' +
  'Phase 3, open-label, randomised trial at 47 hospitals. 1166 participants were randomly assigned ' +
  '(583 per group) to prostate SBRT 36.25 Gy in 5 fractions or prostate and pelvic node SBRT ' +
  '(36.25 Gy to the prostate and 25 Gy to the pelvic nodes in 5 fractions). Median follow-up 13.8 months.';

const PACE_BRIEF = {
  size: 'N=1166, 47 hospitals',
  arms: ['Prostate SBRT 36.25 Gy/5 fx + pelvic nodes 25 Gy/5 fx', 'Prostate SBRT 36.25 Gy/5 fx alone'],
};

describe('parseDesignBrief', () => {
  it('keeps a size line and its arms, trimmed', () => {
    expect(parseDesignBrief({ size: ' N=1166, 47 hospitals ', arms: PACE_BRIEF.arms })).toEqual(PACE_BRIEF);
  });

  it('is null when the model gives neither field', () => {
    expect(parseDesignBrief(null)).toBeNull();
    expect(parseDesignBrief('N=1166')).toBeNull();
    expect(parseDesignBrief({ size: '  ', arms: [] })).toBeNull();
    expect(parseDesignBrief([])).toBeNull();
  });

  it('ignores a free design line from an older prompt', () => {
    expect(parseDesignBrief({ design: 'Phase 3 RCT', arms: [] })).toBeNull();
  });

  it('drops every arm when one is a pasted sentence, a non-string, or there are too many', () => {
    const long = 'x'.repeat(200);
    expect(parseDesignBrief({ size: 'N=40', arms: ['A', long] })).toEqual({ size: 'N=40', arms: [] });
    expect(parseDesignBrief({ size: 'N=40', arms: ['A', 7] })).toEqual({ size: 'N=40', arms: [] });
    expect(parseDesignBrief({ size: 'N=40', arms: ['A', 'B', 'C', 'D', 'E'] })).toEqual({ size: 'N=40', arms: [] });
    expect(parseDesignBrief({ arms: ['A', long] })).toBeNull();
  });

  it('de-duplicates a repeated arm', () => {
    expect(parseDesignBrief({ arms: ['SBRT', 'sbrt', 'Surgery'] })?.arms).toEqual(['SBRT', 'Surgery']);
  });
});

describe('unexpectedSizeWord: the size line holds counts only', () => {
  it('accepts counts of pts, sites, series, experts and follow-up', () => {
    for (const s of [
      'N=1166, 47 hospitals',
      '24 pts, 1 centre',
      '13 papers, 282 lesions',
      '35 experts, 3 rounds',
      '721 tumors (642 pts), 13 series',
      'N=145, median follow-up 55 months',
      '4,821 pts in 25 cohorts',
      '1,578 patients, thirty-four studies',
      'More than 300 cases in 8 publications',
      '51 reports, 9,828 patients, 13,913 targets',
    ]) {
      expect(unexpectedSizeWord(s), s).toBeNull();
    }
  });

  it('rejects any design word, adjective or result, whatever the source says', () => {
    for (const [s, w] of [
      ['Phase 3 RCT, N=1166', 'phase'],
      ['Randomised, N=212', 'randomised'],
      ['N=1166, open-label', 'open-label'],
      ['Double-blind, N=80', 'double-blind'],
      ['Prospective cohort of 40 pts', 'prospective'],
      ['Multicentre, 47 hospitals', 'multicentre'],
      ['N=40, OS 56.2%', 'os'],
      ['Ph 3, N=40', 'ph'],
    ] as const) {
      expect(unexpectedSizeWord(s), s).toBe(w);
    }
  });
});

describe('unlicensedArmWord: an arm carries treatment, not design', () => {
  it('passes plain treatment arms', () => {
    expect(unlicensedArmWord('Prostate SBRT 36.25 Gy/5 fx alone', '')).toBeNull();
    expect(unlicensedArmWord('Postop CRT', '')).toBeNull();
    expect(unlicensedArmWord('Observation', '')).toBeNull();
  });

  it('rejects design words in an arm', () => {
    expect(unlicensedArmWord('Randomised to SBRT', '')).toBe('randomis');
    expect(unlicensedArmWord('Phase 2 cohort A', '')).toBe('phase');
    expect(unlicensedArmWord('Double-blind enzalutamide', '')).toBe('blind');
    expect(unlicensedArmWord('Matched controls', '')).toBe('matched');
  });

  it('allows placebo or sham only when the source assigns pts to it', () => {
    const assigned = 'Patients were randomly assigned to enzalutamide plus ADT or placebo plus ADT.';
    expect(unlicensedArmWord('Placebo + ADT', assigned)).toBeNull();
    expect(unlicensedArmWord('Placebo + ADT', 'No placebo was used; all patients received enzalutamide.')).toBe('placebo');
    expect(unlicensedArmWord('Placebo + ADT', 'Patients received enzalutamide plus ADT. Treatment was not compared with placebo.')).toBe('placebo');
    expect(unlicensedArmWord('Sham RT', 'Sham irradiation was not performed.')).toBe('sham');
    expect(unlicensedArmWord('Sham RT', 'Patients received RT or sham irradiation.')).toBeNull();
  });
});

describe('designRowText: study-type tag + size', () => {
  it('joins the tag label and the size', () => {
    expect(designRowText('phase-3-rct', 'N=1166, 47 hospitals')).toBe('Phase 3 RCT · N=1166, 47 hospitals');
    expect(designRowText('retrospective', null)).toBe('Retrospective');
    expect(designRowText(null, 'N=40')).toBe('N=40');
    expect(designRowText(null, null)).toBeNull();
    expect(designRowText('not-a-tag', null)).toBeNull();
  });
});

describe('groundDesignBrief', () => {
  it('keeps a brief whose words and numbers pass', () => {
    const out = groundDesignBrief(PACE_BRIEF, checkAgainst(PACE_SOURCE), PACE_SOURCE);
    expect(out.brief).toEqual(PACE_BRIEF);
    expect(out.notes).toEqual([]);
  });

  it('withholds EVERY arm when one arm carries an unsourced dose', () => {
    const bad = { ...PACE_BRIEF, arms: [PACE_BRIEF.arms[0]!, 'Prostate SBRT 40 Gy/5 fx alone'] };
    const out = groundDesignBrief(bad, checkAgainst(PACE_SOURCE), PACE_SOURCE);
    // half a comparison would read as a single-arm study
    expect(out.brief).toEqual({ size: PACE_BRIEF.size, arms: [] });
    expect(out.notes.join(' ')).toContain('"40"');
  });

  it('withholds every arm when one carries a design word', () => {
    const out = groundDesignBrief({ size: null, arms: ['Enzalutamide + ADT', 'Placebo + ADT'] }, () => null, 'Patients were given enzalutamide.');
    expect(out.brief).toBeNull();
    expect(out.notes.join(' ')).toContain('placebo');
  });

  it('withholds the size for an unsourced number or a non-counting word, keeping the arms', () => {
    expect(groundDesignBrief({ ...PACE_BRIEF, size: 'N=1200' }, checkAgainst(PACE_SOURCE), PACE_SOURCE).brief).toEqual({
      size: null,
      arms: PACE_BRIEF.arms,
    });
    expect(groundDesignBrief({ ...PACE_BRIEF, size: 'Double-blind, N=1166' }, checkAgainst(PACE_SOURCE), PACE_SOURCE).brief).toEqual({
      size: null,
      arms: PACE_BRIEF.arms,
    });
  });

  it('checks a spelled count against the source in words or digits', () => {
    const src = 'We pooled thirty-four published studies with 1,578 patients.';
    expect(groundDesignBrief({ size: '1,578 patients, thirty-four studies', arms: [] }, checkAgainst(src), src).brief?.size).toBe('1,578 patients, thirty-four studies');
    expect(groundDesignBrief({ size: '1,578 patients, thirty-five studies', arms: [] }, checkAgainst(src), src).brief).toBeNull();
    const digits = 'We pooled 34 studies with 1578 patients.';
    expect(groundDesignBrief({ size: 'thirty-four studies', arms: [] }, checkAgainst(digits), digits).brief?.size).toBe('thirty-four studies');
  });

  it('is null when nothing survives, and passes null through', () => {
    const out = groundDesignBrief({ size: 'N=99', arms: ['Arm 99'] }, checkAgainst('no numbers here'), 'no numbers here');
    expect(out.brief).toBeNull();
    expect(out.notes).toHaveLength(2);
    expect(groundDesignBrief(null, () => null, '')).toEqual({ brief: null, notes: [] });
  });
});

describe('armsLabel', () => {
  it('names a comparison, a single arm, a review topic, and nothing', () => {
    expect(armsLabel({ size: null, arms: ['A', 'B'] })).toBe('Compared');
    expect(armsLabel({ size: null, arms: ['A', 'B', 'C'] })).toBe('Compared');
    expect(armsLabel({ size: null, arms: ['A'] })).toBe('Studied');
    expect(armsLabel({ size: null, arms: ['ROADS and cavity SRS'] }, 'review')).toBe('Topic');
    expect(armsLabel({ size: null, arms: ['A', 'B'] }, 'presentation')).toBe('Topic');
    expect(armsLabel({ size: 'x', arms: [] })).toBeNull();
    expect(armsLabel(null)).toBeNull();
  });
});

describe('validateDesignBrief (pipeline wiring, real number verifier)', () => {
  const tweets: DigestInputTweet[] = [
    { id: 1, author: 'lancet', text: PACE_SOURCE, url: 'https://example.org/p' } as unknown as DigestInputTweet,
  ];
  const base = { name: 'PACE-NODES', tldr: 't', details: [], nct: null, tweet_ids: [1] } as unknown as DigestStudy;

  it('keeps a grounded brief', () => {
    const study = { ...base, design_brief: PACE_BRIEF };
    expect(validateDesignBrief(study, tweets).design_brief).toEqual(PACE_BRIEF);
  });

  it('withholds an arm dose that is not in the source', () => {
    const study = { ...base, design_brief: { size: 'N=1166', arms: ['Prostate SBRT 36.25 Gy/5 fx', 'Prostate SBRT 78 Gy/39 fx'] } };
    expect(validateDesignBrief(study, tweets).design_brief).toEqual({ size: 'N=1166', arms: [] });
  });

  it('leaves a study without the field alone', () => {
    expect(validateDesignBrief(base, tweets)).toBe(base);
  });
});

// The two build-time gates every prose surface goes through must read the card
// head too ("secured the mechanism, left the caller open").
describe('design_brief reaches the other gates and the override path', () => {
  it('the primary-label stripper cleans an arm when the sources state no primary', () => {
    const study = { name: 'X', design_brief: { size: 'N=40', arms: ['SBRT (primary endpoint OS)', 'Observation'] } };
    const changed = stripUngroundedPrimaryClaims(study, 'Patients were given SBRT or observation. OS was reported.');
    expect(changed).toContain('design_brief.arms[0]');
    expect(study.design_brief.arms[0]).not.toMatch(/primary/i);
  });

  it('the comparator gate withholds a design_brief that attaches a number to an unsourced trial', () => {
    const study = {
      name: 'X',
      design_brief: { size: 'N=40', arms: ['Lu-PSMA, as in VISION (n=831, HR 0.40)', 'Cabazitaxel'] },
    };
    const out = withholdUngroundedComparators(study, 'Patients were randomly assigned to Lu-PSMA or cabazitaxel.');
    expect(out.some((w) => w.surface === 'design_brief')).toBe(true);
    expect(study.design_brief).toBeNull();
  });

  const digest = () => ({
    top_line: 't',
    tldr: 't',
    sites: [{ disease_site: 'prostate', intro: null, open_questions: null, studies: [
      { name: 'A', slug: 'a', tldr: 't', details: [], nct: null, tweet_ids: [], design_brief: { size: 'N=10', arms: ['X', 'Y'] } },
      { name: 'B', slug: 'b', tldr: 't', details: [], nct: null, tweet_ids: [], design_brief: { size: 'N=20', arms: [] } },
      { name: 'C', slug: 'c', tldr: 't', details: [], nct: null, tweet_ids: [], design_brief: { size: 'N=30', arms: [] } },
    ] }],
    meta: { studies_analyzed: 3, dropped: [] },
  });
  type D = ReturnType<typeof digest>;
  const studiesOf = (r: { digest: unknown }) => (r.digest as unknown as D).sites[0]!.studies;

  it('an override can replace or clear it, and a malformed one is dropped', () => {
    const res = applyOverrides(digest() as never, {
      edits: {
        a: { design_brief: { size: 'N=12', arms: ['X 1 Gy', 'Y'] } },
        b: { design_brief: null },
        c: { design_brief: { size: 7 } as never },
      },
    } as never);
    const s = studiesOf(res);
    expect(s[0]!.design_brief).toEqual({ size: 'N=12', arms: ['X 1 Gy', 'Y'] });
    expect(s[1]!.design_brief).toBeNull();
    expect(s[2]!.design_brief).toEqual({ size: 'N=30', arms: [] });
  });

  it('a partial override replaces one half and keeps the other', () => {
    const res = applyOverrides(digest() as never, {
      edits: { a: { design_brief: { size: 'N=11' } as never }, b: { design_brief: { arms: ['P', 'Q'] } as never } },
    } as never);
    const s = studiesOf(res);
    expect(s[0]!.design_brief).toEqual({ size: 'N=11', arms: ['X', 'Y'] });
    expect(s[1]!.design_brief).toEqual({ size: 'N=20', arms: ['P', 'Q'] });
  });

  it('clearing both halves removes the field', () => {
    const res = applyOverrides(digest() as never, { edits: { a: { design_brief: { size: null, arms: [] } as never } } } as never);
    expect(studiesOf(res)[0]!.design_brief).toBeNull();
  });
});
