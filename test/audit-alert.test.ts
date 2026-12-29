import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The backup alert must work when node cannot read the checkout (2026-12-28 and
// 12-29). The real shell functions run here; curl, npm and osascript are stubs.
const LIB = resolve(process.cwd(), 'scripts/lib/audit-alert.sh');
const script = readFileSync(resolve(process.cwd(), 'scripts/daily-build.sh'), 'utf8');
const TOKEN = '123:FAKE-token_x';

let dir: string;
const stub = (name: string, body: string) => {
  writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`);
  chmodSync(join(dir, name), 0o755);
};
const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
// LC_ALL=C: launchd gives the job no UTF-8 locale.
const sh = (cmd: string) =>
  execFileSync('bash', ['-c', `set -uo pipefail; . "${LIB}"\n${cmd}`], {
    cwd: dir,
    encoding: 'utf8',
    env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir, TMPDIR: dir, LC_ALL: 'C', ALERT_RETRY_DELAY: '0' },
  });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'audit-alert-'));
  stub('curl', `cat > "${dir}/curl.stdin"; printf '%s\\n' "$@" > "${dir}/curl.args"; exit $(cat "${dir}/curl.rc" 2>/dev/null || echo 0)`);
  stub('osascript', `echo called > "${dir}/osascript.called"`);
  writeFileSync(join(dir, '.env'), `# c\nTELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_ALLOWED_CHAT_IDS="42,99"\n`);
  writeFileSync(
    join(dir, 'cron.log'),
    [
      '2026-12-27 01:00:05 PST — oncbrain daily build',
      '  ✗ an old failure',
      '2026-12-28 01:00:05 PST — oncbrain daily build',
      '  ✗ pull:telegram FAILED (exit 1)',
      `  ✗ ${'é'.repeat(200)}`,
      '',
    ].join('\n'),
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('send_audit_alert', () => {
  it('sends this run\'s failures to the first allowed chat, token on stdin only', () => {
    const out = sh(`send_audit_alert "${dir}" "${dir}/cron.log" 2026-12-28`);
    expect(out).toContain('backup alert sent');
    const args = read('curl.args');
    expect(args).toContain('chat_id=42\n');
    expect(args).toContain('✗ pull:telegram FAILED (exit 1)');
    expect(args).not.toContain('an old failure');
    expect(args).not.toContain('�'); // a split character would be refused by Telegram
    expect(args).not.toContain(TOKEN);
    expect(read('curl.stdin')).toBe(`url = "https://api.telegram.org/bot${TOKEN}/sendMessage"\n`);
    expect(read('osascript.called')).toBe('');
  });

  it('falls back to a Mac notification when Telegram refuses or the token is missing', () => {
    writeFileSync(join(dir, 'curl.rc'), '22');
    expect(sh(`send_audit_alert "${dir}" "${dir}/cron.log" d || echo rc=$?`)).toContain('rc=1');
    expect(read('osascript.called')).toContain('called');
    rmSync(join(dir, 'osascript.called'));
    rmSync(join(dir, '.env'));
    const out = sh(`send_audit_alert "${dir}" "${dir}/cron.log" d || echo rc=$?`);
    expect(out).toContain('no bot token');
    expect(out).not.toContain(TOKEN);
    expect(read('osascript.called')).toContain('called');
  });
});

describe('daily-build.sh audit step', () => {
  const start = script.indexOf('  AUDIT_OUT="$(mktemp');
  const end = '  rm -f "$AUDIT_OUT"\n';
  const block = script.slice(start, script.indexOf(end, start) + end.length);
  const run = (npm: string) => {
    stub('npm', npm);
    return sh(`FAILED=0; PROJECT_DIR="${dir}"; LOG_FILE="${dir}/cron.log"; TODAY=2026-12-28\n${block}\necho "FAILED=$FAILED"`);
  };

  it('is found in the script', () => expect(start).toBeGreaterThan(0));

  it('a crashed audit fails the run and sends the backup alert', () => {
    const out = run('echo "Error: Unknown system error -11" >&2; exit 1');
    expect(out).toContain('Unknown system error -11'); // still reaches the log
    expect(out).toContain('FAILED=1');
    expect(read('curl.args')).toContain('2026-12-28');
  });

  it('an audit that could not DM sends the backup alert even when every check passed', () => {
    expect(run('echo "audit: DM failed: fetch failed"; exit 0')).toContain('FAILED=1');
    expect(read('curl.args')).not.toBe('');
  });

  it('a delivered report sends no second message, passed or failed', () => {
    expect(run('echo "audit: DM sent"; exit 0')).toContain('FAILED=0');
    expect(run('echo "audit: DM sent"; exit 1')).toContain('FAILED=1');
    expect(read('curl.args')).toBe('');
  });

  it('the audit prints the line the script looks for, after the send', () => {
    const audit = readFileSync(resolve(process.cwd(), 'build/nightly-audit.ts'), 'utf8');
    expect(audit).toMatch(/await sendMessage\([^\n]*\n[^\n]*\n\s*console\.log\('audit: DM sent'\);/);
    expect(block).toContain("grep -q '^audit: DM sent$'");
  });
});

it('the launchd job may download online-only files', () => {
  const plist = readFileSync(resolve(process.cwd(), 'scripts/launchd/com.oncbrain.daily-digest.plist'), 'utf8');
  expect(plist).toMatch(/<key>MaterializeDatalessFiles<\/key>\s*<true\/>/);
});
