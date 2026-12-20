import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// The runner's push step, run as the script defines it against real git repos.
// 2026-12-13: `git pull --rebase` flattened a branch that carries merge commits
// and replayed 193 commits; one conflicted and nothing was pushed. The step now
// merges origin/main instead. npm (the astro build) is stubbed.
const script = readFileSync(resolve(process.cwd(), 'scripts/rerun-corpus.sh'), 'utf8');
const pushFn = script.slice(script.indexOf('sync_main() {'), script.indexOf('\n}\n', script.indexOf('push_main() {')) + 3);

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function sh(cwd: string, cmd: string): string {
  return execFileSync('bash', ['-c', cmd], {
    cwd, encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '', HOME: cwd,
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  });
}

// origin (bare) with main; a clone on branch rerun that carries a MERGE commit
// and a change main also got by cherry-pick (the 2026-12-13 shape).
function setup(): { root: string; wt: string; other: string } {
  const root = mkdtempSync(join(tmpdir(), 'rerun-push-'));
  dirs.push(root);
  sh(root, `
    set -e
    git init -q --bare -b main origin.git
    git clone -q origin.git wt 2>/dev/null; cd wt
    git checkout -q -b main 2>/dev/null || true
    mkdir -p data/digests; echo a > data/digests/2026-01-01.json; git add -A; git commit -qm base; git push -q origin HEAD:main
    git checkout -q -b fix; echo 'v1' > lib.txt; git add lib.txt; git commit -qm 'fix v1'
    git checkout -q -b rerun main; echo b > data/digests/2026-01-02.json; git add -A; git commit -qm 'rerun 01-02'
    git merge -q --no-edit fix
    cd ..; git clone -q origin.git other; cd other
    echo 'v1' > lib.txt; echo 'cron' > data/digests/2026-01-03.json; git add -A; git commit -qm 'main: cherry-pick + cron date'; git push -q origin HEAD:main
    cd ../wt; echo c > data/digests/2026-01-04.json; git add -A; git commit -qm 'rerun 01-04'
  `);
  return { root, wt: join(root, 'wt'), other: join(root, 'other') };
}

function push(wt: string, extra = ''): { out: string; code: number } {
  const body = `set -uo pipefail
LOG_DIR=$(mktemp -d); PROGRESS=/dev/null
say() { echo "say: $*"; }
npm() { return 0; }
npx() { return 0; }
wait_for_cron() { echo waited-for-cron; }
${pushFn}
${extra}
push_main; echo "rc=$?"`;
  try {
    return { out: sh(wt, body), code: 0 };
  } catch (e) {
    const err = e as { stdout?: string; status?: number };
    return { out: err.stdout ?? '', code: err.status ?? -1 };
  }
}

