// v0.65: the card's one chart, as pure geometry and an SVG string.
//
// Pure functions only, like effect-size.ts: the same input gives the same
// markup, so a test can re-measure every mark from its drawn attributes
// (remeasureChart) and a share-image renderer could reuse it. CardChart.astro
// only wraps the string in a figure with a caption and the Copy result button.
//
// Drawing rules (spec section 5):
//   - one zero-anchored 0-100 axis for every proportion; arm name, swatch and
//     value on every row;
//   - a CI is a band; a printed bound is an arrow that STARTS at the bound,
//     never a point; a cited reference is a dashed line labelled in the
//     source's words;
//   - a value outside the studied range is a hollow mark with a dagger; the
//     no-data zone runs from the axis start to the printed edge;
//   - forest: log axis, every tick labelled, a dashed no-effect tick inside the
//     mark row only;
//   - counts: one cell per printed count; a failure is a cross in --fail;
//   - colours come from CSS classes (theme tokens), never a hex, and never a
//     verdict hue.
// Every mark carries data-mark / data-v (or data-lo / data-hi) and a <title>
// with its printed value, so remeasureChart can prove the drawing.

import { gText, numbersIn } from './grounded-text.ts';
import type { CardChart, BarGroup, DoseGroup } from './card-brief.ts';

export const CHART_W = 330;

/** Series style for an arm: a/b for a two-arm comparison, ord otherwise. */
export type Series = { cls: 'a' | 'b' | 'o'; shape: 'circle' | 'square' };

const esc = (s: string) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const UNIT_RE = /\d+(?:\.\d+)? (?:Gy10|Gy|fx|months|mo|ng\/mL|cc|weeks|years)(?![\w])/g;
const RANGE_RE = /[\w.]*\d\w*[–-]\w*\d[\w.]*/g;

/**
 * A number and its unit ("36.25 Gy") and a number range ("12–36", "T3a–T4")
 * never break across a line: each such run is wrapped in a nowrap span. For
 * ALREADY-ESCAPED HTML text (no tags). HTML only: SVG text does not wrap, and
 * the copy text stays plain. (A no-break space or word joiner would do it in
 * plain text, but Newsreader has no glyph for either and the fallback font
 * draws a wide gap.)
 */
export function nowrapRuns(escaped: string): string {
  const s = String(escaped);
  const spans: Array<[number, number]> = [];
  for (const re of [UNIT_RE, RANGE_RE]) {
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) spans.push([m.index!, m.index! + m[0].length]);
  }
  spans.sort((x, y) => x[0] - y[0]);
  let out = '';
  let at = 0;
  for (const [x, y] of spans) {
    if (x < at) continue;
    out += s.slice(at, x) + `<span class="nw">${s.slice(x, y)}</span>`;
    at = y;
  }
  return out + s.slice(at);
}

/** Plain text to escaped HTML with unbreakable number runs. */
export function unbreakableHtml(text: string): string {
  return nowrapRuns(esc(String(text)));
}
const E = (s: string) => esc(s);

/**
 * Estimated text width at a font size, in px. A character-class table for the
 * Newsreader serif (the prototype's measure, checked in a real browser at 390
 * and 760). Estimates, so layouts leave slack.
 */
export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const c of String(s)) {
    if ('MW%'.includes(c)) w += 0.82;
    else if (/[A-Z]/.test(c)) w += 0.64;
    else if (/\d/.test(c)) w += 0.53;
    else if ('mw'.includes(c)) w += 0.74;
    else if ("il.,:;|!'’".includes(c)) w += 0.26;
    else if (c === ' ') w += 0.25;
    else if ('≥≤–—+×=<>'.includes(c)) w += 0.56;
    else w += 0.47;
  }
  return w * size * (bold ? 1.07 : 1) * 1.12;
}

