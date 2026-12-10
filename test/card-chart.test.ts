// v0.65: chart geometry (card-chart.ts) and the chart colour tokens.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { linX, logX, forestDomain, renderChartSvg, remeasureChart, chartSeries, nowrapRuns, unbreakableHtml } from '../src/lib/card-chart.ts';
import { VERDICT_COLOR } from '../src/lib/verdict.ts';
import type { CardChart } from '../src/lib/card-brief.ts';

describe('axes', () => {
  it('linear and log axes map values to x', () => {
    const X = linX(0, 100, 120, 326);
    expect(X(0)).toBe(120);
    expect(X(100)).toBe(326);
    expect(X(50)).toBe(223);
    const L = logX(1, 64, 12, 322);
    expect(L(1)).toBe(12);
    expect(L(64)).toBeCloseTo(322);
    expect(L(8)).toBeCloseTo(167);
  });

  it('the forest domain holds every interval and the no-effect line', () => {
    expect(forestDomain([{ lo: 1.2, hi: 15 }, { lo: 1.3, hi: 59.4 }])).toEqual({ lo: 1, hi: 64, ticks: [1, 2, 4, 8, 16, 32, 64] });
    const d = forestDomain([{ lo: 0.48, hi: 0.79 }]);
    expect(d.lo).toBe(0.25);
    expect(d.hi).toBe(1);
  });
});

const bars: CardChart = {
  kind: 'arm_bars',
  title: 't',
  caption: null,
  groups: [{ label: { text: 'g' }, stat: null, note: null, rows: [{ arm: 'A', value: 28, display: '28.0%' }, { arm: 'B', value: 21.3, display: '21.3%' }] }],
};

