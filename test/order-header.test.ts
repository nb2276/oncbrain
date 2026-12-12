// Full run 2026-12-11, 2026-09-23 (DCIS boost pooled analysis): an arm-order
// bracket before value pairs binds each pair in that order; a swap, a
// reversed header, broken alternation or an arm between refuses.
import { describe, it, expect } from 'vitest';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';

const arms = [{ name: 'Boost', aliases: ['boost group'] }, { name: 'No boost', aliases: ['no-boost group'] }];
const src = 'For the entire cohort, the boost was associated with lower IBTR (HR, 0.73; 95% CI, 0.57-0.94; P = .01) and with IBTR-free survival (boost vs no-boost groups) of 97.1% (95% CI, 0.96-0.98) vs 96.3% (95% CI, 0.95-0.97) at 5 years, 94.1% (95% CI, 0.93-0.95) vs 92.5% (95% CI, 0.91-0.94) at 10 years, and 91.6% (95% CI, 0.90-0.93) vs 88.0% (95% CI, 0.85-0.91) at 15 years.';
const q = ['IBTR-free survival (boost vs no-boost groups)', '94.1% (95% CI, 0.93-0.95) vs 92.5% (95% CI, 0.91-0.94) at 10 years'];
const TRUE = '10-year IBTR-free survival was 94.1% with boost vs 92.5% with no boost.';
const run = (text: string, qs: string[], s = src) => armFailure(text, qs, arms, true, makeGroundCtx(s), true);

describe('an arm-order bracket before value pairs', () => {
  it('binds each "x vs y" pair in the bracket order', () => {
    expect(run(TRUE, q)).toBeNull();
    expect(run('15-year IBTR-free survival was 91.6% with boost vs 88.0% with no boost.', ['IBTR-free survival (boost vs no-boost groups)', '91.6% (95% CI, 0.90-0.93) vs 88.0% (95% CI, 0.85-0.91) at 15 years'])).toBeNull();
  });
  it('refuses the swap and a reversed header', () => {
    expect(run('10-year IBTR-free survival was 92.5% with boost vs 94.1% with no boost.', q)).not.toBeNull();
    const rev = (x: string) => x.replace('boost vs no-boost', 'no-boost vs boost');
    expect(run(TRUE, q.map(rev), rev(src))).not.toBeNull();
  });
  it('reads nothing when the pairs do not alternate or an arm is named between', () => {
    expect(run(TRUE, q, src.replace('and 91.6% (95% CI, 0.90-0.93) vs 88.0%', 'and 91.6% (95% CI, 0.90-0.93), 88.0%'))).not.toBeNull();
    expect(run(TRUE, q, src.replace('at 5 years, 94.1%', 'at 5 years; in the boost group 94.1%'))).not.toBeNull();
  });
});
