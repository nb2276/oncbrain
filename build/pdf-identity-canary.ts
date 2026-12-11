// Preflight canary for scripts/rerun-corpus.sh (Opus r5): the PDF identity
// check must actually run. It abstains silently when pdftotext is missing,
// when PDF_IDENTITY_CHECK=off, or when a file cannot be read, and then a filed
// PDF of another paper would feed a card. A made-up title must be flagged
// against at least one real filed PDF. Exit 0 when it is, 2 when not.
import Database from 'better-sqlite3';
import { dirname } from 'node:path';
import { realpathSync } from 'node:fs';
import { filedPdfMismatch } from '../src/lib/pdf-identity.ts';

const dbPath = process.env.DB_PATH || 'oncbrain.db';
if (process.env.PDF_IDENTITY_CHECK === 'off') {
  console.log('PDF_IDENTITY_CHECK=off');
  process.exit(2);
}
const db = new Database(dbPath, { readonly: true, fileMustExist: true });
const rows = db.prepare("select pdf_path from papers where pdf_path is not null and pdf_path <> '' order by id limit 12").all() as Array<{ pdf_path: string }>;
const roots = [process.cwd(), dirname(realpathSync(dbPath))];
for (const r of rows) {
  const why = filedPdfMismatch({ title: 'Qxzv canary title that names no real paper', doi: null, pdf_path: r.pdf_path }, roots);
  if (why) {
    console.log(`identity check runs (${r.pdf_path})`);
    process.exit(0);
  }
}
console.log(`identity check flagged none of ${rows.length} filed PDFs for a made-up title (pdftotext missing or files unreadable)`);
process.exit(2);