export function wrapText(s: string, size: number, maxw: number, bold = false): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${word}` : word;
    if (textWidth(t, size, bold) > maxw && line) {
      out.push(line);
      line = word;
    } else line = t;
  }
  if (line) out.push(line);
  return out;
}

/** A linear axis: value to x. */
export function linX(lo: number, hi: number, x0: number, x1: number): (v: number) => number {
  return (v) => x0 + ((x1 - x0) * (v - lo)) / (hi - lo);
}
/** A log axis: value to x. */
export function logX(lo: number, hi: number, x0: number, x1: number): (v: number) => number {
  const L0 = Math.log(lo);
  const L1 = Math.log(hi);
  return (v) => x0 + ((x1 - x0) * (Math.log(v) - L0)) / (L1 - L0);
}

/** Powers-of-two log domain that holds every interval and the no-effect line 1. */
export function forestDomain(rows: Array<{ lo: number; hi: number }>): { lo: number; hi: number; ticks: number[] } {
  const minLo = Math.min(1, ...rows.map((r) => r.lo));
  const maxHi = Math.max(1, ...rows.map((r) => r.hi));
  const lo = 2 ** Math.floor(Math.log2(minLo));
  const hi = 2 ** Math.ceil(Math.log2(maxHi));
  const ticks: number[] = [];
  for (let t = lo; t <= hi * 1.0001; t *= 2) ticks.push(t);
  return { lo, hi: hi === lo ? lo * 2 : hi, ticks };
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
const tickLabel = (t: number) => (t < 1 ? String(Number(t.toPrecision(3))) : String(t));

function T(x: number, y: number, s: string, size = 12.5, cls = '', anchor: 'start' | 'middle' | 'end' = 'start', weight?: number, extra = ''): string {
  return `<text x="${f1(x)}" y="${f1(y)}" font-size="${size}"${weight ? ` font-weight="${weight}"` : ''}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${cls ? ` class="${cls}"` : ''}${extra}>${E(s)}</text>`;
}

function swatch(x: number, cy: number, s: Series): string {
  return s.shape === 'square'
    ? `<rect class="sw ${s.cls}" x="${f1(x)}" y="${f1(cy - 4.5)}" width="9" height="9"/>`
    : `<circle class="sw ${s.cls}" cx="${f1(x + 4.5)}" cy="${f1(cy)}" r="4.8"/>`;
}

const MAX_X0 = Math.round(CHART_W * 0.55);

function svg(h: number, body: string, title: string): string {
  return `<svg class="cc-svg" viewBox="0 0 ${CHART_W} ${Math.ceil(h)}" width="${CHART_W}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${body}</svg>`;
}

const pctTick = (t: number) => (t === 100 ? '100%' : String(t));

