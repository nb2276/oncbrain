// v0.50: an override must survive the study being renamed.
//
// Every override key is a slug, and a slug is derived from the name Phase 1
// writes. A rebuild renames studies, the key stops matching, and the override
// silently does nothing. That failed twice in one cycle: an EDIT no-op'd
// (v0.45.1) and three SUPPRESSions republished hidden duplicates (v0.49.0) —
// RADIOSA, EXTEND and PEACE-2 each rendered twice on the live site.
//
// The identity block records what the study WAS, so the override can be
// re-pointed. These tests are mostly about when it must REFUSE to re-point,
// because guessing wrong either deletes a card the curator wants or republishes
// one they hid, and both are silent.

import { describe, it, expect } from 'vitest';
import { applyOverrides } from '../src/lib/digest-overrides.ts';
import type { DigestOutput } from '../src/lib/llm-pipeline.ts';

const study = (slug: string, name: string, nct: string | null = null) =>
  ({ name, slug, nct, tldr: 't', details: [], tweet_ids: [] }) as never;

const digest = (...studies: unknown[]) =>
  ({
    top_line: 'x',
    tldr: 'y',
    sites: [{ disease_site: 'prostate', intro: null, studies, open_questions: null }],
    meta: { studies_analyzed: studies.length, dropped: [], ocr_available: true },
  }) as unknown as DigestOutput;

describe('override identity survives a rename', () => {
  it('re-points a suppress when the study was renamed, matching on NCT', () => {
    const d = digest(study('radiosa-mfs-posthoc', 'RADIOSA', 'NCT03940235'), study('other', 'Other'));
    const r = applyOverrides(d, {
      suppress: ['radiosa'],
      identity: { radiosa: { nct: 'NCT03940235', name: 'RADIOSA' } },
    });
    expect(r.digest.sites[0].studies).toHaveLength(1);
    expect(r.summary.suppressed).toEqual(['radiosa-mfs-posthoc']);
    expect(r.summary.suppressMissing).toEqual([]);
    expect(r.summary.resolvedRenames).toEqual(['radiosa → radiosa-mfs-posthoc']);
  });

  it('re-points on the acronym when the study carries no NCT', () => {
    // the real EXTEND case: `extend` became `extend-trial`, no NCT on either
    const d = digest(study('extend-trial', 'EXTEND'), study('keep', 'Something Else'));
    const r = applyOverrides(d, {
      suppress: ['extend'],
      identity: { extend: { nct: null, name: 'EXTEND' } },
    });
    expect(r.summary.suppressed).toEqual(['extend-trial']);
    expect(r.digest.sites[0].studies.map((s) => s.slug)).toEqual(['keep']);
  });

  it('re-points an EDIT too, which currently only warns', () => {
    const d = digest(study('peace-2', 'PEACE-2'));
    const r = applyOverrides(d, {
      edits: { 'peace2-pelvic-rt': { tldr: 'curated' } },
      identity: { 'peace2-pelvic-rt': { nct: null, name: 'PEACE 2' } },
    });
    expect(r.digest.sites[0].studies[0].tldr).toBe('curated');
    expect(r.summary.editMissing).toEqual([]);
  });

  it('REFUSES an ambiguous match rather than guessing which card to drop', () => {
    // two live studies answer to one identity; dropping either is a coin flip
    const d = digest(study('extend-trial', 'EXTEND'), study('extend-2', 'EXTEND'));
    const r = applyOverrides(d, {
      suppress: ['extend'],
      identity: { extend: { nct: null, name: 'EXTEND' } },
    });
    expect(r.digest.sites[0].studies).toHaveLength(2); // nothing dropped
    expect(r.summary.suppressMissing).toEqual(['extend']); // stays fatal upstream
    expect(r.summary.resolvedRenames).toEqual([]);
  });

  it('does not re-point when the identity matches nothing', () => {
    const d = digest(study('a', 'Trial A'));
    const r = applyOverrides(d, {
      suppress: ['gone'],
      identity: { gone: { nct: 'NCT99999999', name: 'Vanished Trial' } },
    });
    expect(r.digest.sites[0].studies).toHaveLength(1);
    expect(r.summary.suppressMissing).toEqual(['gone']);
  });

  it('never re-points a slug that still exists — an exact match always wins', () => {
    // both live; the override must hit its own target, not the identity twin
    const d = digest(study('extend', 'EXTEND'), study('extend-trial', 'EXTEND'));
    const r = applyOverrides(d, {
      suppress: ['extend'],
      identity: { extend: { nct: null, name: 'EXTEND' } },
    });
    expect(r.summary.suppressed).toEqual(['extend']);
    expect(r.digest.sites[0].studies.map((s) => s.slug)).toEqual(['extend-trial']);
  });

  it('works unchanged on a legacy sidecar with no identity block', () => {
    const d = digest(study('a', 'Trial A'), study('b', 'Trial B'));
    const r = applyOverrides(d, { suppress: ['a'] });
    expect(r.digest.sites[0].studies.map((s) => s.slug)).toEqual(['b']);
    expect(r.summary.suppressed).toEqual(['a']);
    expect(r.summary.resolvedRenames).toEqual([]);
  });
});

