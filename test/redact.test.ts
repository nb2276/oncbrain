import { describe, it, expect } from 'vitest';
import { redactContacts } from '../src/lib/redact.ts';
describe('redactContacts', () => {
  it('removes emails (also split by OCR) and phone numbers, keeps X handles and numbers', () => {
    expect(redactContacts('Contact: icro.meattini@unifi.it')).toBe('Contact: [email]');
    expect(redactContacts('Wang, MD - wangweis\n@sysucc.org.cn')).toBe('Wang, MD - wangweis\n[email]');
    expect(redactContacts('Tel +39 055 794 7264')).toBe('Tel [phone]');
    expect(redactContacts('@OncoAlert HR 0.62 (95% CI 0.48-0.80), n=520')).toBe('@OncoAlert HR 0.62 (95% CI 0.48-0.80), n=520');
  });
});
