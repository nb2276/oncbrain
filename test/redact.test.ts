import { describe, it, expect } from 'vitest';
import { redactContacts } from '../src/lib/redact.ts';
describe('redactContacts', () => {
  it('removes emails (also split by OCR) and phone numbers, keeps X handles and numbers', () => {
    expect(redactContacts('Contact: icro.meattini@unifi.it')).toBe('Contact: [email]');
    expect(redactContacts('Wang, MD - wangweis\n@sysucc.org.cn')).toBe('Wang, MD - wangweis\n[email]');
    expect(redactContacts('Tel +39 055 794 7264')).toBe('Tel [phone]');
    expect(redactContacts('Contact +39 055 794 7264.')).toBe('Contact [phone].');
    // Codex r4: table counts and intervals are data, not phone numbers.
    expect(redactContacts('Patients at risks\n591\n452\n354\n212')).toBe('Patients at risks\n591\n452\n354\n212');
    expect(redactContacts('310 229 185 164 128 89')).toBe('310 229 185 164 128 89');
    expect(redactContacts('HR +0.5 (0.2-0.8), 95% CI 0.607 - 0.928')).toBe('HR +0.5 (0.2-0.8), 95% CI 0.607 - 0.928');
    expect(redactContacts('@OncoAlert HR 0.62 (95% CI 0.48-0.80), n=520')).toBe('@OncoAlert HR 0.62 (95% CI 0.48-0.80), n=520');
  });
});