function armBars(c: { title: string; groups: BarGroup[] }, series: (arm: string) => Series): string {
  const rows = c.groups.flatMap((g) => g.rows);
  let X0 = Math.max(120, Math.ceil(Math.max(...rows.map((r) => 15 + textWidth(r.arm, 12.5) + 12 + textWidth(r.display, 13.5, true)))) + 8);
  // A long arm name ("Radiotherapy plus androgen-deprivation therapy") would
  // push the plot start past its end and draw negative-width bars (Codex). Past
  // MAX_X0 the label goes on its own wrapped line above its bar.
  const stacked = X0 > MAX_X0;
  if (stacked) X0 = Math.ceil(15 + Math.max(...rows.map((r) => textWidth(r.display, 13.5, true))) + 20);
  const X1 = CHART_W - 4;
  const X = linX(0, 100, X0, X1);
  let out = `<g data-axis="lin" data-lo="0" data-hi="100" data-x0="${X0}" data-x1="${X1}"></g>`;
  let y = 0;
  for (const g of c.groups) {
    const stat = gText(g.stat);
    const sw = stat ? textWidth(stat, 12) + 10 : 0;
    const lines = wrapText(gText(g.label), 12.5, CHART_W - sw, true);
    lines.forEach((ln, i) => (out += T(0, y + 12 + i * 16, ln, 12.5, 'gl', 'start', 600)));
    if (stat) out += T(CHART_W, y + 12, stat, 12, 'mu', 'end');
    y += 4 + 16 * lines.length;
    const top = y;
    let band = '';
    for (const r of g.rows) {
      const s = series(r.arm);
      if (stacked) {
        const labelLines = wrapText(r.arm, 12.5, CHART_W - 15);
        labelLines.forEach((ln, i) => (band += T(15, y + 12 + i * 15, ln, 12.5, 'an')));
        band += swatch(0, y + 7.5, s);
        y += 15 * labelLines.length;
      }
      const cy = y + 10;
      if (!stacked) {
        band += swatch(0, cy - 1, s);
        band += T(15, cy + 3.5, r.arm, 12.5, 'an');
      }
      band += T(X0 - 8, cy + 4, r.display, 13.5, 'val', 'end', 650, ` data-arm="${esc(r.arm)}"`);
      band += `<rect class="track" x="${X0}" y="${f1(cy - 6)}" width="${X1 - X0}" height="10"/>`;
      band += `<rect class="bar ${s.cls}" data-mark="bar" data-v="${r.value}" data-arm="${esc(r.arm)}" x="${X0}" y="${f1(cy - 6)}" width="${f2(X(r.value) - X0)}" height="10"><title>${esc(r.arm)}: ${esc(r.display)}</title></rect>`;
      y += 19;
    }
    for (const t of [50, 100]) out += `<line class="grid" x1="${f1(X(t))}" x2="${f1(X(t))}" y1="${top + 1}" y2="${y - 3}" stroke-dasharray="2 3"/>`;
    out += `<line class="axis" x1="${X0}" x2="${X0}" y1="${top + 1}" y2="${y - 3}"/>`;
    out += band;
    const note = gText(g.note);
    if (note) {
      for (const ln of wrapText(note, 11.5, CHART_W)) {
        out += T(0, y + 9, ln, 11.5, 'mu');
        y += 15;
      }
    }
    y += 7;
  }
  y += 4;
  for (const t of [0, 50, 100]) out += T(X(t), y, pctTick(t), 10.5, 'mu tick', t === 0 ? 'start' : t === 100 ? 'end' : 'middle');
  return svg(y + 4, out, c.title);
}

