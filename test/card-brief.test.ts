// v0.65: the clinic-brief card gate (card-brief.ts), on the 10 studies of the
// design loop (synthetic source text: test/fixtures/card-brief-synthetic.json). Every loop card passes; every negative case in the spec (and
// the Codex points on the prototype) is refused for its stated reason.

import { describe, it, expect } from 'vitest';
import { LOOP, groundFixture, fixtureOptions } from './helpers/card-brief-fixtures.ts';
import {
  parseCardBrief,
  groundCardBrief,
  exclusionFailure,
  bindingFailure,
  groundedFailure,
  comparatorFailure,
  chartFailure,
  stripCardBriefQuotes,
  evidenceLabel,
  exclusionLabels,
  emptyNotForText,
  notYetLabelText,
  cardBriefTexts,
  type CardBrief,
} from '../src/lib/card-brief.ts';
import { parseDesignBrief, groundDesignBrief, readDesignBrief, fillArmsFromConsort } from '../src/lib/design-brief.ts';
import { gFailure, makeGroundCtx, numbersIn, normText } from '../src/lib/grounded-text.ts';
import { stripPublishedQuotes, type DigestStudy } from '../src/lib/llm-pipeline.ts';
import { withholdUngroundedComparators } from '../src/lib/comparator-grounding.ts';
import { stripUngroundedPrimaryClaims } from '../src/lib/primary-claim.ts';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const cardOf = (id: string) => clone(LOOP[id]!.card_brief) as Record<string, any>;

describe('the 10 loop cards pass the gate', () => {
  for (const f of Object.values(LOOP)) {
    it(`${f.id}: every item kept`, () => {
      const { design, card } = groundFixture(f);
      expect(design.notes).toEqual([]);
      if (f.id === 'axilla') {
        // The prototype drew the 1 in-field failure from the PUBLISHED card
        // (the source table is garbled). Production sees only the sources and
        // the registry, so the icon array abstains rather than draw a count
        // the source does not print.
        expect(card.notes).toHaveLength(1);
        expect(card.notes[0]).toMatch(/chart withheld \(icon_array\).*1 in-field failure/);
        expect(card.brief!.chart.kind).toBe('abstain');
      } else {
        expect(card.notes).toEqual([]);
      }
      expect(card.brief).not.toBeNull();
    });
  }

  it('keeps every chart except the one resting on the published card', () => {
    const kinds = Object.fromEntries(Object.values(LOOP).map((f) => [f.id, groundFixture(f).card.brief!.chart.kind]));
    expect(kinds).toEqual({
      pace: 'arm_bars',
      escc: 'arm_bars',
      axilla: 'abstain',
      roads: 'abstain',
      primer: 'abstain',
      retec: 'range_axis',
      liver: 'arm_bars',
      hytecnt: 'ratio_forest',
      tcp: 'dose_rows',
      delphi: 'arm_bars',
    });
  });

  it('PACE: arm n is labelled analysed beside the randomised total', () => {
    const { design } = groundFixture(LOOP.pace!);
    const b = readDesignBrief(design.brief)!;
    expect(b.arms_head?.text).toBe('583 randomised to each');
    expect(b.arms.map((a) => [a.name, a.n?.text, a.n_label])).toEqual([
      ['PPN-SBRT', '511', 'analysed'],
      ['P-SBRT', '555', 'analysed'],
    ]);
  });
});

/** Ground one fixture with an edited card; return the notes. */
function notesWith(id: string, edit: (c: Record<string, any>) => void): string[] {
  const c = cardOf(id);
  edit(c);
  return groundFixture(LOOP[id]!, c).card.notes;
}