// Provenance identity. Trial lineage suppresses a superseded card
// automatically, and that act is what breaks the override: the card leaves the
// published artifact, so the next rebuild cannot hold its slug and renames it.
// Neither older pass can re-find it — a split trial's two cards share one
// acronym key, and abstract-era cards routinely carry no NCT. The source rows
// are what identify a card, which is the identity slug persistence already uses.
describe('override identity via provenance', () => {
  const withSources = (slug: string, name: string, ids: number[], nct: string | null = null) =>
    ({
      name,
      slug,
      nct,
      tldr: 't',
      details: [],
      tweet_ids: [],
      source_ids: ids.map((id) => ({ type: 'paper', id })),
    }) as never;

  it('re-points a suppress when name and NCT are both ambiguous', () => {
    // The real NRG-GU005 case: splitting one trial into a disease-free-survival
    // card and a quality-of-life card gives both the same studyDedupKey, and
    // neither carries an NCT. Only the source rows separate them.
    const d = digest(
      withSources('nrg-gu005-dfs', 'NRG-GU005 (disease-free survival)', [44]),
      withSources('nrg-gu005-qol', 'NRG-GU005 (quality of life)', [43]),
    );
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: {
        'nrg-gu005': {
          nct: null,
          name: 'NRG-GU005 (disease-free survival)',
          source_ids: [{ type: 'paper', id: 44 }],
        },
      },
    });
    expect(r.summary.suppressed).toEqual(['nrg-gu005-dfs']);
    expect(r.summary.resolvedRenames).toEqual(['nrg-gu005 → nrg-gu005-dfs']);
    // the quality-of-life card survives — suppressing it too would delete a
    // finding the superseding publication never reported
    expect(r.digest.sites[0].studies.map((s) => s.slug)).toEqual(['nrg-gu005-qol']);
  });

  it('REFUSES when the recorded sources match two studies', () => {
    // Genuine ambiguity is two cards with the SAME source set. (A card that
    // merely CONTAINS the recorded source is a different card under equality
    // matching — covered separately below.)
    const d = digest(
      withSources('a', 'NRG-GU005 (disease-free survival)', [44]),
      withSources('b', 'NRG-GU005 (quality of life)', [44]),
    );
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: { 'nrg-gu005': { nct: null, source_ids: [{ type: 'paper', id: 44 }] } },
    });
    expect(r.summary.suppressMissing).toEqual(['nrg-gu005']);
    expect(r.digest.sites[0].studies).toHaveLength(2);
  });

  it('REFUSES when no study carries the recorded sources', () => {
    const d = digest(withSources('a', 'Something Else', [99]));
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: { 'nrg-gu005': { nct: null, source_ids: [{ type: 'paper', id: 44 }] } },
    });
    expect(r.summary.suppressMissing).toEqual(['nrg-gu005']);
    expect(r.digest.sites[0].studies).toHaveLength(1);
  });
});