describe('rerun-corpus push step', () => {
  it('merges an advanced origin/main into a branch with merge commits, then pushes', () => {
    const { wt, root } = setup();
    const r = push(wt);
    expect(r.out).toContain('rc=0');
    expect(r.out).toMatch(/say: pushed /);
    const remoteMain = sh(root, 'git --git-dir=origin.git rev-parse main').trim();
    expect(remoteMain).toBe(sh(wt, 'git rev-parse HEAD').trim());
    // nothing was flattened: the fix branch's merge commit is still in history
    expect(sh(wt, 'git log --merges --oneline | wc -l').trim()).not.toBe('0');
    expect(sh(wt, 'cat lib.txt').trim()).toBe('v1');
    expect(sh(wt, 'cat data/digests/2026-01-03.json').trim()).toBe('cron');
  });

  it('pushes without a merge commit when origin/main is already merged', () => {
    const { wt } = setup();
    sh(wt, 'git fetch -q origin main && git merge -q --no-edit FETCH_HEAD');
    const before = sh(wt, 'git rev-parse HEAD').trim();
    const r = push(wt);
    expect(r.out).toContain('rc=0');
    expect(sh(wt, 'git rev-parse HEAD').trim()).toBe(before);
  });

  it('a conflicting merge is aborted, leaves a clean tree and stops the run', () => {
    const { wt, other } = setup();
    sh(other, `echo cron-other > data/digests/2026-01-02.json && git add -A && git commit -qm 'cron rebuilt 01-02' && git push -q origin HEAD:main`);
    const head = sh(wt, 'git rev-parse HEAD').trim();
    const r = push(wt);
    expect(r.code).toBe(2);
    expect(r.out).toContain('say: sync: merge of origin/main failed; aborting the merge and stopping');
    expect(sh(wt, 'git status --porcelain --untracked-files=no').trim()).toBe('');
    expect(sh(wt, 'git rev-parse HEAD').trim()).toBe(head);
  });

  it('a failed fetch returns 1 and keeps the commits local', () => {
    const { wt } = setup();
    sh(wt, 'git remote set-url origin /nonexistent/repo.git');
    const r = push(wt);
    expect(r.out).toContain('say: sync: fetch failed');
    expect(r.out).toContain('say: push: the commits stay local');
    expect(r.out).toContain('rc=1');
  });

  it('stops before a merge that would rewrite the running script', () => {
    const { wt, other } = setup();
    sh(other, `mkdir -p scripts && echo changed > scripts/rerun-corpus.sh && git add -A && git commit -qm 'main edits the runner' && git push -q origin HEAD:main`);
    const head = sh(wt, 'git rev-parse HEAD').trim();
    const r = push(wt);
    expect(r.code).toBe(2);
    expect(r.out).toContain('say: sync: main changed scripts/rerun-corpus.sh');
    expect(sh(wt, 'git rev-parse HEAD').trim()).toBe(head);
  });

  it('a failing npm test or astro check does not push', () => {
    const { wt, root } = setup();
    const before = sh(root, 'git --git-dir=origin.git rev-parse main').trim();
    const t1 = push(wt, 'npm() { [ "$1" = test ] && return 1; return 0; }');
    expect(t1.out).toContain('say: push: npm test failed');
    expect(t1.out).toContain('rc=1');
    const t2 = push(wt, 'npx() { return 1; }');
    expect(t2.out).toContain('say: push: astro check failed');
    expect(sh(root, 'git --git-dir=origin.git rev-parse main').trim()).toBe(before);
  });

  it('a runner fix main got by cherry-pick (the same text) does not stop the sync', () => {
    const { wt, other } = setup();
    sh(wt, `mkdir -p scripts && echo fix > scripts/rerun-corpus.sh && git add -A && git commit -qm 'runner fix'`);
    sh(other, `mkdir -p scripts && echo fix > scripts/rerun-corpus.sh && git add -A && git commit -qm 'runner fix (cherry-pick)' && git push -q origin HEAD:main`);
    const r = push(wt);
    expect(r.out).toContain('rc=0');
    expect(sh(wt, 'git status --porcelain --untracked-files=no').trim()).toBe('');
  });

  it('a push waits outside the cron window, at startup too', () => {
    const { wt } = setup();
    expect(push(wt).out).toMatch(/^waited-for-cron\n/);
    // the startup push runs only after wait_for_cron exists (Codex r23)
    expect(script.indexOf('wait_for_cron() {')).toBeLessThan(script.indexOf('  push_main || exit 2'));
    expect(pushFn).toMatch(/\n  wait_for_cron\n/);
  });

  it('the main loop syncs before each date and stops (not skips) on a sign-in failure', () => {
    expect(script).toMatch(/wait_for_cron\n\s*sync_main \|\| true\n\s*echo "\$\(run_day\) \$d" >> "\$PER_DAY_LOG"/);
    expect(script).toMatch(/grep -qiE "\$SIGNIN_FAILED" "\$log"; then\n\s*say "\$d: claude CLI sign-in failed[^\n]*stopping"\n\s*reset_date\n\s*drop_last_line "\$PER_DAY_LOG"\n\s*exit 2/);
    // checked before the two-attempt failure path, so a sign-in failure never lands in failed.txt
    expect(script.indexOf('grep -qiE "$SIGNIN_FAILED"')).toBeLessThan(script.indexOf('if [ $attempt -ge 2 ]; then'));
  });
});