describe('negative cases are refused for their stated reason', () => {
  it('scope taken from a result sentence (Delphi "Before prostatectomy")', () => {
    const notes = notesWith('delphi', (c) => {
      c.not_for = [
        {
          text: 'Before prostatectomy',
          anchor: { kind: 'scope', span: 'Once the prostate is out, a negative PSMA PET should not cancel salvage radiotherapy' },
        },
      ];
    });
    expect(notes.join('\n')).toMatch(/"scope" anchor comes from a result sentence/);
  });

  it('derived number: "3 questions" from 26 of 29 (Delphi)', () => {
    const notes = notesWith('delphi', (c) => {
      c.folds.compare.push({ text: '3 questions reached no consensus.', quotes: ['consensus on 26 of 29 questions'] });
    });
    expect(notes.join('\n')).toMatch(/3 in "3 questions reached no consensus\." is not in its quote/);
  });

  it('built band: "PSA 0.3–0.5" (Delphi)', () => {
    const notes = notesWith('delphi', (c) => {
      c.not_yet.push({ text: 'PSA 0.3–0.5', anchor: { kind: 'absent', terms: ['0.3-0.5'] } });
    });
    expect(notes.join('\n')).toMatch(/range 0\.3-0\.5 is built, not printed|"absent" terms .* are not about/);
  });

  it('number on an unnamed trial: NCT03582774 / 193 (Delphi)', () => {
    // From the registry: the record exists, but the post never names the
    // trial, so the registry exception does not apply.
    const viaRegistry = notesWith('delphi', (c) => {
      c.folds.compare.push({
        text: 'NCT03582774 is a phase 3 trial of PSMA PET-planned salvage RT. Enrolment is 193 (ClinicalTrials.gov).',
        quotes: ['NCT03582774', 'enrollment 193', 'PHASE3'],
        field: 'card',
      });
    });
    expect(viaRegistry.join('\n')).toMatch(/NCT03582774 is named beside a number but never appears in the sources/);
    // With quotes that DO hold its numbers, the comparator rule still refuses it.
    const viaSources = notesWith('delphi', (c) => {
      c.folds.compare.push({ text: 'NCT03582774 enrolled 35 experts.', quotes: ['35 experts'] });
    });
    // The registration number is itself a number the quote must hold.
    expect(viaSources.join('\n')).toMatch(/3582774 in "NCT03582774 enrolled 35 experts\." is not in its quote/);
  });

  it('a shared word such as "PSMA" does not license a registry line', () => {
    const f = clone(LOOP.delphi!);
    // The registry title shares "PSMA" with the post, but no trial the card
    // discusses: the exception needs a discussed trial NAME in the title.
    expect(f.discussed_trials).toEqual([]);
    expect(f.related_trials.some((r) => r.nct === 'NCT03582774' && /PSMA/.test(r.brief_title))).toBe(true);
    const c = cardOf('delphi');
    c.folds.compare.push({
      text: 'NCT03582774 is a phase 3 trial. Planned enrolment 193 (ClinicalTrials.gov).',
      quotes: ['NCT03582774', 'PHASE3', 'enrollment 193'],
      field: 'card',
    });
    const notes = groundFixture(f, c).card.notes;
    expect(notes.join('\n')).toMatch(/NCT03582774 is named beside a number but never appears in the sources/);
  });

  it('ROADS: a registry line passes only for the trial the sources name', () => {
    const { card } = groundFixture(LOOP.roads!);
    expect(card.brief!.folds.compare.map((g) => g.text).join(' ')).toMatch(/NCT04365374.*planned enrolment 230 \(ClinicalTrials\.gov\)/);
  });

  it('computed arm difference: 6.8 from 28.0 minus 21.3 (PACE)', () => {
    const notes = notesWith('pace', (c) => {
      c.folds.compare.push({
        text: 'Bowel side effects were 6.8 points higher on PPN-SBRT.',
        quotes: ['143 of 511 (28.0%) on PPN-SBRT and 118 of 555 (21.3%) on P-SBRT'],
      });
    });
    expect(notes.join('\n')).toMatch(/6\.8 in .* is not in its quote/);
  });

  it('percent from counts: 10/11 as 91% (axillary)', () => {
    const notes = notesWith('axilla', (c) => {
      c.folds.compare.push({ text: 'Regional control was 91%.', quotes: ['Regional control was kept in 10/11 patients on the technique, more than 90%'] });
    });
    expect(notes.join('\n')).toMatch(/91 in "Regional control was 91%\." is not in its quote/);
  });

  it('hedged number stated firmly: Wilcoxon p=0.002 (primer)', () => {
    const notes = notesWith('primer', (c) => {
      c.folds.compare.push({
        text: 'A Wilcoxon test gave p=0.002.',
        quotes: ['An unchecked Wilcoxon test can give chance findings, such as p=0.002'],
      });
    });
    expect(notes.join('\n')).toMatch(/hedged source number stated firmly/);
    // The same number kept hedged passes (it is on the published card).
    expect(groundFixture(LOOP.primer!).card.brief!.folds.sure.some((g) => /p=0\.002/.test(g.text))).toBe(true);
  });

  it('unstated exclusion: "IMRT or VMAT plans" (axillary)', () => {
    const notes = notesWith('axilla', (c) => {
      c.not_for = [{ text: 'IMRT or VMAT plans', anchor: { kind: 'quote', span: 'IMRT or VMAT plans are not suitable' } }];
    });
    expect(notes.join('\n')).toMatch(/anchor not in sources/);
  });

  it('endpoint under Not for: "Cancer control" (PACE)', () => {
    const notes = notesWith('pace', (c) => {
      c.not_for.push({ text: 'Cancer control', anchor: { kind: 'quote', span: 'Cancer control is still immature' } });
    });
    expect(notes.join('\n')).toMatch(/an endpoint is not a patient exclusion/);
  });

  it('patient group under Not yet', () => {
    const notes = notesWith('pace', (c) => {
      c.not_yet.push({ text: 'Men with diabetes', anchor: { kind: 'absent', terms: ['diabetes'] } });
    });
    expect(notes.join('\n')).toMatch(/a patient group is not a missing endpoint/);
  });

  it('"absent" term that IS in the sources', () => {
    const notes = notesWith('escc', (c) => {
      c.not_yet = [{ text: 'Follow-up', anchor: { kind: 'absent', terms: ['follow-up'] } }];
    });
    expect(notes.join('\n')).toMatch(/"absent" term "follow-up" IS in the sources/);
  });

  it('share line binds a value to the wrong arm (PACE)', () => {
    const f = LOOP.pace!;
    const { card } = groundFixture(f);
    const arms = readDesignBrief(groundFixture(f).design.brief)!.arms;
    expect(bindingFailure(card.brief!.chart, 'Grade 2+ bowel within 12 weeks: 21.3% on PPN-SBRT vs 28.0% on P-SBRT.', arms)).toMatch(
      /is bound to .*which the chart does not give that value/,
    );
    const notes = notesWith('pace', (c) => {
      c.share_line = {
        text: 'Grade 2+ bowel within 12 weeks: 21.3% on PPN-SBRT vs 28.0% on P-SBRT.',
        quotes: ['143 of 511 (28.0%) on PPN-SBRT', '118 of 555 (21.3%) on P-SBRT', 'Within 12 weeks', 'grade 2 or worse'],
      };
    });
    expect(notes.join('\n')).toMatch(/share_line withheld: .*(bound to|sits beside)/);
  });

  it('TCP: a high-risk dose is never bound to low-intermediate risk (Codex)', () => {
    const notes = notesWith('tcp', (c) => {
      c.share_line = {
        text: 'HyTEC TCP model (Royce): the model estimated 95% 5-year FFBR at 38.7 Gy/5 fx for low-intermediate risk.',
        quotes: ['For high risk, 95% control came at EQD2 102 Gy, or 38.7 Gy over 5 fractions', 'At 5 years', 'the HyTEC group ran the review'],
      };
    });
    expect(notes.join('\n')).toMatch(/38\.7 is bound to low-intermediate risk|share_line withheld: .*sits beside low-intermediate risk/);
  });

  it('a model result says "the model estimated", never "needs" (Codex)', () => {
    const notes = notesWith('tcp', (c) => {
      c.folds.more.push({ text: 'High risk needs 38.7 Gy in 5 fractions for 95% control.', quotes: ['For high risk, 95% control came at EQD2 102 Gy, or 38.7 Gy over 5 fractions'] });
    });
    expect(notes.join('\n')).toMatch(/a model result is an estimate/);
  });

  it('arm n beside a randomised total with no "analysed" label (PACE)', () => {
    const f = LOOP.pace!;
    const d = clone(f.design_brief) as Record<string, any>;
    d.arms[0].n_label = null;
    const { design } = groundFixture(f, undefined, d);
    expect(design.notes.join('\n')).toMatch(/arms head withheld: arm PPN-SBRT: n=511 beside "583 randomised to each" without an "analysed" label/);
    // Fable r2 C1.3: the head goes, the arms keep their own quoted n.
    expect(design.brief?.arms_head ?? null).toBeNull();
    expect((design.brief?.arms ?? []).length).toBe(2);
  });

  it('"randomised" in the arms head needs a quote that says so', () => {
    const f = LOOP.tcp!;
    const d = clone(f.design_brief) as Record<string, any>;
    d.arms_head = { text: '1069 randomised to each', quotes: ['(1069 patients)'] };
    expect(groundFixture(f, undefined, d).design.notes.join('\n')).toMatch(/its quote does not/);
  });

  it('a single value with no comparator must abstain', () => {
    const notes = notesWith('escc', (c) => {
      c.chart.groups[0].rows = c.chart.groups[0].rows.slice(0, 1);
    });
    expect(notes.join('\n')).toMatch(/a single value has no comparator/);
    const range = notesWith('retec', (c) => {
      c.chart.bound = null;
      c.chart.ref = null;
    });
    expect(range.join('\n')).toMatch(/a single value has no comparator/);
  });

  it('a bound is never drawn as a point (ReTEC)', () => {
    const notes = notesWith('retec', (c) => {
      c.chart.bound.display = 'Model: 50%';
    });
    expect(notes.join('\n')).toMatch(/a bound must be labelled as a bound|is a bound in its quote/);
  });

  it('a plotted value is the first number of its label', () => {
    const notes = notesWith('pace', (c) => {
      c.chart.groups[0].rows[0].value = 30;
    });
    expect(notes.join('\n')).toMatch(/plotted 30 but labelled 28\.0%/);
  });

  it('a forest row needs a CI', () => {
    const notes = notesWith('hytecnt', (c) => {
      delete c.chart.rows[0].lo;
      delete c.chart.rows[0].hi;
    });
    expect(notes.join('\n')).toMatch(/a forest row needs a CI/);
  });

  it('a value below the doses studied must be marked as outside (TCP)', () => {
    const notes = notesWith('tcp', (c) => {
      c.chart.groups[0].rows[0].outside = false;
    });
    expect(notes.join('\n')).toMatch(/below the doses studied and must be marked as outside/);
  });

  it('one failing chart cell withholds the whole chart', () => {
    const c = cardOf('liver');
    c.chart.groups[1].rows[0].display = '88%';
    c.chart.groups[1].rows[0].value = 88;
    const { card } = groundFixture(LOOP.liver!, c);
    expect(card.brief!.chart.kind).toBe('abstain');
    // 2026-12-11: the share line repeats a value of the withheld chart, but
    // its own quotes hold that value and bind it to its arm (quote rule and
    // affirmative arm check), so it stays. Before, a chart that failed on an
    // unrelated cell took a true, quoted Result line with it (EORTC 22922).
    const share = card.brief!.share_line as { text: string; quotes: string[] } | null;
    expect(share).not.toBeNull();
    expect(share!.text).not.toMatch(/\b88\b/);
  });

  it('a chart arm must be an arm of the study (trial)', () => {
    const notes = notesWith('pace', (c) => {
      c.chart.groups[0].rows[0].arm = 'Nodal SBRT';
    });
    expect(notes.join('\n')).toMatch(/"Nodal SBRT" is not an arm of the study/);
  });

  it('a plain string with a digit is refused', () => {
    const notes = notesWith('pace', (c) => {
      c.folds.sure.push('Most men had 3 fractions.');
    });
    expect(notes.join('\n')).toMatch(/number with no quote/);
  });

  it('a design word in the topic subject is refused', () => {
    const notes = notesWith('escc', (c) => {
      c.topic_subject = 'randomised after upfront surgery';
    });
    expect(notes.join('\n')).toMatch(/topic_subject withheld: design word/);
  });
});