// Provenance must WIN, not merely break ties. Lineage creates two cards per
// trial and then suppresses one, which vacates a slug the sibling can take on
// the next rebuild — so a live slug is not proof of identity.
describe('override identity: provenance outranks slug and name', () => {
  const withSources = (slug: string, name: string, ids: number[], nct: string | null = null) =>
    ({
      name, slug, nct, tldr: 't', details: [], tweet_ids: [],
      source_ids: ids.map((id) => ({ type: 'paper', id })),
    }) as never;

  it('does NOT suppress a different card that inherited the recorded slug', () => {
    // `nrg-gu005` was the DFS card. It got dropped, the rebuild renamed things,
    // and the quality-of-life card took the vacated slug. Short-circuiting on
    // the live slug would hide the QoL card — a finding the superseding
    // publication never reported.
    const d = digest(
      withSources('nrg-gu005', 'NRG-GU005 (quality of life)', [43]),
      withSources('nrg-gu005-dfs', 'NRG-GU005 (disease-free survival)', [44]),
    );
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: { 'nrg-gu005': { nct: null, source_ids: [{ type: 'paper', id: 44 }] } },
    });
    expect(r.summary.suppressed).toEqual(['nrg-gu005-dfs']);
    expect(r.digest.sites[0].studies.map((s) => s.slug)).toEqual(['nrg-gu005']);
  });

  it('refuses when a unique NCT hit contradicts the recorded provenance', () => {
    const d = digest(
      withSources('a', 'TRIALX', [10], 'NCT12345678'),
      withSources('b', 'TRIALY', [44]),
    );
    const r = applyOverrides(d, {
      suppress: ['old'],
      identity: { old: { nct: 'NCT12345678', source_ids: [{ type: 'paper', id: 99 }] } },
    });
    expect(r.summary.suppressMissing).toEqual(['old']);
    expect(r.digest.sites[0].studies).toHaveLength(2);
  });

  it('survives malformed source_ids instead of throwing inside build:day', () => {
    const d = digest(withSources('a', 'TRIALX', [44]));
    expect(() =>
      applyOverrides(d, {
        suppress: ['old'],
        identity: { old: { source_ids: [null, 5, { id: 44 }] } } as never,
      }),
    ).not.toThrow();
  });
});

// Provenance must be EQUALITY, not overlap, and malformed identity must fail
// closed. Overlap let a Phase-1 merge hand the suppression a card carrying an
// unrelated second objective.
describe('override provenance is exact', () => {
  const withSources = (slug: string, name: string, ids: number[]) =>
    ({ name, slug, nct: null, tldr: 't', details: [], tweet_ids: [],
       source_ids: ids.map((id) => ({ type: 'paper', id })) }) as never;

  it('does NOT match a merged card that merely CONTAINS the recorded source', () => {
    const d = digest(withSources('merged', 'NRG-GU005', [44, 43]), withSources('keep', 'OTHER', [1]));
    const r = applyOverrides(d, {
      suppress: ['old'],
      identity: { old: { source_ids: [{ type: 'paper', id: 44 }] } },
    });
    expect(r.summary.suppressMissing).toEqual(['old']);
    expect(r.digest.sites[0].studies).toHaveLength(2);
  });

  it('rejects a string id rather than matching numeric 44 by interpolation', () => {
    const d = digest(withSources('a', 'TRIALX', [44]), withSources('keep', 'OTHER', [1]));
    const r = applyOverrides(d, {
      suppress: ['old'],
      identity: { old: { source_ids: [{ type: 'paper', id: '44' }] } } as never,
    });
    expect(r.summary.suppressMissing).toEqual(['old']);
    expect(r.digest.sites[0].studies).toHaveLength(2);
  });
});

// Round three. Two ways a recorded identity could still hit the WRONG card, and
// one way a legitimate override could fail the nightly publish.
describe('override identity fails closed', () => {
  const src = (slug: string, name: string, ids: { type: string; id: number }[]) =>
    ({ name, slug, nct: null, tldr: 't', details: [], tweet_ids: [], source_ids: ids }) as never;
  const P = (id: number) => ({ type: 'paper', id });
  const S = (id: number) => ({ type: 'slide', id });

  it('does not fall back on a live slug when the identity is unparseable', () => {
    // Corrupt identity is the LEAST trustworthy state, so trusting the slug there
    // is backwards — the slug may since have been inherited by a sibling card.
    const d = digest(src('nrg-gu005', 'NRG-GU005 (quality of life)', [P(43)]), src('other', 'X', [P(1)]));
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: { 'nrg-gu005': { source_ids: [{ type: 'paper', id: '44' }] } } as never,
    });
    expect(r.summary.suppressed).toEqual([]);
    expect(r.summary.suppressMissing).toEqual(['nrg-gu005']);
    expect(r.digest.sites[0].studies).toHaveLength(2);
  });

  it('does not fall back on a live slug when valid provenance matches nothing', () => {
    const d = digest(src('nrg-gu005', 'NRG-GU005 (quality of life)', [P(43)]), src('other', 'X', [P(1)]));
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: { 'nrg-gu005': { source_ids: [P(44)] } },
    });
    expect(r.summary.suppressed).toEqual([]);
    expect(r.summary.suppressMissing).toEqual(['nrg-gu005']);
  });

  it('survives a late slide joining the target card', () => {
    // An unmatched suppress is FATAL to build:day, so before this a single
    // conference photo arriving for a past date could fail the nightly publish.
    const d = digest(src('nrg-gu005-dfs', 'NRG-GU005 (DFS)', [P(44), S(7)]), src('keep', 'X', [P(1)]));
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: { 'nrg-gu005': { source_ids: [P(44)] } },
    });
    expect(r.summary.suppressed).toEqual(['nrg-gu005-dfs']);
    expect(r.summary.suppressMissing).toEqual([]);
  });
});

