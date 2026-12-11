import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authEnvToken } from '../src/lib/llm-client.ts';

describe('authEnvToken', () => {
  it('reads the token from auth.env, with or without a space after =, export or quotes', () => {
    for (const line of ['CLAUDE_CODE_OAUTH_TOKEN=abc123', 'CLAUDE_CODE_OAUTH_TOKEN= abc123', 'export CLAUDE_CODE_OAUTH_TOKEN="abc123"']) {
      const d = mkdtempSync(join(tmpdir(), 'authenv-'));
      writeFileSync(join(d, 'auth.env'), `# token\n${line}\n`);
      expect(authEnvToken([d])).toBe('abc123');
    }
  });
  it('returns null when there is no file or no token line', () => {
    const d = mkdtempSync(join(tmpdir(), 'authenv-'));
    expect(authEnvToken([d])).toBeNull();
    writeFileSync(join(d, 'auth.env'), 'OTHER=1\n');
    expect(authEnvToken([d])).toBeNull();
  });
});