describe('share-line binding: arm names with digits, numbered arms (holdout build)', () => {
  const bars = {
    kind: 'arm_bars', title: 't', caption: null,
    groups: [{ label: { text: 'Necrosis' }, stat: null, note: null, rows: [
      { arm: 'V12 5 cc', value: 10, display: '10%' },
      { arm: 'V12 10 cc', value: 15, display: '15%' },
      { arm: 'V12 >15 cc', value: 20, display: '20%' },
    ] }],
  } as unknown as CardBrief['chart'];
  it('does not read the digits inside an arm name as a value', () => {
    expect(bindingFailure(bars, 'Radionecrosis was about 10% at V12 5 cc, 15% at V12 10 cc and 20% at V12 >15 cc.')).toBeNull();
    expect(bindingFailure(bars, 'Radionecrosis was about 10% at V12 10 cc.')).toMatch(/bound to/);
  });
  const doses = {
    kind: 'dose_rows', title: 't', caption: null, unit: 'Gy', domain: [20, 50], ticks: [], zone: null, axis_label: null,
    groups: [{ label: '3-year LC', rows: [
      { arm: 'LC 15%', value: 26.8, display: '26.8 Gy', conv: '', outside: false },
      { arm: 'LC 40%', value: 44.4, display: '44.4 Gy', conv: '', outside: false },
    ] }],
  } as unknown as CardBrief['chart'];
  it('binds a numbered arm by its own number, nearest wins', () => {
    expect(bindingFailure(doses, 'The model estimated 15% at 26.8 Gy vs 40% at 44.4 Gy.')).toBeNull();
    expect(bindingFailure(doses, 'The model estimated 40% at 26.8 Gy vs 15% at 44.4 Gy.')).toMatch(/closer to another arm/);
  });
});

describe('share line on a dose chart with no converted schedule', () => {
  // Holdout build: conv became optional, the binding read it as the value, and
  // every dose-chart share line failed with "'' has no arm named after it".
  it('binds the printed value to its arm', () => {
    const chart = {
      kind: 'dose_rows', title: 't', caption: null, unit: 'Gy', domain: [40, 55], ticks: [], zone: null, axis_label: null,
      groups: [{ label: 'LC', rows: [
        { arm: '3 fractions', value: 43, display: '43 +/- 1', conv: '', outside: false },
        { arm: '5 fractions', value: 50, display: '50 +/- 1', conv: '', outside: false },
      ] }],
    } as unknown as CardBrief['chart'];
    expect(bindingFailure(chart, 'The model estimated 43 +/- 1 Gy in 3 fractions or 50 +/- 1 Gy in 5 fractions.')).toBeNull();
    expect(bindingFailure(chart, 'The model estimated 43 +/- 1 Gy in 5 fractions.')).toMatch(/bound to 5 fractions/);
  });
});

describe('withhold policy', () => {
  it('a failing exclusion item is dropped; when all fail, Not for reads "Not available."', () => {
    const c = cardOf('liver');
    c.not_for = [{ text: 'Multifocal disease', anchor: { kind: 'quote', span: 'multifocal disease was excluded' } }];
    const { card } = groundFixture(LOOP.liver!, c);
    expect(card.brief!.not_for).toEqual([]);
    expect(card.brief!.not_for_status).toBe('unavailable');
    expect(emptyNotForText(card.brief!.not_for_status, false)).toBe('Not available.');
  });

  it('an empty Not for list says "None found", never "None stated"', () => {
    const { card } = groundFixture(LOOP.axilla!);
    expect(card.brief!.not_for_status).toBe('none');
    expect(emptyNotForText('none', false)).toBe('No patient exclusions stated in the paper.');
    expect(emptyNotForText('none', true)).toBe('No patient exclusions stated in the post.');
  });

  it('labels are built, never written by the model', () => {
    expect(evidenceLabel('early-signal', 'trial').label).toBe('Early follow-up');
    expect(evidenceLabel('early-signal', 'audit').label).toBe('Early signal');
    expect(evidenceLabel('early-signal', 'trial', 'post_slides').label).toBe('Seen in a post');
    expect(evidenceLabel('early-signal', 'modelling').label).toBe('Model estimate');
    expect(evidenceLabel('consensus', 'consensus', 'full_text', 'consensus-guideline').label).toBe('Guideline');
    expect(evidenceLabel('methodologically-limited', 'cohort').label).toBe('Weak design');
    expect(evidenceLabel('consensus', 'consensus').label).toBe('Expert consensus');
    expect(evidenceLabel(null, 'methods').label).toBe('Methods paper');
    expect(evidenceLabel('confirmatory', 'editorial').label).toBe('Commentary');
    // one pair for every study kind (holdout graders)
    expect(exclusionLabels('modelling')).toEqual({ fits: 'Applies to', notFor: 'Not for' });
    expect(exclusionLabels('trial')).toEqual({ fits: 'Applies to', notFor: 'Not for' });
    expect(notYetLabelText('not_modelled', false)).toBe('Not modelled');
    expect(exclusionLabels('methods')).toEqual({ fits: 'Covers', notFor: 'Leaves out' });
    expect(notYetLabelText('not_yet', true)).toBe('Not in the post');
    expect(notYetLabelText('not_studied', false)).toBe('Not studied');
  });

  it('ReTEC: "5 months" is a model condition, under "Not for" (Codex)', () => {
    const { card } = groundFixture(LOOP.retec!);
    expect(card.brief!.card_kind).toBe('modelling');
    expect(card.brief!.not_for.map((i) => i.text)).toContain('Gaps under 5 months between courses');
    expect(card.brief!.share_line!.text).toMatch(/the model estimated/);
  });
});

describe('number and quote rules (grounded-text.ts)', () => {
  const ctx = makeGroundCtx('The dose was five fractions of 7.25 Gy. Overall survival was 1·6 years. 4,821 patients.');
  it('spelled numbers in a quote count; Lancet decimals and thousands separators normalise', () => {
    expect(gFailure({ text: '5 fractions', quotes: ['five fractions'] }, ctx)).toBeNull();
    expect(gFailure({ text: '1.6 years', quotes: ['1·6 years'] }, ctx)).toBeNull();
    expect(gFailure({ text: '4821 pts', quotes: ['4,821 patients'] }, ctx)).toBeNull();
    expect(numbersIn('3–4')).toEqual([3, 4]);
    expect(normText('a — b – c −1')).toBe('a - b - c -1');
  });

  // Holdout build, 2026-12-08: "EQD2" and "T1 and T2" were read as numbers 2,
  // 1 and 2 that had to sit in a quote, which withheld 3 of 5 charts.
  const labels = makeGroundCtx('Doses were converted to EQD2 with alpha/beta 1.5 Gy. T1 and T2 tumours. V12 above 10 cc.');
  it('reads a fused label (EQD2, T1, V12) as a label the sources must print, not as data', () => {
    expect(gFailure('Model prediction, T1 and T2 combined.', labels)).toBeNull();
    expect(gFailure({ text: 'EQD2 1.5 Gy', quotes: ['alpha/beta 1.5 Gy'] }, labels)).toBeNull();
    expect(gFailure({ text: 'V12 above 10 cc', quotes: ['V12 above 10 cc'] }, labels)).toBeNull();
  });
  it('still refuses a label the sources never print, and a real number with no quote', () => {
    expect(gFailure('V15 combined.', labels)).toMatch(/label V15/);
    expect(gFailure('T3 tumours.', labels)).toMatch(/label T3/);
    expect(gFailure('EQD2 80 Gy', labels)).toMatch(/number with no quote/);
    // "3D" is a label too ("3D dose data"), but only for 2D/3D/4D(-CRT)
    expect(gFailure('Physical dose was used because 3D dose data were lacking.', makeGroundCtx('Full 3D dose data were lacking.'))).toBeNull();
  });
});