// An override sidecar is hand-editable, so a malformed entry must fail closed —
// never suppress the wrong card, and never abort the nightly build.
describe('malformed identity entries fail closed', () => {
  const src = (slug: string, name: string, ids: number[]) =>
    ({ name, slug, nct: null, tldr: 't', details: [], tweet_ids: [],
       source_ids: ids.map((id) => ({ type: 'paper', id })) }) as never;

  it('does not CRASH build:day on a primitive identity entry', () => {
    // `'source_ids' in (id ?? {})` throws a TypeError on a string, which aborted
    // the whole nightly publish.
    const d = digest(src('a', 'A', [1]), src('b', 'B', [2]));
    let r: ReturnType<typeof applyOverrides>;
    expect(() => {
      r = applyOverrides(d, { suppress: ['a'], identity: { a: 'corrupt' } as never });
    }).not.toThrow();
    expect(r!.summary.suppressed).toEqual([]);
    expect(r!.summary.suppressMissing).toEqual(['a']);
  });

  it('treats an explicit null source_ids as CORRUPT, not as absent', () => {
    // Reading it as "legacy, no provenance recorded" took the live-slug
    // shortcut — the sibling-card reuse this mechanism exists to prevent.
    const d = digest(src('nrg-gu005', 'NRG-GU005 (quality of life)', [43]), src('o', 'X', [1]));
    const r = applyOverrides(d, {
      suppress: ['nrg-gu005'],
      identity: { 'nrg-gu005': { source_ids: null } } as never,
    });
    expect(r.summary.suppressed).toEqual([]);
    expect(r.summary.suppressMissing).toEqual(['nrg-gu005']);
    expect(r.digest.sites[0].studies).toHaveLength(2);
  });
});

