import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// The 1am cron on main fast-forwards to origin before it builds (2026-12-13):
// the v0.66 rerun pushes to main from its own worktree, and the cron commits
// and pushes without a pull, so a checkout left behind would build on old code
// and have its push rejected. The block is cut out of scripts/daily-build.sh
// and run against real git repos.
const script = readFileSync(resolve(process.cwd(), 'scripts/daily-build.sh'), 'utf8');
const start = script.indexOf('  # A run on main fast-forwards to origin first.');
const block = script.slice(start, script.indexOf('\n  fi\n', start) + 6);

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function sh(cwd: string, cmd: string): string {
  return execFileSync('bash', ['-c', cmd], {
    cwd, encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
    },
  });
}

function setup(): { cron: string; rerun: string } {
  const root = mkdtempSync(join(tmpdir(), 'daily-ff-'));
  dirs.push(root);
  sh(root, `
    set -e
    git init -q --bare -b main origin.git
    git clone -q origin.git cron 2>/dev/null; cd cron; git checkout -q -B main
    echo v1 > code.txt; git add -A; git commit -qm base; git push -q origin HEAD:main
    cd ..; git clone -q origin.git rerun; cd rerun
    echo v2 > code.txt; git commit -qam 'v0.66 code'; git push -q origin HEAD:main
  `);
  return { cron: join(root, 'cron'), rerun: join(root, 'rerun') };
}

describe('daily-build fast-forward on main', () => {
  it('the block is found in the script', () => {
    expect(start).toBeGreaterThan(0);
    expect(block).toContain('git merge --ff-only FETCH_HEAD');
    // before the first build step, so the run builds on the pushed code
    expect(start).toBeLessThan(script.indexOf('critical "pull:telegram"'));
  });

  it('a checkout behind origin moves forward and builds on the pushed code', () => {
    const { cron } = setup();
    const out = sh(cron, block);
    expect(out).toContain('→ Fast-forwarding main from origin');
    expect(out).not.toContain('⚠');
    expect(sh(cron, 'cat code.txt').trim()).toBe('v2');
  });

  it('an untracked file does not stop it', () => {
    const { cron } = setup();
    sh(cron, 'echo x > notes.txt');
    sh(cron, block);
    expect(sh(cron, 'cat code.txt').trim()).toBe('v2');
  });

  it('a diverged main is left alone and warned about (the audit reads the ⚠)', () => {
    const { cron } = setup();
    sh(cron, 'echo local > local.txt && git add local.txt && git commit -qm local');
    const head = sh(cron, 'git rev-parse HEAD').trim();
    const out = sh(cron, block);
    expect(out).toContain('⚠ could not fast-forward main from origin');
    expect(sh(cron, 'git rev-parse HEAD').trim()).toBe(head);
  });

  it('a run on another branch does nothing', () => {
    const { cron } = setup();
    sh(cron, 'git checkout -q -b feature');
    const out = sh(cron, block);
    expect(out).toBe('');
    expect(sh(cron, 'cat code.txt').trim()).toBe('v1');
  });
});