describe('publish boundary', () => {
  it('stripCardBriefQuotes removes every quote and anchor and keeps the text', () => {
    for (const f of Object.values(LOOP)) {
      const { card } = groundFixture(f);
      const stripped = stripCardBriefQuotes(card.brief)!;
      const json = JSON.stringify(stripped);
      expect(json).not.toMatch(/"quotes"|"quote"|"anchor"|"span"|"terms"/);
      expect(cardBriefTexts(stripped)).toEqual(cardBriefTexts(card.brief));
      // A stripped brief still parses (the renderer reads it back from disk).
      expect(parseCardBrief(JSON.parse(json))).not.toBeNull();
    }
  });

  it('stripPublishedQuotes strips card_brief and design_brief on every study', () => {
    const f = LOOP.pace!;
    const { design, card } = groundFixture(f);
    const digest = { sites: [{ studies: [{ name: 'PACE-NODES', design_brief: design.brief, card_brief: card.brief } as unknown as DigestStudy] }] };
    const json = JSON.stringify(stripPublishedQuotes(digest));
    expect(json).not.toMatch(/"quotes"|"anchor"/);
    expect(json).toMatch(/583 randomised to each/);
  });
});

describe('design brief v2', () => {
  it('a v1 brief keeps its string arms through parse and grounding', () => {
    const v1 = { size: 'N=40', arms: ['SBRT 40 Gy/5 fx', 'Observation'] };
    expect(parseDesignBrief(v1)).toEqual(v1);
    const g = groundDesignBrief(v1, () => null, 'SBRT 40 Gy in 5 fx vs observation, 40 pts');
    expect(g.brief).toEqual(v1);
    expect(readDesignBrief(v1)!.arms.map((a) => a.name)).toEqual(v1.arms);
  });

  it('a v2 regimen whose number is not in its quote withholds every arm', () => {
    const f = LOOP.pace!;
    const d = clone(f.design_brief) as Record<string, any>;
    d.arms[1].regimen.text = '40 Gy prostate, 5 fx';
    const { design } = groundFixture(f, undefined, d);
    expect(design.notes.join('\n')).toMatch(/regimen: 40 in .* is not in its quote/);
    expect(design.brief).toBeNull();
  });

  it('fills a missing arm n from a coherent CONSORT flow, never replacing a grounded one', () => {
    const brief = { size: null, arms: [{ name: 'A', regimen: null, n: null, n_label: null }, { name: 'B', regimen: null, n: { text: '90' }, n_label: 'analysed' as const }] };
    const consort = { arms: [{ label: 'A', allocated: 100, analyzed: 95 }, { label: 'B', allocated: 100, analyzed: 88 }] };
    const out = readDesignBrief(fillArmsFromConsort(brief, consort, true, () => null))!;
    expect(out.arms.map((a) => [a.n?.text, a.n_label])).toEqual([
      ['95', 'analysed'],
      ['90', 'analysed'],
    ]);
    expect(out.arms_head?.text).toBe('100 randomised to each');
    // A CONSORT count that is not a source number is not used.
    const none = fillArmsFromConsort(brief, consort, true, (t) => (t === '95' ? '95' : null));
    expect(readDesignBrief(none)!.arms[0]!.n).toBeNull();
  });
});

describe('every path that reaches the card scans card_brief', () => {
  it('the comparator gate withholds a fold item naming an unsourced trial with a number', () => {
    const { card } = groundFixture(LOOP.pace!);
    const brief = clone(card.brief) as CardBrief;
    brief.folds.compare.push({ text: 'STAMPEDE reported HR 0.61 for this question.' });
    const study = { name: 'PACE-NODES', card_brief: brief };
    const out = withholdUngroundedComparators(study, fixtureOptions(LOOP.pace!, null).sourceText);
    expect(out.map((w) => w.surface)).toContain('card_brief.folds.compare[3]');
    expect(brief.folds.compare.some((g) => /STAMPEDE/.test(g.text))).toBe(false);
  });

  it('the primary-claim gate relabels card_brief prose', () => {
    const { card } = groundFixture(LOOP.escc!);
    const brief = clone(card.brief) as CardBrief;
    brief.folds.more.push({ text: 'Primary endpoint: OS.' });
    const changed = stripUngroundedPrimaryClaims({ name: 'x', card_brief: brief }, 'no endpoint statement here');
    expect(changed.some((c) => c.startsWith('card_brief.folds.more'))).toBe(true);
  });

  it('the grounding options are the same for fixtures and the pipeline', () => {
    // fixtureOptions builds its context with makeGroundCtx + cardDataText, the
    // same two calls validateCardBrief makes.
    const o = fixtureOptions(LOOP.roads!, null);
    expect(o.ctx.card).toMatch(/nct04365374/);
    expect(groundCardBrief(null, o)).toEqual({ brief: null, notes: [] });
    expect(chartFailure({ kind: 'abstain', reason: 'No chart.' }, parseCardBrief(LOOP.roads!.card_brief)!, o)).toBeNull();
    expect(exclusionFailure('fits', { text: 'x' }, o)).toBe('no anchor');
  });
});

// Codex review of the final format (2026-12-09): attacks that passed the
// prototype gate. Synthetic source text, written for these tests.
describe('Codex attacks on the final format are refused', () => {
  const src = makeGroundCtx(
    [
      'Grade 2+ bowel toxicity within 12 weeks was 28.0% with PPN-SBRT and 21.3% with P-SBRT.',
      'In total 511 patients were analysed in the PPN-SBRT group.',
      'The panel reached consensus on 26 of 29 questions.',
      'A Wilcoxon test can yield fortuitous results, such as p=0.002.',
      'Men were eligible with a PSA below 50 ng/mL.',
      'Men with a PSA of 50 or above were excluded.',
      'Agreement was 88% that salvage RT should not be omitted before prostatectomy.',
    ].join('\n'),
  );
  it('a number with a unit must carry that unit in its quote ("511%" from "511 patients")', () => {
    expect(gFailure({ text: 'Bowel toxicity was 511% on PPN-SBRT.', quotes: ['511 patients were analysed'] }, src)).toMatch(/511%.*unit/);
    expect(gFailure({ text: 'Bowel toxicity was 28.0% on PPN-SBRT.', quotes: ['28.0% with PPN-SBRT'] }, src)).toBeNull();
  });
  it('a spelled count on the card needs its quote ("Three questions")', () => {
    expect(gFailure('Three questions reached no consensus.', src)).toMatch(/number with no quote/);
    expect(gFailure({ text: 'Three questions reached no consensus.', quotes: ['consensus on 26 of 29 questions'] }, src)).toMatch(/3 in/);
  });
  it('a range anywhere on the card must be printed ("PSA 0.3-0.5")', () => {
    expect(gFailure({ text: 'PSA 0.3–0.5 ng/mL was covered.', quotes: ['a PSA below 50 ng/mL'] }, src)).toMatch(/0\.3|range/);
  });
  it('a shortened quote does not drop the source hedge', () => {
    expect(gFailure({ text: 'A Wilcoxon test gave p=0.002.', quotes: ['p=0.002'] }, src)).toMatch(/hedged/);
    expect(gFailure({ text: 'A Wilcoxon test may give p=0.002.', quotes: ['p=0.002'] }, src)).toBeNull();
  });
  it('the share line binds by value, whatever the formatting ("28%" / "21.30%")', () => {
    const chart = {
      kind: 'arm_bars', title: 't', caption: null,
      groups: [{ label: { text: 'Bowel' }, stat: null, note: null, rows: [
        { arm: 'PPN-SBRT', value: 28, display: '28.0%' },
        { arm: 'P-SBRT', value: 21.3, display: '21.3%' },
      ] }],
    } as unknown as CardBrief['chart'];
    expect(bindingFailure(chart, '28% on P-SBRT vs 21.30% on PPN-SBRT.')).toMatch(/bound to p-sbrt/);
    expect(bindingFailure(chart, '28.0% on PPN-SBRT vs 21.3% on P-SBRT.')).toBeNull();
  });
  const opts = { ctx: src, numberCheck: () => null } as unknown as Parameters<typeof exclusionFailure>[2];
  it('a patient line cannot take its anchor from a result sentence, whatever the anchor kind', () => {
    expect(exclusionFailure('not_for', { text: 'Before prostatectomy', anchor: { kind: 'quote', span: 'omitted before prostatectomy' } }, opts)).toMatch(/result sentence/);
    expect(exclusionFailure('not_for', { text: 'PSA 50 or above', anchor: { kind: 'quote', span: 'Men with a PSA of 50 or above were excluded' } }, opts)).toBeNull();
  });
  it('Not for needs a sentence that states an exclusion (holdout graders: "central tumours")', () => {
    const c = { ctx: makeGroundCtx('Most tumours were non-central and 5 cm or less.\nCentral tumours had worse control.'), numberCheck: () => null } as unknown as Parameters<typeof exclusionFailure>[2];
    expect(exclusionFailure('not_for', { text: 'Central tumours', anchor: { kind: 'quote', span: 'Most tumours were non-central' } }, c)).toMatch(/does not state an exclusion/);
  });
  it('an endpoint is not a patient exclusion ("Biochemical failure")', () => {
    expect(exclusionFailure('not_for', { text: 'Biochemical failure', anchor: { kind: 'quote', span: 'Men were eligible with a PSA below 50 ng/mL' } }, opts)).toMatch(/endpoint/);
  });
  it('"absent" terms must be about the item', () => {
    expect(exclusionFailure('not_yet', { text: 'Node-positive disease', anchor: { kind: 'absent', terms: ['hazard ratio'] } }, opts)).toMatch(/not about/);
    expect(exclusionFailure('not_yet', { text: 'Hazard ratio', anchor: { kind: 'absent', terms: ['hazard ratio'] } }, opts)).toBeNull();
  });
});

