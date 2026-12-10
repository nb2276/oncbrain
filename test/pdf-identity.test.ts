import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { filedPdfMismatch } from '../src/lib/pdf-identity.ts';

// Fable r2 D10: paper 19's record is the MROQC ADT paper; its PDF is CAN-2409.
const dir = mkdtempSync(join(tmpdir(), 'pdfid-'));
writeFileSync(join(dir, 'a.pdf'), 'x');
const front = (title: string) => () => `${title}\nJournal of Clinical Oncology\nAuthors A, B, C\nAbstract\n${'Background text about the study design and patients. '.repeat(8)}`;

describe('filed PDF identity', () => {
  it('another paper\'s PDF is refused; the paper\'s own PDF passes', () => {
    const rec = { title: 'Androgen Deprivation Therapy Practice Patterns in High-Risk Prostate Cancer Treated With Dose-Escalated Radiotherapy', doi: '10.1200/op-25-00489', pdf_path: 'a.pdf' };
    expect(filedPdfMismatch(rec, dir, front('Aglatimagene besadenovec (CAN-2409) with radiotherapy for patients with localized prostate cancer'))).toMatch(/CAN-2409/);
    expect(filedPdfMismatch(rec, dir, front(rec.title))).toBeNull();
  });
  it('abstains with no file, no text layer, or no pdf_path', () => {
    const rec = { title: 'A long title about something specific in radiotherapy practice', doi: null, pdf_path: 'missing.pdf' };
    expect(filedPdfMismatch(rec, dir, front('Other paper entirely about chemotherapy'))).toBeNull();
    expect(filedPdfMismatch({ ...rec, pdf_path: 'a.pdf' }, dir, () => 'short')).toBeNull();
    expect(filedPdfMismatch({ ...rec, pdf_path: null }, dir)).toBeNull();
  });
});