// A legacy identity (nct/name, no source_ids) cannot tell an efficacy card from
// its quality-of-life sibling — NCT and acronym key are exactly what the two
// SHARE. So the only question is why the recorded slug is missing, and the two
// answers want opposite responses: renamed → re-point, vanished → refuse.
//
// Five committed sidecars are legacy-shaped today (2026-05-17 extend-trial /
// radiosa-mfs-posthoc / rapchem, 2026-05-18 peace-2, 2026-05-31 enzarad), all
// suppressions, so this is live data rather than a constructed case.
describe('a legacy identity must not migrate onto a sibling card', () => {
  const siblings = () =>
    digest(
      study('trialx-qol', 'Trial X quality of life', 'NCT01234567'),
      study('unrelated', 'Something Else'),
    );

  it('REFUSES to re-point when a Phase 2 failure removed the intended card', () => {
    // The curator retired Trial X's EFFICACY card. This run, that card's Phase 2
    // call failed, so the only surviving Trial X card is the QoL one — which
    // matches the legacy identity on NCT and name key alike. Re-pointing here
    // unpublishes the wrong result.
    const r = applyOverrides(
      siblings(),
      {
        suppress: ['trialx-efficacy'],
        identity: { 'trialx-efficacy': { nct: 'NCT01234567', name: 'Trial X' } },
      },
      { droppedStudies: [{ slug: 'trialx-efficacy', name: 'Trial X' }] },
    );
    expect(r.summary.suppressed).toEqual([]);
    expect(r.summary.suppressMissing).toEqual(['trialx-efficacy']);
    // The sibling is still standing — that is the whole point.
    expect(r.digest.sites[0].studies.map((s) => s.slug)).toEqual(['trialx-qol', 'unrelated']);
  });

  it('still re-points on an ordinary rename, when nothing was dropped', () => {
    // Same inputs, no casualty. A missing slug now means a rename, which is what
    // the identity block exists for, so the default stays permissive.
    const r = applyOverrides(siblings(), {
      suppress: ['trialx'],
      identity: { trialx: { nct: 'NCT01234567', name: 'Trial X' } },
    });
    expect(r.summary.suppressed).toEqual(['trialx-qol']);
    expect(r.summary.resolvedRenames).toEqual(['trialx → trialx-qol']);
  });

  it('a live slug is unaffected by a drop elsewhere in the build', () => {
    // The common path: the recorded slug is present, so nothing is inferred and
    // the drop of some other study is irrelevant.
    const r = applyOverrides(
      siblings(),
      { suppress: ['trialx-qol'], identity: { 'trialx-qol': { nct: 'NCT01234567', name: 'Trial X' } } },
      { droppedStudies: [{ slug: 'trialx-efficacy', name: 'Trial X' }] },
    );
    expect(r.summary.suppressed).toEqual(['trialx-qol']);
  });

  // Provenance is the signal a legacy entry lacks. When it IS recorded the
  // sibling ambiguity does not arise, so a drop must not make it stricter.
  it('a provenance-bearing identity re-points across a drop', () => {
    const withSrc = (slug: string, name: string, nct: string, ids: unknown[]) =>
      ({ name, slug, nct, tldr: 't', details: [], tweet_ids: [], source_ids: ids }) as never;
    const d = digest(
      withSrc('trialx-renamed', 'Trial X', 'NCT01234567', [{ type: 'paper', id: 44 }]),
      withSrc('trialx-qol', 'Trial X quality of life', 'NCT01234567', [{ type: 'paper', id: 43 }]),
    );
    const r = applyOverrides(
      d,
      {
        suppress: ['trialx'],
        identity: {
          trialx: { nct: 'NCT01234567', name: 'Trial X', source_ids: [{ type: 'paper', id: 44 }] },
        },
      },
      { droppedStudies: [{ slug: 'trialx-efficacy', name: 'Trial X' }] },
    );
    expect(r.summary.suppressed).toEqual(['trialx-renamed']);
    expect(r.digest.sites[0].studies.map((s) => s.slug)).toEqual(['trialx-qol']);
  });
});

// The casualty question is PER IDENTITY. Asking it per date meant any unrelated
// cluster failing Phase 2 refused every legacy re-point on that date, turning a
// routine rename into a fatal unmatched suppress.
describe('an unrelated Phase 2 casualty does not block a legacy rename', () => {
  it('re-points when the casualty is a different trial', () => {
    const d = digest(study('trialx-renamed', 'Trial X', 'NCT01234567'), study('keep', 'Something Else'));
    const r = applyOverrides(
      d,
      { suppress: ['trialx'], identity: { trialx: { nct: 'NCT01234567', name: 'Trial X' } } },
      { droppedStudies: [{ slug: 'unrelated-trial', name: 'PEACE-2 pelvic radiotherapy' }] },
    );
    expect(r.summary.suppressed).toEqual(['trialx-renamed']);
    expect(r.summary.resolvedRenames).toEqual(['trialx → trialx-renamed']);
  });

  it('still refuses when the casualty shares the target’s trial key', () => {
    const d = digest(study('trialx-qol', 'Trial X quality of life', 'NCT01234567'), study('keep', 'Else'));
    const r = applyOverrides(
      d,
      { suppress: ['trialx'], identity: { trialx: { nct: 'NCT01234567', name: 'Trial X' } } },
      { droppedStudies: [{ slug: 'trialx-efficacy', name: 'Trial X efficacy' }] },
    );
    expect(r.summary.suppressed).toEqual([]);
    expect(r.summary.suppressMissing).toEqual(['trialx']);
  });

  // NARROWED. This originally asserted that ANY casualty without a dedup key
  // blocks the re-point. Measuring the corpus showed why that was too blunt:
  // studyDedupKey returns null for 48 of 126 published studies, so the rule
  // fired on more than a third of drops and re-created the date-global refusal
  // it had just replaced. A keyless casualty whose NAME plainly differs from the
  // target is not a reason to fail the nightly build.
  it('allows the re-point when a keyless casualty is plainly a different study', () => {
    const d = digest(study('trialx-renamed', 'Trial X', 'NCT01234567'), study('keep', 'Else'));
    const r = applyOverrides(
      d,
      { suppress: ['trialx'], identity: { trialx: { nct: 'NCT01234567', name: 'Trial X' } } },
      { droppedStudies: [{ slug: 'x', name: 'a long descriptive title with no acronym' }] },
    );
    expect(r.summary.suppressed).toEqual(['trialx-renamed']);
  });
});