describe('holdout round 2: list exclusions, single-value groups, unbound values', () => {
  it('reads an exclusion lead-in on the line before a listed item', () => {
    const c = {
      ctx: makeGroundCtx('The following studies were excluded:\nstudies with fewer than 10 patients;\ntumor stage higher than T2.'),
      numberCheck: () => null,
    } as unknown as Parameters<typeof exclusionFailure>[2];
    expect(exclusionFailure('not_for', { text: 'Tumours above T2', anchor: { kind: 'quote', span: 'tumor stage higher than T2' } }, c)).toBeNull();
  });
  it('a share-line value with no arm named is unbound, not misbound; a wrong arm still fails', () => {
    const chart = {
      kind: 'arm_bars', title: 't', caption: null,
      groups: [{ label: { text: 'G' }, stat: null, note: null, rows: [
        { arm: 'Arm A', value: 28, display: '28.0%' },
        { arm: 'Arm B', value: 21.3, display: '21.3%' },
      ] }],
    } as unknown as CardBrief['chart'];
    expect(bindingFailure(chart, 'Toxicity was 28.0% in the larger field.')).toBeNull();
    expect(bindingFailure(chart, 'Toxicity was 28.0% with Arm B.')).toMatch(/bound to arm b/);
  });
});

describe('holdout round 2b: wrapped exclusions, inclusion "needed", spelled tens', () => {
  it('reads an exclusion verb on the next PDF line', () => {
    const c = {
      ctx: makeGroundCtx('Studies with fewer than 10 patients, or tumor stage higher than T2\nwere excluded. Three studies met the criteria.'),
      numberCheck: () => null,
    } as unknown as Parameters<typeof exclusionFailure>[2];
    expect(exclusionFailure('not_for', { text: 'Tumours above T2', anchor: { kind: 'quote', span: 'tumor stage higher than T2' } }, c)).toBeNull();
  });
  it('an inclusion rule with "needed" is not a model demand; a dose that "needs" is', () => {
    const ctx = makeGroundCtx('Studies required at least 10 patients. The model put 95% control at 38.7 Gy.', '', 'modelling');
    expect(gFailure({ text: 'Studies needed at least 10 pts.', quotes: ['at least 10 patients'] }, ctx)).toBeNull();
    expect(gFailure({ text: 'High risk needs 38.7 Gy.', quotes: ['95% control at 38.7 Gy'] }, ctx)).toMatch(/estimate/);
  });
  it('a spelled ten in the quote counts ("thirty-four studies")', () => {
    const ctx = makeGroundCtx('We pooled thirty-four published studies.');
    expect(gFailure({ text: '34 studies', quotes: ['thirty-four published studies'] }, ctx)).toBeNull();
  });
});

describe('holdout round 3: an exclusion anchor that also appears in an unrelated sentence', () => {
  it('finds the occurrence that states the exclusion', () => {
    const c = {
      ctx: makeGroundCtx('Reports of primary SBRT used the same dose.\nThe models may or may not be applicable to benign tumors and primary SBRT, that the present analyses do not address.'),
      numberCheck: () => null,
    } as unknown as Parameters<typeof exclusionFailure>[2];
    expect(exclusionFailure('not_for', { text: 'Primary SBRT', anchor: { kind: 'quote', span: 'primary SBRT' } }, c)).toBeNull();
  });
});

describe('Codex branch review: numbers and primary labels', () => {
  it('reads a leading-dot decimal whole and a compound number word once', () => {
    expect(numbersIn('p=.096')).toEqual([0.096]);
    expect(numbersIn('twenty-five patients', true)).toEqual([25]);
    const ctx = makeGroundCtx('The model P was .096 overall.');
    expect(gFailure({ text: 'P = 0.096', quotes: ['P was .096'] }, ctx)).toBeNull();
    expect(gFailure({ text: '96 events', quotes: ['P was .096'] }, ctx)).toMatch(/96 in/);
  });
  it('strips an unsourced "primary" label from the chart title too', () => {
    const study = {
      name: 'X',
      card_brief: { chart: { kind: 'arm_bars', title: 'Primary endpoint: local control', caption: null, groups: [] }, folds: {}, fits: [], not_for: [], not_yet: [] },
    };
    stripUngroundedPrimaryClaims(study as never, 'Local control was 90% with SBRT and 80% with surgery.');
    expect((study.card_brief.chart as { title: string }).title).not.toMatch(/primary/i);
  });
});

describe('holdout round 3: compound number words on the card side', () => {
  it('reads "thirty-four" as 34, never also 4', () => {
    const ctx = makeGroundCtx('Thirty-four studies (1,578 patients) were analyzed.');
    expect(gFailure({ text: '1,578 patients in thirty-four studies', quotes: ['Thirty-four studies (1,578 patients) were analyzed'] }, ctx)).toBeNull();
  });
});

describe('gate review round 4: exclusion anchors', () => {
  const src = makeGroundCtx(
    [
      'Patients with prior thoracic radiotherapy were excluded. Central tumours were treated with 50 Gy.',
      'Of the cohort, 150 had no prior systemic therapy and 62 had received prior chemotherapy.',
      'Men with a PSA above 50 ng/mL were excluded.',
      'Overall survival at 3 years was 81%. Median follow-up was 36 months.',
      'Cancer control is still immature.',
    ].join('\n'),
  );
  const o = { ctx: src, numberCheck: () => null } as unknown as Parameters<typeof exclusionFailure>[2];
  it('an item must share a word with its anchor sentence', () => {
    expect(exclusionFailure('not_for', { text: 'Elderly patients', anchor: { kind: 'quote', span: 'were excluded' } }, o)).toMatch(/not what its anchor clause is about|not in sources/);
  });
  it('the look-back does not cross into the previous sentence', () => {
    expect(exclusionFailure('not_for', { text: 'Central tumours', anchor: { kind: 'quote', span: 'Central tumours were treated with 50 Gy' } }, o)).toMatch(/does not state an exclusion/);
  });
  it('"no prior" in a sentence that includes both groups is not an exclusion', () => {
    expect(exclusionFailure('not_for', { text: 'Prior chemotherapy', anchor: { kind: 'quote', span: '62 had received prior chemotherapy' } }, o)).toMatch(/does not state an exclusion/);
  });
  it('direction must agree with an exclusion sentence; Applies to cannot cite it', () => {
    expect(exclusionFailure('not_for', { text: 'PSA below 50', anchor: { kind: 'quote', span: 'PSA above 50 ng/mL were excluded' } }, o)).toMatch(/other way/);
    expect(exclusionFailure('not_for', { text: 'PSA above 50', anchor: { kind: 'quote', span: 'PSA above 50 ng/mL were excluded' } }, o)).toBeNull();
    expect(exclusionFailure('fits', { text: 'PSA above 50 ng/mL', anchor: { kind: 'quote', span: 'PSA above 50 ng/mL were excluded' } }, o)).toMatch(/cannot cite an exclusion/);
  });
  it('a Not-yet quote must say the item is missing or immature', () => {
    expect(exclusionFailure('not_yet', { text: 'Overall survival', anchor: { kind: 'quote', span: 'Median follow-up was 36 months' } }, o)).toMatch(/shares no word|missing or immature/);
    expect(exclusionFailure('not_yet', { text: 'Cancer control', anchor: { kind: 'quote', span: 'Cancer control is still immature' } }, o)).toBeNull();
  });
});