const helpers = script.slice(script.indexOf('# A claude CLI sign-in failure: it fails'), script.indexOf('\n}\n', script.indexOf('drop_last_line() {')) + 3);

function bash(cwd: string, body: string): { out: string; code: number } {
  try {
    return { out: execFileSync('bash', ['-c', `set -uo pipefail\n${body}`], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } }), code: 0 };
  } catch (e) {
    const err = e as { stdout?: string; status?: number };
    return { out: err.stdout ?? '', code: err.status ?? -1 };
  }
}

describe('rerun-corpus sign-in stop', () => {
  const matches = (text: string) => {
    const d = mkdtempSync(join(tmpdir(), 'rerun-signin-')); dirs.push(d);
    writeFileSync(join(d, 'x.log'), text);
    return bash(d, `${helpers}\ngrep -qiE "$SIGNIN_FAILED" x.log && echo yes || echo no`).out.trim() === 'yes';
  };
  it('matches the CLI sign-in failures', () => {
    expect(matches("claude -p exited with code 1: stderr: This computer's sign-in has ended. Sign in again to go on.")).toBe(true);
    expect(matches('Invalid API key · Please run /login')).toBe(true);
    expect(matches('Not logged in · Please run /login')).toBe(true);
    expect(matches('OAuth token has expired. Please obtain a new token or refresh your existing token.')).toBe(true);
    expect(matches('{"type":"error","error":{"type":"authentication_error"}}')).toBe(true);
  });
  it('does not match the sign-in WARNING or a usage limit (real 2026-11-17 log text)', () => {
    expect(matches('DigestParseError: synthesis failed after 2 attempts: claude -p exited with code 1: stderr: Warning: this sign-in can end at any time from now until 2026-12-16.')).toBe(false);
    expect(matches("You've hit your 5-hour limit · resets 11:30am")).toBe(false);
    expect(matches('Phase 2: 401 patients randomised; HR 0.71')).toBe(false);
  });
  it('drop_last_line removes only the last line', () => {
    const d = mkdtempSync(join(tmpdir(), 'rerun-drop-')); dirs.push(d);
    writeFileSync(join(d, 'per-day.txt'), '2026-12-12 2026-09-23\n2026-12-13 2026-11-10\n');
    bash(d, `${helpers}\ndrop_last_line per-day.txt`);
    expect(readFileSync(join(d, 'per-day.txt'), 'utf8')).toBe('2026-12-12 2026-09-23\n');
  });
});

