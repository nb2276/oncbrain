import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The runner's daily cap and approved card counts, run as the script defines
// them: the helper block is cut out of scripts/rerun-corpus.sh, with `date`,
// `sleep` and `say` stubbed so a wait shows up as output instead of a hang.
const script = readFileSync(resolve(process.cwd(), 'scripts/rerun-corpus.sh'), 'utf8');
const block = script.slice(script.indexOf('# The run day'), script.indexOf('# A held or failed date leaves'));

function run(body: string, env: Record<string, string>, perDay: string): string {
  const d = mkdtempSync(join(tmpdir(), 'rerun-cap-'));
  try {
    const log = join(d, 'per-day.txt');
    writeFileSync(log, perDay);
    const stubs = [
      // The stubbed clock: "now" is NOW (YYYY-MM-DD HH:MM); -v-150M moves it back 2h30.
      `date() { if [ "$1" = "-v-150M" ]; then python3 -c 'import datetime,sys;print((datetime.datetime.strptime(sys.argv[1],"%Y-%m-%d %H:%M")-datetime.timedelta(minutes=150)).strftime("%Y-%m-%d"))' "$NOW"; else command date "$@"; fi; }`,
      // sleep advances the clock to the next 02:30 so a cap wait ends.
      `sleep() { echo "slept"; NOW="$NEXT"; }`,
      `say() { echo "say: $*"; }`,
      `PER_DAY_LOG='${log}'`,
    ].join('\n');
    return execFileSync('bash', ['-c', `set -uo pipefail\n${stubs}\n${block}\n${body}`], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', ...env },
    });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

describe('rerun-corpus daily cap', () => {
  it('a run day starts at 02:30: 01:59 still counts as the day before', () => {
    expect(run('run_day', { NOW: '2026-12-13 01:59', NEXT: '' }, '').trim()).toBe('2026-12-12');
    expect(run('run_day', { NOW: '2026-12-13 02:30', NEXT: '' }, '').trim()).toBe('2026-12-13');
  });

  it('no cap set: never waits', () => {
    const out = run('wait_for_day_cap; echo go', { NOW: '2026-12-13 10:00', NEXT: '' }, '2026-12-13 a\n2026-12-13 b\n');
    expect(out).toBe('go\n');
  });

  it('under the cap: starts at once', () => {
    const out = run('wait_for_day_cap; echo go', { RERUN_PER_DAY: '3', NOW: '2026-12-13 10:00', NEXT: '' }, '2026-12-13 a\n2026-12-13 b\n2026-12-12 c\n');
    expect(out).toBe('go\n');
  });

  it('at the cap: says so once and waits for the next run day', () => {
    const out = run('wait_for_day_cap; echo go', { RERUN_PER_DAY: '2', NOW: '2026-12-13 10:00', NEXT: '2026-12-14 02:35' }, '2026-12-13 a\n2026-12-13 b\n');
    expect(out).toBe('say: daily cap: 2 dates started on run day 2026-12-13; waiting for 02:30\nslept\ngo\n');
  });

  it('an earlier day’s dates do not count against today', () => {
    const out = run('wait_for_day_cap; echo go', { RERUN_PER_DAY: '1', NOW: '2026-12-14 03:00', NEXT: '' }, '2026-12-13 a\n2026-12-13 b\n');
    expect(out).toBe('go\n');
  });

  it('the script rejects a cap that is not a positive integer', () => {
    expect(script).toMatch(/RERUN_PER_DAY" =~ \^\[1-9\]\[0-9\]\*\$/);
  });
});

describe('rerun-corpus approved card count', () => {
  const ok = (d: string, live: string, n: string, accept: string) =>
    run(`count_approved ${d} ${live} ${n} && echo yes || echo no`, { RERUN_ACCEPT_COUNT: accept, NOW: '2026-12-13 10:00', NEXT: '' }, '').trim();

  it('only the approved date, live count AND new count pass', () => {
    expect(ok('2026-05-31', '6', '7', '2026-05-31:6->7')).toBe('yes');
    expect(ok('2026-05-31', '6', '8', '2026-05-31:6->7')).toBe('no');
    // A fall from 8 to 7 is not the approved rise from 6 (r18 S1).
    expect(ok('2026-05-31', '8', '7', '2026-05-31:6->7')).toBe('no');
    expect(ok('2026-06-01', '6', '7', '2026-05-31:6->7')).toBe('no');
    expect(ok('2026-05-31', '6', '7', '2026-06-01:6->7  2026-05-31:6->7')).toBe('yes');
  });

  it('an entry is never a glob (r18 S4)', () => {
    expect(ok('2026-05-31', '6', '7', '2026-05-3?:6->7')).toBe('no');
    expect(ok('2026-05-31', '6', '7', '*')).toBe('no');
  });

  it('unset approves nothing', () => {
    expect(run('count_approved 2026-05-31 6 7 && echo yes || echo no', { NOW: '2026-12-13 10:00', NEXT: '' }, '').trim()).toBe('no');
  });
});