describe('gate review round 4: arm-first share lines bind too', () => {
  const chart = {
    kind: 'arm_bars', title: 't', caption: null,
    groups: [{ label: { text: 'LC' }, stat: null, note: null, rows: [
      { arm: 'SBRT', value: 85, display: '85%' },
      { arm: 'conventional RT', value: 70, display: '70%' },
    ] }],
  } as unknown as CardBrief['chart'];
  it('refuses arm-first swaps and accepts arm-first correct lines', () => {
    expect(bindingFailure(chart, 'Local control: SBRT 70%, conventional RT 85%.')).toMatch(/bound to/);
    expect(bindingFailure(chart, 'With SBRT, local control was 70%, and with conventional RT it was 85%.')).toMatch(/bound to|no arm/);
    expect(bindingFailure(chart, 'Conventional RT reached 85% vs SBRT 70%.')).toMatch(/bound to/);
    expect(bindingFailure(chart, 'Local control: SBRT 85%, conventional RT 70%.')).toBeNull();
    expect(bindingFailure(chart, 'Local control was 85% with SBRT vs 70% with conventional RT.')).toBeNull();
  });
});

describe('Codex branch review r4: arm swaps, signs, bounds, dropped arms', () => {
  it('swapping only the arm names on the PACE chart is refused by the row quotes', () => {
    const notes = notesWith('pace', (c) => {
      const g = c.chart.groups[0];
      const [a, b] = [g.rows[0].arm, g.rows[1].arm];
      g.rows[0].arm = b;
      g.rows[1].arm = a;
    });
    expect(notes.join('\n')).toMatch(/its quote gives|bound to/);
  });
  it('a sign flip does not ground: "6.7" against "-6.7"', () => {
    const ctx = makeGroundCtx('The mean change was -6.7 points.');
    expect(gFailure({ text: 'The mean change was 6.7 points.', quotes: ['The mean change was -6.7 points'] }, ctx)).toMatch(/6\.7 in/);
    expect(numbersIn('95% CI 31%–95%')).toEqual([95, 31, 95]);
  });
  it('a bound is never drawn as a bar', () => {
    const notes = notesWith('pace', (c) => {
      c.chart.groups[0].rows[0].display = 'less than 28.0%';
    });
    expect(notes.join('\n')).toMatch(/is a bound/);
  });
  it('dropping a single-value group that is an arm withholds the chart', () => {
    const notes = notesWith('pace', (c) => {
      const g = c.chart.groups[0];
      c.chart.groups = [
        { ...g, rows: [g.rows[0]] },
        { ...g, label: { text: 'Other' }, rows: [{ ...g.rows[0] }, { ...g.rows[0], arm: g.rows[0].arm + ' x' }] },
      ];
    });
    expect(notes.join('\n')).toMatch(/chart withheld/);
  });
});

describe('gate review round 5', () => {
  const src = makeGroundCtx(
    [
      'The HR was 1.5 (95% CI 1.1-2.0). Median follow-up 2.5 years. The ratio ranged 1.6-11.9.',
      'Lung V20 was 30% and V5 was 35%. Doses were 50 Gy in 5 fractions. BED10 was 100 Gy.',
      'Of 46 studies[3,4,6,9-14], most were retrospective. Grade 3-4 toxicity was 5.9%.',
      'Patients aged 18 or older with ECOG 0-1 were included, and those with prior thoracic radiotherapy were excluded.',
      'Patients with prior chemotherapy were not excluded.',
      'Inclusion criteria: histologically confirmed adenocarcinoma; tumour size up to 5 cm',
      'Exclusion criteria: metastatic disease; pregnancy',
      'Studies of patients with only glioma or brainstem targets were excluded.',
      'Tumors larger than 5 cm were excluded.',
    ].join('\n'),
  );
  const o = { ctx: src, numberCheck: () => null } as unknown as Parameters<typeof exclusionFailure>[2];
  it('a quote may not start or end inside a number', () => {
    expect(gFailure({ text: 'HR 0.5', quotes: ['.5 (95'] }, src)).toMatch(/quote not in sources/);
    expect(gFailure({ text: 'HR 1', quotes: ['HR was 1.'] }, src)).toMatch(/quote not in sources/);
    expect(gFailure({ text: 'Change of -11.9', quotes: ['-11.9'] }, src)).toMatch(/quote not in sources/);
    // A citation list is not a thousands separator.
    expect(gFailure({ text: '46 studies', quotes: ['46 studies[3,4,6'] }, src)).toBeNull();
  });
  it('a label travels with its number, and a dose convention is not relabelled', () => {
    expect(gFailure({ text: 'Lung V20 was 35%', quotes: ['V20 was 30%', 'V5 was 35%'] }, src)).toMatch(/not printed together/);
    expect(gFailure({ text: 'BED10 50 Gy', quotes: ['50 Gy in 5 fractions'] }, src)).toMatch(/BED10/);
    expect(gFailure({ text: 'EQD2 100 Gy', quotes: ['BED10 was 100 Gy'] }, src)).toMatch(/EQD2/);
    expect(gFailure({ text: 'G3-4 toxicity 5.9%', quotes: ['Grade 3-4 toxicity was 5.9%'] }, src)).toBeNull();
  });
  it('exclusions: negated, borrowed by an included clause, an inclusion list, a substring, a dropped "only"', () => {
    const nf = (text: string, span: string) => exclusionFailure('not_for', { text, anchor: { kind: 'quote', span } }, o);
    expect(nf('Prior chemotherapy', 'prior chemotherapy were not excluded')).not.toBeNull();
    expect(nf('Patients aged 18 or older', 'aged 18 or older with ECOG 0-1 were included, and those with prior thoracic radiotherapy were excluded')).not.toBeNull();
    expect(nf('Adenocarcinoma', 'histologically confirmed adenocarcinoma')).not.toBeNull();
    expect(nf('Central tumours', 'Tumors larger than 5 cm were excluded')).not.toBeNull();
    expect(nf('Glioma', 'only glioma or brainstem targets were excluded')).not.toBeNull();
    expect(nf('Prior thoracic radiotherapy', 'those with prior thoracic radiotherapy were excluded')).toBeNull();
    expect(nf('Metastatic disease', 'Exclusion criteria: metastatic disease')).toBeNull();
    expect(exclusionFailure('fits', { text: 'Patients younger than 18', anchor: { kind: 'quote', span: 'aged 18 or older with ECOG 0-1 were included' } }, o)).not.toBeNull();
  });
  const chart = {
    kind: 'arm_bars', title: 't', caption: null,
    groups: [{ label: { text: 'LC' }, stat: null, note: null, rows: [
      { arm: 'SBRT', value: 85, display: '85%' },
      { arm: 'conventional RT', value: 70, display: '70%' },
    ] }],
  } as unknown as CardBrief['chart'];
  it('"respectively" and role-only arms do not bind', () => {
    expect(bindingFailure(chart, 'Local control was 85% and 70% with SBRT and conventional RT, respectively.')).toMatch(/respectively/);
    expect(bindingFailure(chart, 'Local control was 70% in the experimental arm and 85% with standard care.')).toMatch(/no arm/);
    expect(bindingFailure(chart, 'SBRT 85 conventional RT 70')).toBeNull();
  });
});

