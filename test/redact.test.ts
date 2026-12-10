import { describe, it, expect } from 'vitest';
import { redactContacts as r } from '../src/lib/redact.ts';

describe('redactContacts', () => {
  it('removes emails, also split by OCR', () => {
    expect(r('Contact: icro.meattini@unifi.it')).toBe('Contact: [email]');
    expect(r('Wang, MD - wangweis\n@sysucc.org.cn')).toBe('Wang, MD - wangweis\n[email]');
    expect(r('@OncoAlert #ASCO26')).toBe('@OncoAlert #ASCO26');
  });
  it('removes phone numbers in the forms Codex and Opus found (r4)', () => {
    for (const [inp, out] of [
      ['Tel +39 055 794 7264', 'Tel [phone]'],
      ['Contact +39 055 794 7264.', 'Contact [phone].'],
      ['Telephone: 415-555-0123', 'Telephone: [phone]'],
      ['Phone number: 415-555-0123', 'Phone number: [phone]'],
      ['Tel\n055 794 7264', 'Tel\n[phone]'],
      ['T: 415-555-0123', 'T: [phone]'],
      ['Office (415) 555-0123', 'Office [phone]'],
      ['Contact: 415.555.0123', 'Contact: [phone]'],
      ['Tel : 01 42 34 56 78', 'Tel : [phone]'],
      ['Tél: 01 42 34 56 78', 'Tél: [phone]'],
      ['Tel: 415–555–0123', 'Tel: [phone]'],
      ['Call +14155550123 today', 'Call [phone] today'],
    ]) expect(r(inp)).toBe(out);
  });
  it('keeps research data: at-risk rows, CIs, lab values, doses, dates, NCT, p-values', () => {
    for (const keep of [
      'Patients at risks\n591\n452\n354\n212',
      '310 229 185 164 128 89',
      'Number at risk +120 98 76 54 32 10',
      '+12 14 16 18',
      'HR +0.5 (0.2-0.8), 95% CI 0.607 - 0.928',
      'T-cell 12.3 (10.1-14.5)',
      'CD4 cell 350 (200-500)',
      'pH 7.35 - 7.45',
      '45 Gy in 25 fx 2019-2023',
      'NCT03940235; p=0.008',
      'Median f/u 36.5 (24.1-48.2) months',
      'Tel-Aviv cohort 1,234 pts',
      'HR 0.750, 95%CI 0.607-0.928; P=0.008',
    ]) expect(r(keep)).toBe(keep);
  });
});