describe('drawing re-measures to the data', () => {
  it('bars: x = axis(0), x + width = axis(v)', () => {
    const svg = renderChartSvg(bars)!;
    expect(remeasureChart(svg)).toEqual([]);
    const bad = svg.replace(/(data-v="28"[^>]*width=")[\d.]+/, '$199');
    expect(remeasureChart(bad).join('\n')).toMatch(/bar A drawn to/);
  });

  it('dose rows: the no-data zone ends at its printed edge; an outside value is hollow with a dagger', () => {
    const c: CardChart = {
      kind: 'dose_rows', title: 't', caption: null, unit: 'Gy', domain: [60, 110], ticks: [60, 80, 100], zone: { edge: 80 }, axis_label: null,
      groups: [{ label: 'g', rows: [{ arm: 'Low', value: 71, display: '71', conv: '31.7 Gy/5 fx', outside: true }, { arm: 'High', value: 97, display: '97', conv: '37.6 Gy/5 fx', outside: false }] }],
    };
    const svg = renderChartSvg(c, { uid: 'x' })!;
    expect(remeasureChart(svg)).toEqual([]);
    expect(svg).toMatch(/class="dot [ab] hollow"[^>]*data-v="71"/);
    expect(svg).toMatch(/71 Gy†/);
    expect(remeasureChart(svg.replace(/(data-mark="zone"[^>]*width=")[\d.]+/, '$110')).join('\n')).toMatch(/no-data zone does not end at 80/);
  });

  it('range axis: a bound is an arrow that starts at the bound, a CI is a band', () => {
    const c: CardChart = {
      kind: 'range_axis', title: 't', caption: null, label: 'l',
      ci: { lo: 31, hi: 95, display: '95% CI 31%–95%' },
      bound: { value: 50, display: 'Model: more than 50%', dir: 'gt' },
      ref: { value: 33, display: 'Nelson 2009 proposed 33%' },
    };
    const svg = renderChartSvg(c)!;
    expect(remeasureChart(svg)).toEqual([]);
    expect(svg).not.toMatch(/data-mark="point"/);
    expect(remeasureChart(svg.replace(/(data-mark="bound"[^>]*d="M)[\d.]+/, '$1200')).join('\n')).toMatch(/bound arrow does not start at 50/);
  });

  it('forest: point and interval on the log axis', () => {
    const c: CardChart = {
      kind: 'ratio_forest', title: 't', caption: null,
      rows: [{ label: { text: 'U' }, sub: null, warn: null, est: 4.2, lo: 1.2, hi: 15, display: 'OR 4.2 (1.2–15.0)' }],
    };
    const svg = renderChartSvg(c)!;
    expect(remeasureChart(svg)).toEqual([]);
    expect(remeasureChart(svg.replace(/(data-mark="point"[^>]*x=")[\d.]+/, '$150')).join('\n')).toMatch(/point drawn at/);
  });

  it('icon array: one cell per printed count, failures as crosses', () => {
    const c: CardChart = {
      kind: 'icon_array', title: 't', caption: null,
      groups: [{ label: 'g', right: { text: '10/11' }, items: [{ kind: 'ok', count: 10 }, { kind: 'fail', count: 1 }] }],
    };
    const svg = renderChartSvg(c)!;
    expect(remeasureChart(svg)).toEqual([]);
    expect((svg.match(/class="cell ok"/g) ?? []).length).toBe(10);
    expect((svg.match(/class="cell fail failc"/g) ?? []).length).toBe(1);
  });

  it('an abstaining chart draws nothing', () => {
    expect(renderChartSvg({ kind: 'abstain', reason: 'No chart.' })).toBeNull();
  });
});

describe('series', () => {
  it('two arms get the two arm colours in design order; three or a panel get one hue', () => {
    const s = chartSeries(bars, ['B', 'A'], 'trial');
    expect(s('B')).toEqual({ cls: 'a', shape: 'circle' });
    expect(s('A')).toEqual({ cls: 'b', shape: 'square' });
    expect(chartSeries(bars, [], 'consensus')('A').cls).toBe('o');
  });
});

describe('unbreakable runs (HTML only)', () => {
  it('wraps a number + unit and a range, escapes the rest', () => {
    expect(unbreakableHtml('36.25 Gy in 12–36 months <x>')).toBe('<span class="nw">36.25 Gy</span> in <span class="nw">12–36</span> months &lt;x&gt;');
    expect(nowrapRuns('T3a–T4')).toBe('<span class="nw">T3a–T4</span>');
  });
});

describe('colour tokens', () => {
  const base = readFileSync(resolve(process.cwd(), 'src/layouts/Base.astro'), 'utf8');
  const card = readFileSync(resolve(process.cwd(), 'src/components/StudyCard.astro'), 'utf8');
  const block = (sel: string) => {
    const i = base.indexOf(`${sel} {`);
    return base.slice(i, base.indexOf('}', i));
  };
  const tokens = (body: string) => Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})/g)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
  const verdictHues = new Set([
    ...Object.values(VERDICT_COLOR).map((v) => v.toLowerCase()),
    ...[...card.matchAll(/--verdict-color:\s*(#[0-9a-fA-F]{3,6})/g)].map((m) => m[1]!.toLowerCase()),
  ]);

  for (const sel of [':root', ":root[data-theme='light']"]) {
    it(`${sel}: arm, ordinal and failure tokens are pairwise different and never a verdict hue`, () => {
      const t = tokens(block(sel));
      const keys = ['arm-a', 'arm-b', 'ord', 'fail'];
      const vals = keys.map((k) => t[k]);
      expect(vals.every(Boolean), JSON.stringify(t)).toBe(true);
      expect(new Set(vals).size).toBe(4);
      for (const v of vals) expect(verdictHues.has(v!)).toBe(false);
      for (const k of ['band', 'track', 'grid', 'zone', 'warn']) expect(t[k], k).toBeTruthy();
    });
  }
});

describe('dose rows do not repeat a unit the value already carries (holdout build)', () => {
  it('prints "25.6 Gy", never "25.6 Gy Gy"', async () => {
    const { renderChartSvg } = await import('../src/lib/card-chart.ts');
    const svg = renderChartSvg({
      kind: 'dose_rows', title: 't', caption: null, unit: 'Gy', domain: [20, 50], ticks: [20, 50], zone: null, axis_label: null,
      groups: [{ label: '1-year LC', rows: [
        { arm: 'LC 50%', value: 25.6, display: '25.6 Gy', conv: '', outside: false },
        { arm: 'LC 60%', value: 40.7, display: '40.7', conv: '', outside: false },
      ] }],
    } as never, { cardKind: 'modelling' }) ?? '';
    expect(svg).not.toMatch(/Gy Gy/);
    expect(svg).toMatch(/40\.7 Gy/);
    expect(svg).toMatch(/25\.6 Gy/);
  });
});

describe('long arm names stack instead of pushing the plot off the chart (Codex)', () => {
  it('keeps positive bar widths and a clean re-measure', async () => {
    const { renderChartSvg, remeasureChart } = await import('../src/lib/card-chart.ts');
    const svg = renderChartSvg({
      kind: 'arm_bars', title: 't', caption: null,
      groups: [{ label: { text: 'Grade 2+ GI' }, stat: null, note: null, rows: [
        { arm: 'Radiotherapy plus androgen-deprivation therapy', value: 28, display: '28.0%' },
        { arm: 'Radiotherapy alone', value: 21.3, display: '21.3%' },
      ] }],
    } as never, { cardKind: 'trial' }) ?? '';
    expect(svg).not.toMatch(/width="-/);
    expect(remeasureChart(svg)).toEqual([]);
  });
});

describe('noninferiority margin', () => {
  it('draws the margin where its value sits, and the re-measure checks it', async () => {
    const { renderChartSvg, remeasureChart } = await import('../src/lib/card-chart.ts');
    const svg = renderChartSvg({
      kind: 'ratio_forest', title: 'HR', caption: null,
      rows: [{ label: { text: 'Overall' }, sub: null, warn: null, est: 0.89, lo: 0.66, hi: 1.19, display: '0.89 (0.66-1.19)' }],
      margin: { value: 1.44, label: { text: 'Noninferiority margin HR 1.44' } },
    } as never)!;
    expect(svg).toMatch(/data-mark="margin" data-v="1.44"/);
    expect(remeasureChart(svg)).toEqual([]);
  });
});