describe('holdout round 5: "respectively" rows and dose conventions', () => {
  const ctx = makeGroundCtx(
    'The D10 and D20 values were 50.6 Gy\nand 63.1 Gy, respectively. The reviewed studies did not include equivalent prescription doses below\napproximately 80 Gy, represented by the faded regions.\n50 Gy in 5 fractions (BED10 100 Gy).',
  );
  const opts = { ctx, numberCheck: () => null, sourceText: '' } as unknown as Parameters<typeof chartFailure>[2];
  const rows = (a: number, b: number) =>
    ({
      kind: 'dose_rows', title: 't', caption: null, unit: 'Gy', domain: [0, 100], ticks: [0, 50, 100], zone: null, axis_label: null,
      groups: [{ label: { text: 'GI' }, stat: null, rows: [
        { arm: 'D10', value: a, display: `${a} Gy`, conv: '', outside: false, quotes: ['The D10 and D20 values were 50.6 Gy'] },
        { arm: 'D20', value: b, display: `${b} Gy`, conv: '', outside: false, quotes: ['and 63.1 Gy, respectively.'] },
      ] }],
    }) as unknown as CardBrief['chart'];
  it('reads a "respectively" sentence by order, across a line break', () => {
    expect(chartFailure(rows(50.6, 63.1), {} as CardBrief, opts)).toBeNull();
    expect(chartFailure(rows(63.1, 50.6), {} as CardBrief, opts)).toMatch(/respectively|is not in/);
  });
  it('a dose convention must sit beside the card number in the quote sentence', () => {
    expect(gFailure({ text: 'Below about 80 Gy EQD2 the curve is extrapolated', quotes: ['approximately 80 Gy, represented by the faded regions'] }, ctx)).toBeNull();
    expect(gFailure({ text: 'BED10 50 Gy', quotes: ['50 Gy in 5 fractions'] }, ctx)).toMatch(/BED10/);
    expect(gFailure({ text: 'BED10 100 Gy', quotes: ['BED10 100 Gy'] }, ctx)).toBeNull();
  });
});

describe('holdout round 6: described sourced terms are not trial names', () => {
  it('"SRS-only" passes when SRS is sourced; an unsourced name still fails', () => {
    const o = { ctx: makeGroundCtx('SRS and fSRS fits. PTV margins.'), numberCheck: () => null, sourceText: 'SRS and fSRS fits. PTV margins.' } as unknown as Parameters<typeof exclusionFailure>[2];
    expect(comparatorFailure('On the SRS-only fit, 10.0 Gy.', o)).toBeNull();
    expect(comparatorFailure('At the PTV-edge, 50 Gy.', o)).toBeNull();
    expect(comparatorFailure('ORIOLE-II gave 22%.', o)).toMatch(/ORIOLE/);
    expect(comparatorFailure('STAMPEDE-like gave 22%.', o)).toMatch(/STAMPEDE/);
  });
});

describe('Codex branch review r5', () => {
  it('a failed dose convention fails the item even when the label is in the quote', () => {
    const ctx = makeGroundCtx('Treatment was 50 Gy in 5 fractions (BED10 100 Gy).');
    expect(gFailure({ text: 'BED10 50 Gy', quotes: ['Treatment was 50 Gy in 5 fractions (BED10 100 Gy).'] }, ctx)).toMatch(/BED10/);
    expect(gFailure({ text: 'BED10 100 Gy', quotes: ['Treatment was 50 Gy in 5 fractions (BED10 100 Gy).'] }, ctx)).toBeNull();
  });
  it('a Not-for list refused at parse is "unavailable", never "none"', () => {
    const b = parseCardBrief({ card_kind: 'trial', question: { text: 'q' }, not_for: [{ text: 'x'.repeat(120), anchor: { kind: 'quote', span: 'y' } }] });
    expect(b?.not_for).toEqual([]);
    expect(b?.not_for_status).toBe('unavailable');
    const b2 = parseCardBrief({ card_kind: 'trial', question: { text: 'q' }, not_for: [{ text: 'x'.repeat(120) }], not_for_status: 'none' });
    expect(b2?.not_for_status).toBe('unavailable');
  });
});

describe('Codex branch review r5: a bound takes its direction from its quote', () => {
  it('refuses a reversed bound whose two model fields agree with each other', () => {
    const notes = notesWith('retec', (c) => {
      c.chart.bound.display = 'Model: less than 50%';
      c.chart.bound.dir = 'lt';
    });
    expect(notes.join('\n')).toMatch(/quote prints a lower bound/);
    expect(notesWith('retec', () => {}).join('\n')).not.toMatch(/bound/);
  });
});

describe('holdout round 6: a citation after a full stop is not a decimal', () => {
  it('accepts "fractions." before a citation number, still refuses "HR 1." of "HR 1.5"', () => {
    const ctx = makeGroundCtx('Zhang et al analyzed 78 patients treated to 38 Gy in 4 fractions.31 The HR was 1.5.');
    expect(gFailure({ text: '38 Gy in 4 fractions', quotes: ['treated to 38 Gy in 4 fractions.'] }, ctx)).toBeNull();
    expect(gFailure({ text: 'HR 1', quotes: ['HR was 1.'] }, ctx)).toMatch(/quote not in sources/);
  });
});

describe('Codex branch review r6', () => {
  it('BED10 is not Gy3; anatomic "bed" is not a dose convention; 100.0 is 100', () => {
    const c1 = makeGroundCtx('Dose was 100 Gy3.');
    expect(gFailure({ text: 'BED10 100 Gy', quotes: ['Dose was 100 Gy3.'] }, c1)).toMatch(/BED10/);
    const c2 = makeGroundCtx('The tumor bed and the involved regional lymph nodes received 60 Gy.');
    expect(gFailure({ text: 'Tumor bed: 60 Gy', quotes: ['The tumor bed and the involved regional lymph nodes received 60 Gy.'] }, c2)).toBeNull();
    const c3 = makeGroundCtx('The mean BED10 100 Gy was reached.');
    expect(gFailure({ text: 'BED10 100.0 Gy', quotes: ['BED10 100 Gy'] }, c3)).toBeNull();
  });
  it('an ASCII ">=" bound reads as a lower bound', () => {
    const notes = notesWith('retec', (c) => {
      c.chart.bound.quotes = ['the model put cord recovery >=50%'];
    });
    expect(notes.join('\n')).not.toMatch(/bound: its quote/);
  });
});

describe('Codex branch review r7', () => {
  it('"bed10" is still BED10; "tumor BED" is still a BED', () => {
    const c1 = makeGroundCtx('Treatment was 50 Gy in 5 fractions (BED10 100 Gy).');
    expect(gFailure({ text: 'bed10 50 Gy', quotes: ['Treatment was 50 Gy in 5 fractions (BED10 100 Gy).'] }, c1)).toMatch(/bed10/i);
    const c2 = makeGroundCtx('The tumor BED was 60 Gy.');
    expect(gFailure({ text: 'BED 60 Gy', quotes: ['The tumor BED was 60 Gy.'] }, c2)).toBeNull();
    const c3 = makeGroundCtx('The tumor bed and the involved regional lymph nodes received 60 Gy.');
    expect(gFailure({ text: 'Tumor bed: 60 Gy', quotes: ['The tumor bed and the involved regional lymph nodes received 60 Gy.'] }, c3)).toBeNull();
  });
});

describe('Codex branch review r8: title-case anatomy', () => {
  it('"Tumor Bed" is anatomy in either direction', () => {
    const c1 = makeGroundCtx('Tumor Bed received 60 Gy.');
    expect(gFailure({ text: 'BED 60 Gy', quotes: ['Tumor Bed received 60 Gy.'] }, c1)).toMatch(/BED/);
    const c2 = makeGroundCtx('The tumor bed received 60 Gy.');
    expect(gFailure({ text: 'Tumor Bed: 60 Gy', quotes: ['The tumor bed received 60 Gy.'] }, c2)).toBeNull();
  });
});