describe('rerun-corpus auth preflight', () => {
  const pre = script.slice(script.indexOf('backend="${LLM_BACKEND'), script.indexOf('# Commits left unpushed by an earlier run'));
  const run = (envFile: string | null, authFile: string | null, env: Record<string, string> = {}) => {
    const d = mkdtempSync(join(tmpdir(), 'rerun-auth-')); dirs.push(d);
    if (envFile !== null) writeFileSync(join(d, '.env'), envFile);
    if (authFile !== null) writeFileSync(join(d, 'auth.env'), authFile);
    const vars = Object.entries(env).map(([k, v]) => `${k}='${v}'`).join(' ');
    return bash(d, `say() { echo "say: $*"; }\n${vars ? `export ${vars}` : ''}\n${pre}\necho passed`);
  };
  it('claude-cli backend from .env with no auth.env stops', () => {
    const r = run('LLM_BACKEND=claude-cli\n', null);
    expect(r.code).toBe(2);
    expect(r.out).toContain('say: preflight: claude-cli backend and no token in auth.env');
  });
  it('claude-cli with an auth.env that has no token line (or an empty one) stops', () => {
    expect(run('LLM_BACKEND="claude-cli"\n', '# nothing here\n').code).toBe(2);
    expect(run('export LLM_BACKEND=claude-cli\n', 'CLAUDE_CODE_OAUTH_TOKEN=\n').code).toBe(2);
  });
  it('claude-cli with a token line passes and never prints the token', () => {
    const r = run('LLM_BACKEND=claude-cli\n', 'CLAUDE_CODE_OAUTH_TOKEN=sk-test-not-real\n');
    expect(r.out).toContain('passed');
    expect(r.out).not.toContain('sk-test-not-real');
  });
  it('the api backend (env, .env, or the default) does not need auth.env', () => {
    expect(run('LLM_BACKEND=api\n', null).out).toContain('passed');
    expect(run(null, null).out).toContain('passed');
    expect(run('LLM_BACKEND=claude-cli\n', null, { LLM_BACKEND: 'api' }).out).toContain('passed');
  });
  it('the token in the environment is enough', () => {
    expect(run('LLM_BACKEND=claude-cli\n', null, { CLAUDE_CODE_OAUTH_TOKEN: 'x' }).out).toContain('passed');
  });

  it('the script no longer rebases', () => {
    expect(pushFn).not.toMatch(/^\s*[^\s#].*git pull.*--rebase/m);
    expect(pushFn).toMatch(/git merge -q --no-ff --no-commit FETCH_HEAD/);
  });
});

// 2026-12-16: the night's last date (05-19, 02:42) waited 24 h for its push,
// because RERUN_PUSH_EVERY counts dates and the daily cap stopped the night
// first. The runner now pushes before any wait of a day.
describe('rerun-corpus push before the daily wait', () => {
  const fnFrom = (name: string) => {
    const i = script.indexOf(`${name}() {`);
    return script.slice(i, script.indexOf('\n}\n', i) + 3);
  };
  const fns = ['push_before_wait', 'run_day', 'wait_for_day_cap', 'days_from', 'wait_for_spacing'].map(fnFrom).join('\n');

  function run(sincePush: number, env: string): string {
    const root = mkdtempSync(join(tmpdir(), 'rerun-wait-'));
    dirs.push(root);
    const log = join(root, 'per-day.txt');
    return sh(root, `set -uo pipefail
PER_DAY_LOG='${log}'
say() { echo "say: $*"; }
push_main() { echo "pushed since_push=$since_push"; return 0; }
sleep() { echo "slept since_push=$since_push"; exit 0; }
${fns}
d0=$(run_day); for i in 1 2 3 4; do echo "$d0 2026-06-0$i" >> "$PER_DAY_LOG"; done
since_push=${sincePush}
${env}
`);
  }

  it('the daily cap pushes the unpushed date first, then waits', () => {
    const out = run(1, 'RERUN_PER_DAY=4; wait_for_day_cap');
    expect(out.indexOf('pushed since_push=1')).toBeGreaterThan(-1);
    expect(out.indexOf('pushed')).toBeLessThan(out.indexOf('say: daily cap'));
    expect(out).toContain('slept since_push=0');
  });

  it('nothing unpushed: no push before the wait', () => {
    const out = run(0, 'RERUN_PER_DAY=4; wait_for_day_cap');
    expect(out).not.toContain('pushed');
    expect(out).toContain('say: daily cap');
  });

  it('the spacing wait pushes first too', () => {
    const out = run(2, 'RERUN_EVERY_DAYS=2; wait_for_spacing');
    expect(out.indexOf('pushed since_push=2')).toBeLessThan(out.indexOf('say: spacing'));
    expect(out).toContain('slept since_push=0');
  });

  it('a failed push keeps the count, so the next push point retries', () => {
    const out = run(1, 'push_main() { echo push-failed; return 1; }; RERUN_PER_DAY=4; wait_for_day_cap');
    expect(out).toContain('push-failed');
    expect(out).toContain('slept since_push=1');
  });
});