// studyDedupKey returns null for 48 of the 126 published studies — "APBI-IMRT
// Florence", "NRG/RTOG 1005", "Tumour bed boost after BCS+WBRT (Dutch cohort)".
// So "a keyless casualty blocks everything" fires on more than a third of drops,
// which is the date-global rule this replaced wearing a different hat. Names
// discriminate where keys do not: across all 1128 pairs of distinct keyless
// published names, none resemble each other.
describe('a keyless casualty is judged by name, not by blanket refusal', () => {
  const renamed = () =>
    digest(study('trialx-renamed', 'Trial X', 'NCT01234567'), study('keep', 'Something Else'));
  const ov = {
    suppress: ['trialx'],
    identity: { trialx: { nct: 'NCT01234567', name: 'Trial X' } },
  };

  it('allows the re-point when the keyless casualty is plainly a different study', () => {
    const r = applyOverrides(renamed(), ov, {
      droppedStudies: [{ slug: 'apbi', name: 'APBI-IMRT Florence' }],
    });
    expect(r.summary.suppressed).toEqual(['trialx-renamed']);
  });

  it('still refuses when the keyless casualty’s NAME matches the target', () => {
    const r = applyOverrides(renamed(), ov, {
      droppedStudies: [{ slug: 'whatever', name: 'Trial X' }],
    });
    expect(r.summary.suppressed).toEqual([]);
    expect(r.summary.suppressMissing).toEqual(['trialx']);
  });

  it('refuses on a name that CONTAINS the target’s', () => {
    const r = applyOverrides(renamed(), ov, {
      droppedStudies: [{ slug: 'w', name: 'Trial X long-term outcomes (Dutch cohort)' }],
    });
    expect(r.summary.suppressed).toEqual([]);
  });

  it('refuses when there is nothing comparable on either side', () => {
    // No key and no recorded name: it genuinely cannot be ruled out.
    const d = digest(study('renamed', 'Some Study', 'NCT01234567'), study('keep', 'Else'));
    const r = applyOverrides(
      d,
      { suppress: ['s'], identity: { s: { nct: 'NCT01234567', name: '' } } },
      { droppedStudies: [{ slug: 'x', name: 'a descriptive title with no acronym' }] },
    );
    expect(r.summary.suppressed).toEqual([]);
  });

  it('a real corpus name does not block an unrelated legacy rename', () => {
    // The concrete regression: before this, ANY of the 48 keyless names would
    // have failed the nightly build for a date carrying a legacy suppression.
    for (const name of [
      'APBI-IMRT Florence',
      'NRG/RTOG 1005',
      'Tumour bed boost after BCS+WBRT (Dutch cohort)',
      'Multinational HCC EBRT IPD Cohort',
      'ePLND vs PSMA-PET staging (AUA2026 round-up)',
    ]) {
      const r = applyOverrides(renamed(), ov, { droppedStudies: [{ slug: 'x', name }] });
      expect(r.summary.suppressed, name).toEqual(['trialx-renamed']);
    }
  });
});