function doseRows(
  c: { title: string; unit: string; domain: [number, number]; ticks: number[]; zone: { edge: number } | null; groups: DoseGroup[]; axis_label: { text: string } | null },
  series: (arm: string) => Series,
  uid: string,
): string {
  const [lo, hi] = c.domain;
  const short = (n: string) => n.replace(/ risk$/i, '');
  const all = c.groups.flatMap((g) => g.rows);
  let X0 = Math.ceil(15 + Math.max(...all.map((r) => Math.max(textWidth(short(r.arm), 12.5), textWidth(`${r.conv}†`, 12, true)))) + 16);
  // Same protection as the bars: past MAX_X0 the arm name stacks above its row.
  const stacked = X0 > MAX_X0;
  if (stacked) X0 = Math.ceil(15 + Math.max(16, ...all.map((r) => textWidth(`${r.conv}†`, 12, true))) + 16);
  const X1 = CHART_W - 10;
  const X = linX(lo, hi, X0, X1);
  let out = `<g data-axis="lin" data-lo="${lo}" data-hi="${hi}" data-x0="${X0}" data-x1="${X1}"></g>`;
  let y = 0;
  let zoneTop: number | null = null;
  let marks = '';
  for (const g of c.groups) {
    out += T(0, y + 12, g.label, 12.5, 'gl', 'start', 600);
    // A group's significance note sits on its heading row, right-aligned, as on
    // the bar chart ("model P = .096, not significant").
    const stat = gText(g.stat ?? null);
    if (stat) out += T(CHART_W, y + 12, stat, 11.5, 'mu', 'end');
    y += 20;
    if (zoneTop === null) zoneTop = y;
    for (const r of g.rows) {
      const s = series(r.arm);
      if (stacked) {
        const labelLines = wrapText(short(r.arm), 12.5, CHART_W - 15);
        labelLines.forEach((ln, i) => (out += T(15, y + 12 + i * 15, ln, 12.5, 'an')));
        out += swatch(0, y + 7.5, s);
        // Room for the value label above the dot, under the arm label
        // (holdout round 6: "50 Gy" printed over "Authors: risk under ten percent").
        y += 15 * labelLines.length;
      }
      const cy = y + 18;
      if (!stacked) {
        out += swatch(0, cy - 5, s);
        out += T(15, cy - 1, short(r.arm), 12.5, 'an');
      }
      out += T(15, cy + 13, r.conv + (r.outside ? '†' : ''), 12, 'val', 'start', 650, ` data-arm="${esc(r.arm)}"`);
      out += `<line class="grid" x1="${X0}" x2="${X1}" y1="${cy}" y2="${cy}"/>`;
      const cx = X(r.value);
      const hol = r.outside ? ' hollow' : '';
      // The display may already carry the unit ("25.6 Gy"); add it only when
      // it does not, and drop the conversion when there is none.
      const withUnit = new RegExp(`\\b${c.unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i').test(r.display.trim())
        ? r.display.trim()
        : `${r.display} ${c.unit}`;
      const tip = `${r.arm}: ${withUnit}${r.conv ? `, ${r.conv}` : ''}${r.outside ? ', below the doses studied' : ''}`;
      marks +=
        s.shape === 'square'
          ? `<rect class="dot ${s.cls}${hol}" data-mark="point" data-v="${r.value}" data-arm="${esc(r.arm)}" x="${f2(cx - 5)}" y="${cy - 5}" width="10" height="10"><title>${esc(tip)}</title></rect>`
          : `<circle class="dot ${s.cls}${hol}" data-mark="point" data-v="${r.value}" data-arm="${esc(r.arm)}" cx="${f2(cx)}" cy="${cy}" r="5.4"><title>${esc(tip)}</title></circle>`;
      // Keep the value label inside the plot: centred on the dot, but pinned to
      // the plot edge when it would run into the arm labels or off the chart
      // (holdout round 3: "50 Gy" over the liver arm label).
      const vlabel = `${withUnit}${r.outside ? '†' : ''}`;
      const vw = textWidth(vlabel, 10.5);
      marks += cx - vw / 2 < X0
        ? T(X0, cy - 9, vlabel, 10.5, 'mu', 'start')
        : cx + vw / 2 > CHART_W
          ? T(CHART_W, cy - 9, vlabel, 10.5, 'mu', 'end')
          : T(cx, cy - 9, vlabel, 10.5, 'mu', 'middle');
      y += 36;
    }
    y += 4;
  }
  if (c.zone && zoneTop !== null) {
    out += `<defs><pattern id="hatch-${uid}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="zone-bg" width="6" height="6"/><line class="zone-line" x1="0" y1="0" x2="0" y2="6"/></pattern></defs>`;
    out += `<rect class="zone" fill="url(#hatch-${uid})" data-mark="zone" data-v="${c.zone.edge}" x="${X0}" y="${zoneTop}" width="${f2(X(c.zone.edge) - X0)}" height="${y - zoneTop - 4}"><title>No cohort dosed below about ${c.zone.edge} ${esc(c.unit)}</title></rect>`;
  }
  out += marks;
  out += `<line class="axis" x1="${X0}" x2="${X1}" y1="${y - 2}" y2="${y - 2}"/>`;
  for (const t of c.ticks) out += T(X(t), y + 11, String(t), 10.5, 'mu tick', 'middle');
  let h = y + 16;
  if (c.axis_label) {
    for (const ln of wrapText(c.axis_label.text, 11, CHART_W)) {
      out += T(0, h + 11, ln, 11, 'mu');
      h += 15;
    }
  }
  return svg(h + 4, out, c.title);
}

function rangeAxis(
  c: Extract<CardChart, { kind: 'range_axis' }>,
): string {
  const X0 = 6;
  const X1 = CHART_W - 8;
  const X = linX(0, 100, X0, X1);
  let out = `<g data-axis="lin" data-lo="0" data-hi="100" data-x0="${X0}" data-x1="${X1}"></g>`;
  out += T(0, 12, c.label, 12.5, 'gl', 'start', 600);
  if (c.ref) out += `<line class="refl" data-mark="ref" data-v="${c.ref.value}" x1="${f2(X(c.ref.value))}" x2="${f2(X(c.ref.value))}" y1="24" y2="84" stroke-dasharray="3 3"><title>${esc(c.ref.display)}</title></line>`;
  out += `<rect class="track" x="${X0}" y="40" width="${X1 - X0}" height="12"/>`;
  if (c.ci) {
    const anchorEnd = X(c.ci.hi) > CHART_W - 40;
    out += T(anchorEnd ? X(c.ci.hi) : X(c.ci.lo), 34, c.ci.display, 11.5, 'mu', anchorEnd ? 'end' : 'start');
    out += `<rect class="band" data-mark="interval" data-lo="${c.ci.lo}" data-hi="${c.ci.hi}" x="${f2(X(c.ci.lo))}" y="40" width="${f2(X(c.ci.hi) - X(c.ci.lo))}" height="12"><title>${esc(c.ci.display)}</title></rect>`;
  }
  if (c.bound) {
    const ax = X(c.bound.value);
    const dir = c.bound.dir === 'gt' ? 1 : -1;
    const tw = textWidth(c.bound.display, 12.5, true);
    const tx = dir > 0 ? Math.min(ax, CHART_W - tw) : Math.max(ax - tw, 0);
    out += T(tx, 68, c.bound.display, 12.5, 'val', 'start', 650);
    const len = 78 * dir;
    out += `<path class="bound" data-mark="bound" data-v="${c.bound.value}" data-dir="${c.bound.dir}" d="M${f2(ax)} 70 v12 M${f2(ax)} 76 H${f2(ax + len)} M${f2(ax + len - 6 * dir)} 71.5 L${f2(ax + len)} 76 L${f2(ax + len - 6 * dir)} 80.5"><title>${esc(c.bound.display)} (a bound, not a point)</title></path>`;
  }
  if (c.ref) {
    const rx = X(c.ref.value);
    const tw = textWidth(c.ref.display, 12);
    out += rx + 5 + tw <= CHART_W ? T(rx + 5, 98, c.ref.display, 12, 'an') : T(rx - 5, 98, c.ref.display, 12, 'an', 'end');
  }
  out += `<line class="axis" x1="${X0}" x2="${X1}" y1="106" y2="106"/>`;
  for (const t of [0, 50, 100]) out += T(X(t), 119, pctTick(t), 10.5, 'mu tick', t === 0 ? 'start' : t === 100 ? 'end' : 'middle');
  return svg(124, out, c.title);
}

function ratioForest(c: Extract<CardChart, { kind: 'ratio_forest' }>, emarkFirst: boolean): string {
  const X0 = 12;
  const X1 = CHART_W - 8;
  const margin = c.margin && c.margin.value > 0 ? c.margin : null;
  const dom = forestDomain(margin ? [...c.rows, { lo: margin.value, hi: margin.value }] : c.rows);
  const X = logX(dom.lo, dom.hi, X0, X1);
  let out = `<g data-axis="log" data-lo="${dom.lo}" data-hi="${dom.hi}" data-x0="${X0}" data-x1="${X1}"></g>`;
  let y = 0;
  const marginTop = y;
  c.rows.forEach((r, i) => {
    const label = gText(r.label);
    // The label wraps in the room the value leaves; a long value takes its own
    // line (holdout round 6: "Urethra Dmax ≥ 47 Gy, late ≥ grade 2 urinary"
    // printed over "OR 4.2, 95% CI: 1.2–15.0" at phone width).
    const valW = textWidth(r.display, 12.5, true);
    const ownLine = CHART_W - valW - 10 < CHART_W * 0.45;
    const lines = wrapText(label, 12.5, ownLine ? CHART_W : CHART_W - valW - 10, true);
    lines.forEach((ln, k) => (out += T(0, y + 12 + k * 15, ln, 12.5, 'gl', 'start', 600)));
    if (ownLine) {
      out += T(CHART_W, y + 12 + lines.length * 15, r.display, 12.5, 'val', 'end', 650, ` data-arm="${esc(label)}"`);
      y += 15 * lines.length;
    } else {
      out += T(CHART_W, y + 12, r.display, 12.5, 'val', 'end', 650, ` data-arm="${esc(label)}"`);
      y += 15 * (lines.length - 1);
    }
    if (r.sub) out += T(0, y + 26, gText(r.sub), 11, 'mu');
    y += r.sub ? 29 : 16;
    if (r.warn) {
      out += T(0, y + 9, `⚠ ${gText(r.warn)}`, 11, 'wn');
      y += 15;
    }
    const cy = y + 8;
    out += `<g class="frow${emarkFirst && i === 0 ? ' frow-primary' : ''}">`;
    out += `<line class="refl" x1="${f2(X(1))}" x2="${f2(X(1))}" y1="${cy - 6}" y2="${cy + 6}" stroke-dasharray="2 2"/>`;
    out += `<line class="ci" data-mark="interval" data-lo="${r.lo}" data-hi="${r.hi}" x1="${f2(X(r.lo))}" x2="${f2(X(r.hi))}" y1="${cy}" y2="${cy}"><title>95% CI ${r.lo} to ${r.hi}</title></line>`;
    out += `<rect class="est" data-mark="point" data-v="${r.est}" x="${f2(X(r.est) - 4.5)}" y="${cy - 4.5}" width="9" height="9"><title>${esc(r.display)}</title></rect>`;
    out += '</g>';
    y += 20;
  });
  if (margin) {
    // The noninferiority margin: a dashed line through every row, labelled
    // under the axis so it never collides with a row label.
    const mx = X(margin.value);
    out += `<line class="margin" data-mark="margin" data-v="${margin.value}" x1="${f2(mx)}" x2="${f2(mx)}" y1="${marginTop}" y2="${y}" stroke-dasharray="5 3"><title>${esc(gText(margin.label))}</title></line>`;
  }
  out += `<line class="axis" x1="${X0}" x2="${X1}" y1="${y}" y2="${y}"/>`;
  for (const t of dom.ticks) out += T(X(t), y + 13, tickLabel(t), 10.5, 'mu tick', 'middle');
  if (margin) {
    const lbl = `┆ ${gText(margin.label)}`;
    const w = textWidth(lbl, 11);
    const lx = Math.min(Math.max(X(margin.value) - w / 2, 0), CHART_W - w);
    out += T(lx, y + 29, lbl, 11, 'mu');
    return svg(y + 34, out, c.title);
  }
  return svg(y + 18, out, c.title);
}

function iconArray(c: Extract<CardChart, { kind: 'icon_array' }>): string {
  const P = 21;
  const R = 8;
  let out = '';
  let y = 0;
  const perRow = Math.floor((CHART_W - 2) / P);
  for (const g of c.groups) {
    out += T(0, y + 12, g.label, 12.5, 'gl', 'start', 600);
    out += T(CHART_W, y + 12, gText(g.right), 12.5, 'val', 'end', 650);
    y += 19;
    let i = 0;
    for (const it of g.items) {
      out += `<g data-mark="cells" data-kind="${it.kind}" data-count="${it.count}">`;
      for (let k = 0; k < it.count; k++) {
        const cx = R + 1 + (i % perRow) * P;
        const cy = y + R + 1 + Math.floor(i / perRow) * P;
        out +=
          it.kind === 'ok'
            ? `<circle class="cell ok" cx="${cx}" cy="${cy}" r="${R}"><title>Controlled</title></circle>`
            : `<circle class="cell fail failc" cx="${cx}" cy="${cy}" r="${R}"><title>Failed</title></circle><path class="failx" d="M${cx - 4} ${cy - 4}l8 8M${cx + 4} ${cy - 4}l-8 8"/>`;
        i++;
      }
      out += '</g>';
    }
    y += (Math.ceil(Math.max(i, 1) / perRow) - 1) * P + 2 * R + 12;
  }
  out += `<circle class="leg ok" cx="5" cy="${y + 4}" r="4.6"/>` + T(14, y + 8, 'controlled', 11.5, 'mu');
  const lx = 14 + textWidth('controlled', 11.5) + 16;
  out += `<circle class="leg failc" cx="${f1(lx + 5)}" cy="${y + 4}" r="4.6"/><path class="failx" d="M${f1(lx + 2.6)} ${y + 1.6}l4.8 4.8M${f1(lx + 7.4)} ${y + 1.6}l-4.8 4.8"/>`;
  out += T(lx + 14, y + 8, 'failed', 11.5, 'mu');
  return svg(y + 13, out, c.title);
}

/**
 * Series for each charted arm. Two named arms of a comparison get the two arm
 * colours (first circle, second square), in the design brief's order when it
 * lists them. Unordered groups (three or more, or a consensus panel's levels)
 * share one hue: colour would imply an order the data does not have.
 */
export function chartSeries(chart: CardChart, armOrder: string[], cardKind: string): (arm: string) => Series {
  const names: string[] = [];
  const push = (n: string) => {
    if (!names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
  };
  if (chart.kind === 'arm_bars') chart.groups.forEach((g) => g.rows.forEach((r) => push(r.arm)));
  if (chart.kind === 'dose_rows') chart.groups.forEach((g) => g.rows.forEach((r) => push(r.arm)));
  const ordered = armOrder.filter((a) => names.some((n) => n.toLowerCase() === a.toLowerCase()));
  const order = ordered.length === names.length ? ordered : names;
  const paired = order.length === 2 && cardKind !== 'consensus';
  return (arm) => {
    const i = order.findIndex((n) => n.toLowerCase() === arm.toLowerCase());
    if (!paired || i < 0) return { cls: 'o', shape: 'circle' };
    return i === 0 ? { cls: 'a', shape: 'circle' } : { cls: 'b', shape: 'square' };
  };
}

/** The chart as an SVG string, or null for an abstaining chart. */
export function renderChartSvg(chart: CardChart, opts: { armOrder?: string[]; cardKind?: string; uid?: string; emarkFirst?: boolean } = {}): string | null {
  const series = chartSeries(chart, opts.armOrder ?? [], opts.cardKind ?? '');
  switch (chart.kind) {
    case 'abstain':
      return null;
    case 'arm_bars':
      return armBars(chart, series);
    case 'dose_rows':
      return doseRows(chart, series, opts.uid ?? 'c');
    case 'range_axis':
      return rangeAxis(chart);
    case 'ratio_forest':
      return ratioForest(chart, opts.emarkFirst ?? false);
    case 'icon_array':
      return iconArray(chart);
  }
}

// ── re-measure (tests and the layout gate) ───────────────────────────────────

type Attrs = Record<string, string>;
function parseTags(svgText: string): Array<{ tag: string; attrs: Attrs; title: string | null; inner: string }> {
  const out: Array<{ tag: string; attrs: Attrs; title: string | null; inner: string }> = [];
  const re = /<(rect|circle|line|path|g)\b([^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svgText))) {
    const attrs: Attrs = {};
    for (const a of m[2]!.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]!] = a[2]!;
    let title: string | null = null;
    let inner = '';
    if (m[3] !== '/' && m[1] !== 'g') {
      const close = svgText.indexOf(`</${m[1]}>`, re.lastIndex);
      inner = close >= 0 ? svgText.slice(re.lastIndex, close) : '';
      const t = /<title>([^<]*)<\/title>/.exec(inner);
      title = t ? t[1]!.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null;
    }
    out.push({ tag: m[1]!, attrs, title, inner });
  }
  return out;
}

/**
 * Re-measure every data mark in a rendered chart from its drawn attributes:
 * bar x = axis(0) and x + width = axis(v); point centre = axis(v); interval
 * ends = axis(lo), axis(hi); reference line, zone edge and bound-arrow start at
 * their values; counted cells = printed count; the mark's title carries its
 * value. Returns one message per mismatch.
 */
export function remeasureChart(svgText: string): string[] {
  const errs: string[] = [];
  const axisTag = /<g data-axis="(lin|log)" data-lo="([\d.]+)" data-hi="([\d.]+)" data-x0="([\d.]+)" data-x1="([\d.]+)"/.exec(svgText);
  const tags = parseTags(svgText);
  const marks = tags.filter((t) => t.attrs['data-mark']);
  if (!axisTag) {
    if (marks.some((t) => t.attrs['data-mark'] !== 'cells')) errs.push('chart has no declared axis');
  }
  const [, kind, lo, hi, x0, x1] = axisTag ?? ['', 'lin', '0', '1', '0', '1'];
  const X = kind === 'log' ? logX(+lo!, +hi!, +x0!, +x1!) : linX(+lo!, +hi!, +x0!, +x1!);
  const close = (a: number, b: number) => Math.abs(a - b) <= 0.6;
  // A plot whose start is at or past its end cannot draw honest marks (Codex:
  // a long arm name drove x0 past x1 and the bars got negative widths).
  if (+x0! >= +x1!) errs.push(`plot start ${x0} is not left of its end ${x1}`);
  for (const t of tags) {
    if (t.attrs.width !== undefined && +t.attrs.width < 0) errs.push(`negative width ${t.attrs.width}`);
  }
  for (const m of marks) {
    const a = m.attrs;
    const k = a['data-mark'];
    if (k === 'bar') {
      const v = +a['data-v']!;
      if (+lo! !== 0) errs.push('bar on an axis that does not start at 0');
      if (!(close(+a.x!, X(0)) && close(+a.x! + +a.width!, X(v)))) errs.push(`bar ${a['data-arm']} drawn to ${f1(+a.x! + +a.width!)}, value ${v} sits at ${f1(X(v))}`);
      if (!numbersIn(m.title ?? '').includes(v)) errs.push(`bar value ${v} not in its label "${m.title}"`);
    } else if (k === 'point') {
      const v = +a['data-v']!;
      const c = a.cx !== undefined ? +a.cx : +a.x! + +a.width! / 2;
      if (!close(c, X(v))) errs.push(`point drawn at ${f1(c)}, value ${v} sits at ${f1(X(v))}`);
      if (!numbersIn(m.title ?? '').includes(v)) errs.push(`point value ${v} not in its label "${m.title}"`);
    } else if (k === 'interval') {
      const l = +a['data-lo']!;
      const h = +a['data-hi']!;
      const s = a.x1 !== undefined ? +a.x1 : +a.x!;
      const e = a.x2 !== undefined ? +a.x2 : +a.x! + +a.width!;
      if (!(close(s, X(l)) && close(e, X(h)))) errs.push(`interval drawn ${f1(s)}-${f1(e)}, values sit ${f1(X(l))}-${f1(X(h))}`);
      const t = numbersIn(m.title ?? '');
      if (!t.includes(l) || !t.includes(h)) errs.push(`interval ends ${l}-${h} not in its label`);
    } else if (k === 'ref' || k === 'margin') {
      const v = +a['data-v']!;
      if (!(close(+a.x1!, X(v)) && close(+a.x2!, X(v)))) errs.push(`${k === 'ref' ? 'reference' : 'margin'} line not at ${v}`);
      if (k === 'margin' && !numbersIn(m.title ?? '').includes(v)) errs.push(`margin ${v} not in its label`);
    } else if (k === 'zone') {
      const v = +a['data-v']!;
      if (!(close(+a.x!, +x0!) && close(+a.x! + +a.width!, X(v)))) errs.push(`no-data zone does not end at ${v}`);
    } else if (k === 'bound') {
      const v = +a['data-v']!;
      const st = /^M([\d.]+)/.exec(a.d ?? '');
      if (!st || !close(+st[1]!, X(v))) errs.push(`bound arrow does not start at ${v}`);
      if (!/bound, not a point/.test(m.title ?? '')) errs.push('bound arrow is not titled as a bound');
    }
  }
  // Counted cells: one drawn cell per printed count.
  for (const g of svgText.matchAll(/<g data-mark="cells" data-kind="(ok|fail)" data-count="(\d+)">([\s\S]*?)<\/g>/g)) {
    const body = g[3]!;
    const n = g[1] === 'ok' ? (body.match(/class="cell ok"/g) ?? []).length : (body.match(/class="cell fail[ "]/g) ?? []).length;
    if (n !== +g[2]!) errs.push(`${n} cells drawn for a printed count of ${g[2]}`);
  }
  return errs;
}
