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
      // Opus r5: long runs, an 8-digit block, short cue words with a colon, spaced emails
      ['Contact: Dr Wang  Tel: 13812345678', 'Contact: Dr Wang  Tel: [phone]'],
      ['Phone: 4155550123', 'Phone: [phone]'],
      ['Tel: 020-87343088', 'Tel: [phone]'],
      ['Ph: 03 9496 5000', 'Ph: [phone]'],
      ['Cell: 0412 345 678', 'Cell: [phone]'],
      ['Mob: 07700 900123', 'Mob: [phone]'],
      ['Correspondence: j.smith @ mskcc.org', 'Correspondence: [email]'],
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
      // Opus r5: a table row labelled Telephone; at-risk rows 2 and 3 below the label
      'Follow-up mode, n (%)  SBRT  CRT\nClinic visit 81 (57.9) 86 (61.4)\nTelephone 45 (32.1) 40 (28.6)',
      'Number at risk\nSBRT 120 110 98 87 70\nObs +118 100 85 70 60',
      'No. at risk\nArm A 150 140 120 100 90\nArm B 148 130 110 95 80\nArm C +152 141 122 99 87',
      'pH 7.35 - 7.45 7.40',
      'CD4 cell 350 (200-500) 410 (250-600)',
    ]) expect(r(keep)).toBe(keep);
  });
  it('Opus r6: phones near an at-risk table are redacted; at-risk rows and lab values stay', () => {
    expect(r('Overall survival\nNumber at risk\nSBRT 120 110 98 87\nObs 118 100 85 70\nContact: Tel. 020-87343088')).toMatch(/Tel\. \[phone\]$/);
    expect(r('Overall survival\nNumber at risk\nSBRT 120 110 98 87\n415-555-0123')).toMatch(/\[phone\]$/);
    expect(r('RT halves that risk\nTel: +34 932 275 400')).toMatch(/\[phone\]$/);
    for (const [i, o] of [['Office: 020 8734 3088', 'Office: [phone]'], ['P: (415) 555 0123', 'P: [phone]'], ['M: 07700 900123', 'M: [phone]'], ['Direct line 0412 345 678', 'Direct line [phone]'], ['j.smith  @  mskcc.org', '[email]'], ['jsmith@mskcc .org', '[email]']]) expect(r(i!)).toBe(o);
    for (const k of ['pH: 7.32 (7.28-7.36)', 'CD8+ T cell: 245 (180-310)', 'Cell: 350 (200-500)', 'Telephone: 81 (57.9) 86 (61.4)', 'Number at risk\nSBRT 120 110 98 87\nObs +118 100 85 70']) expect(r(k)).toBe(k);
  });
  it('Opus r7: phone words beat an at-risk label; count rows, time axes, doses and hashtags stay', () => {
    for (const [i, o] of [['Number at risk  Tel. +1 415 555 0123', 'Number at risk  Tel. [phone]'], ['Patients at risk: contact Tel: 020 8734 3088', 'Patients at risk: contact Tel: [phone]'], ['Number at risk\nSBRT 120 110 98 87\n+39 055 794 7264', 'Number at risk\nSBRT 120 110 98 87\n[phone]'], ['T: 020 8734 3088', 'T: [phone]']]) expect(r(i!)).toBe(o);
    for (const k of ['M: 0 6 12 18 24 30 36', 'Direct: 45 46 47 48 49 50 51', 'Direct 120 110 98 87', 'P: 0.001', 'cohort A @ 12.mo', 'dose 70 Gy @ 2Gy.Total', '#ASCO24 @ASCO .org', 'Number at risk (censored)\nProstate RT 380(0) +363(10) 348(10) 331(11) 308(13)', 'No. at risk\nM: 241 230 211 190 170\nO: 239 220 190 160 130'])
      expect(r(k)).toBe(k);
  });
  it('Opus r8: digit-first email domains; a +country line under an at-risk table; one-letter arm labels with counts', () => {
    for (const e of ['wangwei@163.com', 'Contact: li@126.com', 'x.y@21cn.com']) expect(r(e)).toMatch(/\[email\]/);
    expect(r('Number at risk\nSBRT 120 110 98 87\nDr Jean Dupont\n+33 1 44 32 10 00')).toMatch(/\[phone\]$/);
    for (const k of ['Number at risk\nT: 1120 1010 980 870\nC: 1118 1000 950 860', 'No. at risk\nM: 2410 2300 2110\nO: 2390 2200 1900']) expect(r(k)).toBe(k);
  });
  it('Opus r9: a phone after a digit and a space; a +tick at-risk row and @-doses stay', () => {
    expect(r('Boston, MA 02215 +1 617 632 3000')).toMatch(/\[phone\]$/);
    for (const k of ['70Gy@2.33Gy.fx', 'Number at risk\n+118 100 80 60 45']) expect(r(k)).toBe(k);
  });
});