// 2026-12-30: the two reviews hidden on 2026-11-10 (papers 241 and 242) came
// back from Phase 1 as one card on one run and as two on the next.
describe('hidden cards that Phase 1 merges', () => {
  type Ref = { type: string; id: number };
  const paper = (id: number): Ref => ({ type: 'paper', id });
  const card = (slug: string, refs: Ref[]) =>
    ({ name: slug, slug, nct: null, tldr: 't', details: [], tweet_ids: [], source_ids: refs }) as never;
  const hide = (sets: Record<string, unknown>) =>
    ({
      suppress: Object.keys(sets),
      identity: Object.fromEntries(Object.entries(sets).map(([k, source_ids]) => [k, { nct: null, name: k, source_ids }])),
    }) as never;
  const both = hide({ tecs: [paper(242)], pentec: [paper(241)] });
  const left = (r: ReturnType<typeof applyOverrides>) => r.digest.sites.flatMap((x) => x.studies.map((st) => st.slug));

  it('hides the merged card, and also the two separate cards', () => {
    const merged = applyOverrides(digest(card('reviews', [paper(241), paper(242)]), card('keep', [paper(230)])), both);
    expect(left(merged)).toEqual(['keep']);
    expect(merged.summary.suppressMissing).toEqual([]);
    expect(merged.summary.suppressed).toEqual(['reviews']);
    expect(merged.summary.resolvedRenames).toEqual(['tecs → reviews', 'pentec → reviews']);
    const split = applyOverrides(digest(card('x', [paper(241)]), card('y', [paper(242)]), card('keep', [paper(230)])), both);
    expect(left(split)).toEqual(['keep']);
    expect(split.summary.suppressMissing).toEqual([]);
  });

  it('a late slide on the merged card does not break the match', () => {
    const r = applyOverrides(digest(card('reviews', [paper(241), paper(242), { type: 'slide', id: 7 }])), both);
    expect(left(r)).toEqual([]);
  });

  it('never takes down a source the curator did not hide', () => {
    const r = applyOverrides(digest(card('reviews', [paper(241), paper(242), paper(230)])), both);
    expect(left(r)).toEqual(['reviews']);
    expect(r.summary.suppressMissing.sort()).toEqual(['pentec', 'tecs']);
  });

  it('one hidden card merged with a visible one is still refused', () => {
    const r = applyOverrides(digest(card('m', [paper(241), paper(230)]), card('y', [paper(242)])), both);
    expect(left(r)).toEqual(['m']);
    expect(r.summary.suppressMissing).toEqual(['pentec']);
  });

  it('reports a hidden card that is in no merged card', () => {
    const r = applyOverrides(digest(card('m', [paper(241), paper(242)])), hide({ tecs: [paper(242)], pentec: [paper(241)], gone: [paper(9)] }));
    expect(left(r)).toEqual([]);
    expect(r.summary.suppressMissing).toEqual(['gone']);
  });

  it('refuses two cards with the same merged sources', () => {
    const refs = [paper(241), paper(242)];
    const r = applyOverrides(digest(card('a', refs), card('b', refs)), both);
    expect(left(r)).toEqual(['a', 'b']);
    expect(r.summary.suppressMissing.sort()).toEqual(['pentec', 'tecs']);
  });

  it('a partial overlap with hidden cards is not a match', () => {
    const r = applyOverrides(digest(card('m', [paper(1), paper(3), paper(7), paper(8)])), hide({ a: [paper(1), paper(2)], b: [paper(3), paper(4)] }));
    expect(left(r)).toEqual(['m']);
    expect(r.summary.suppressMissing.sort()).toEqual(['a', 'b']);
  });

  it('refuses when a source of the merged card is also on another live card', () => {
    const r = applyOverrides(digest(card('m', [paper(44), paper(50)]), card('y1', [paper(44)]), card('y2', [paper(44)])), hide({ a: [paper(44)], b: [paper(50)] }));
    expect(left(r)).toEqual(['m', 'y1', 'y2']);
    expect(r.summary.suppressMissing.sort()).toEqual(['a', 'b']);
  });

  it('names an unmatched edit by its own key', () => {
    const o = { ...(both as object), edits: { tecs: { tldr: 'x' } } } as never;
    const r = applyOverrides(digest(card('m', [paper(241), paper(242)])), o);
    expect(r.summary.editMissing).toEqual(['tecs']);
  });

  it.each([['one valid and one malformed source', [paper(242), { type: 'paper', id: null }]], ['a string id', [{ type: 'paper', id: '242' }]], ['a non-array', 'x'], ['only slides', [{ type: 'slide', id: 1 }]], ['null', null]])(
    'ignores a recorded identity with %s',
    (_n, bad) => {
      const r = applyOverrides(digest(card('m', [paper(241), paper(242)])), hide({ tecs: bad, pentec: [paper(241)] }));
      expect(left(r)).toEqual(['m']);
      expect(r.summary.suppressMissing).toContain('pentec');
    },
  );
});
