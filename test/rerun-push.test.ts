import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

  it('the main loop syncs before each date, stops on a sign-in failure, and checks auth.env first', () => {
    expect(script).toMatch(/wait_for_cron\n\s*sync_main \|\| true\n\s*echo "\$\(run_day\) \$d" >> "\$PER_DAY_LOG"/);
    expect(script).toMatch(/please run \/login\|not logged in[^\n]*\n\s*say "\$d: claude CLI sign-in failed[^\n]*stopping"\n\s*reset_date\n[^\n]*PER_DAY_LOG[^\n]*\n\s*exit 2/);
    expect(script.indexOf('preflight: no auth.env')).toBeGreaterThan(0);
    expect(script.indexOf('preflight: no auth.env')).toBeLessThan(script.indexOf('# Commits left unpushed by an earlier run'));
  });

  it('the script no longer rebases', () => {
    expect(pushFn).not.toMatch(/^\s*[^\s#].*git pull.*--rebase/m);
    expect(pushFn).toMatch(/git merge -q --no-edit FETCH_HEAD/);
  });
});