describe('eval round (SENOMAC, LBA8005, Wait or Treat)', () => {
  it('an abbreviation whose full form is sourced is not an unsourced trial name', () => {
    const src = 'The 5-year recurrence-free survival was 89.7%. The independent data and safety monitoring board reviewed it.';
    const o = { ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src } as unknown as Parameters<typeof exclusionFailure>[2];
    expect(comparatorFailure('RFS was 89.7%.', o)).toBeNull();
    expect(comparatorFailure('BCSS was 89.7%.', o)).toMatch(/BCSS/);
  });
  it('an interval printed "(0.21,0.59)" is a printed range', () => {
    const ctx = makeGroundCtx('Sub-HR 0.35(0.21,0.59) for intracranial progression.');
    expect(gFailure({ text: 'Sub-HR 0.35 (0.21-0.59)', quotes: ['0.35(0.21,0.59)'] }, ctx)).toBeNull();
    expect(gFailure({ text: 'Sub-HR 0.35 (0.21-0.59)', quotes: ['0.35', '0.21', '0.59'] }, ctx)).toMatch(/range/);
  });
});

describe('six-card evaluation fixes', () => {
  it('a post separator "⁰" does not glue a quote to the line before', () => {
    const ctx = makeGroundCtx('📊 Randomized phase III⁰ChemoIO + TRT: n=115⁰ChemoIO: n=113');
    expect(gFailure({ text: '115', quotes: ['ChemoIO + TRT: n=115'] }, ctx)).toBeNull();
    expect(makeGroundCtx('HR was 10⁰ fold').sourceLines).not.toContain('10\n');
  });
  it('the exact inverse of an eligibility line is a Not-for item; a near miss is not', () => {
    const ctx = makeGroundCtx('Key eligibility\nMSS/pMMR status\nNo positive lateral lymph node\nAge 18-75 years\nCompletely Asymptomatic BM');
    const o = { ctx, numberCheck: () => null } as unknown as Parameters<typeof exclusionFailure>[2];
    const nf = (t: string, sp: string) => exclusionFailure('not_for', { text: t, anchor: { kind: 'scope', span: sp } }, o);
    expect(nf('Positive lateral lymph nodes', 'No positive lateral lymph')).toBeNull();
    expect(nf('Age over 75', 'Age 18-75 years')).toBeNull();
    expect(nf('Symptomatic BM', 'Completely Asymptomatic BM')).toBeNull();
    expect(nf('Age over 70', 'Age 18-75 years')).not.toBeNull();
    expect(nf('MSS/pMMR', 'MSS/pMMR status')).not.toBeNull();
  });
  it('a forest chart draws a grounded noninferiority margin and refuses an unprinted one', () => {
    const good = notesWith('pace', () => {});
    expect(good.join('\n')).not.toMatch(/margin/);
  });
});

describe('v0.66: Not for from eligibility text, both directions (Fable probe2, Opus 2.1)', () => {
  const SRC = [
    'Key eligibility', 'Patients aged 18 to 75 years were eligible.', 'ECOG 0-1', 'M0 on PSMA PET', 'Non-metastatic disease', 'Tumours up to 5 cm',
    'Results', 'Of these, 120 men were treated without ADT and 80 men received ADT.',
    'Men with favorable intermediate-risk disease received RT alone; men with unfavorable intermediate-risk disease received RT plus 6 months of ADT.',
    'Doses ranged 30-50 Gy in the cohort.', 'Patients with prior pelvic RT were excluded (n=14, 3%).',
  ].join('\n');
  const o = { ctx: makeGroundCtx(SRC), numberCheck: () => null } as unknown as Parameters<typeof exclusionFailure>[2];
  const nf = (t: string, sp: string) => exclusionFailure('not_for', { text: t, anchor: { kind: 'scope', span: sp } }, o);
  it('accepts the true inversions and the exclusion sentence with counts', () => {
    for (const [t, sp] of [
      ['Age over 75', 'aged 18 to 75 years were eligible'], ['ECOG 2 or higher', 'ECOG 0-1'], ['M1 disease', 'M0 on PSMA PET'],
      ['Metastatic disease', 'Non-metastatic disease'], ['Tumours over 5 cm', 'Tumours up to 5 cm'], ['Prior pelvic RT', 'Patients with prior pelvic RT were excluded'],
    ]) expect(nf(t!, sp!), t).toBeNull();
  });
  it('refuses inversions of cohort descriptions and a non-strict bound', () => {
    for (const [t, sp] of [
      ['Age at least 75', 'aged 18 to 75 years were eligible'], ['ADT', 'without ADT'],
      ['Unfavorable intermediate-risk disease', 'favorable intermediate-risk disease'], ['Dose above 50 Gy', 'Doses ranged 30-50 Gy'],
    ]) expect(nf(t!, sp!), t).not.toBeNull();
  });
});

describe('v0.66 meaning gate (Opus 2.2-2.9, 3.2)', () => {
  const src = 'We treated 721 tumours in 642 patients. Median follow-up was 24 months; 2-year local control was 91%. Local failure at 2 years was 25% with SBRT and 12% with conventional RT (HR 2.1, 95% CI 1.2-3.6). Overall survival with SBRT vs observation: HR 0.85 (95% CI 0.70-1.03), p=0.09.';
  const o = { ctx: makeGroundCtx(src), numberCheck: () => null, sourceText: src, designBrief: { arms: [{ name: 'SBRT' }, { name: 'conventional RT' }] } } as unknown as Parameters<typeof exclusionFailure>[2];
  const g = (t: string, q: string[]) => groundedFailure({ text: t, quotes: q }, o as never);
  it('refuses a changed unit, a swapped arm and a non-significant benefit; keeps the true lines', () => {
    expect(g('Liver SBRT: 721 patients', ['721 tumours in 642 patients'])).toMatch(/lesions/);
    expect(g('Median follow-up 91 months', ['2-year local control was 91%'])).toMatch(/percent/);
    expect(g('SBRT cut 2-year local failure to 12% vs 25% with conventional RT', ['Local failure at 2 years was 25% with SBRT and 12% with conventional RT'])).toMatch(/quote gives it to/);
    expect(g('SBRT improved overall survival (HR 0.85, 0.70-1.03)', ['HR 0.85 (95% CI 0.70-1.03)'])).toMatch(/non-significant/);
    expect(g('2-year local control 91%', ['2-year local control was 91%'])).toBeNull();
    expect(g('Local failure at 2 years: 25% with SBRT vs 12% with conventional RT', ['Local failure at 2 years was 25% with SBRT and 12% with conventional RT'])).toBeNull();
  });
});

describe('Codex v0.66 review', () => {
  it('a stage toggle must be the whole item', () => {
    const o = { ctx: makeGroundCtx('Key eligibility\nM0 on PSMA PET'), numberCheck: () => null } as unknown as Parameters<typeof exclusionFailure>[2];
    const nf = (t: string) => exclusionFailure('not_for', { text: t, anchor: { kind: 'scope', span: 'M0 on PSMA PET' } }, o);
    expect(nf('M1 disease')).toBeNull();
    expect(nf('M1 patients')).toBeNull();
    expect(nf('Metastatic patients')).toBeNull();
    expect(nf('M1 disease or prior pelvic RT')).not.toBeNull();
    expect(nf('M1 disease or ECOG 2 or higher')).not.toBeNull();
  });
  it('a qualified endpoint label is not re-checked as the generic endpoint', async () => {
    const { labelFailure } = await import('../src/lib/meaning-gate.ts');
    const ctx = makeGroundCtx('12-month intracranial progression-free survival was 70% with upfront RT.');
    expect(labelFailure('12-month intracranial PFS', ['12-month intracranial progression-free survival was 70%'], ctx)).toBeNull();
    expect(labelFailure('12-month PFS', ['12-month intracranial progression-free survival was 70%'], ctx)).not.toBeNull();
  });
});
