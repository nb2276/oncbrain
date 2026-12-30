// npm run audit:nightly [-- --notify] [--hours=26] [--dates=d1,d2] [--log=<cron log>] [--no-deploy]
//
// Runs last in scripts/daily-build.sh. Checks what the night's steps left
// behind (see src/lib/nightly-audit.ts), writes data/.cache/audit/<date>.md,
// prints the report into the cron log, and with --notify DMs the curator
// every night: the DM is also the proof that the run happened.
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb, getCuratorChatId } from '../src/lib/db.ts';
import { sendMessage } from '../src/lib/telegram-ingest.ts';
import { ocrFile } from '../src/lib/vision-ocr.ts';
import { waitForDeployedDate } from '../src/lib/deploy-ready.ts';
import { siteUrlFromEnv } from '../src/lib/notify-cli.ts';
import {
  artifactFindings,
  canaryFindings,
  deployFindings,
  enrichmentFindings,
  formatFull,
  formatReport,
  lastRunSection,
  logFindings,
  orphanFindings,
  paperFindings,
  postOcrFindings,
  summarize,
  type Finding,
} from '../src/lib/nightly-audit.ts';

const ROOT = resolve(import.meta.dirname, '..');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name: string) => process.argv.includes(`--${name}`);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const git = (...a: string[]) => {
  try {
    return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};

async function main(): Promise<void> {
  const now = Date.now();
  const hours = Number(arg('hours') ?? 26);
  const since = now - hours * 3600_000;
  const runDate = ymd(new Date());
  const yesterday = ymd(new Date(now - 86400_000));
  const findings: Finding[] = [];
  const db = openDb();

  // What is published: origin/main, fetched now.
  git('fetch', '-q', 'origin');
  const sinceIso = new Date(since).toISOString();
  const changed = (git('log', 'origin/main', `--since=${sinceIso}`, '--name-only', '--format=', '--', 'data/digests') ?? '')
    .split('\n')
    .map((l) => l.match(/data\/digests\/(\d{4}-\d{2}-\d{2})\.json$/)?.[1])
    .filter((d): d is string => !!d);
  const extra = (arg('dates') ?? '').split(/[\s,]+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const dates = [...new Set([yesterday, runDate, ...changed, ...extra])].sort();
  const base = git('rev-list', '-1', `--before=${sinceIso}`, 'origin/main')?.trim() || null;

  // 1. Post images on the dates built this run, and posts added in the window.
  type B = { id: number; bookmark_date: string; image_urls: string | null; image_ocr_texts: string | null; created_at: number };
  const marks = dates.map(() => '?').join(',');
  const posts = db
    .prepare(`select id, bookmark_date, image_urls, image_ocr_texts, created_at from bookmarks where bookmark_date in (${marks}) or created_at >= ?`)
    .all(...dates, since) as B[];
  const parse = (s: string | null): unknown[] => {
    try {
      const v = JSON.parse(s ?? '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  findings.push(
    ...postOcrFindings(
      posts.map((b) => ({
        id: b.id,
        date: b.bookmark_date,
        images: parse(b.image_urls).length,
        recognized: parse(b.image_ocr_texts).filter((e) => (typeof e === 'string' ? e : (e as { text?: string })?.text ?? '').trim().length > 0).length,
      })),
    ),
  );

  // 2. Canary: Vision reads a known image in a fresh (cold) process now.
  const t0 = Date.now();
  const canary = await ocrFile(join(ROOT, 'test/fixtures/ocr-canary.png'));
  findings.push(...canaryFindings({ text: canary.status === 'ok' ? canary.entry.text : null, ms: Date.now() - t0, error: canary.reason ?? canary.status }, ['canary', '0.62']));

  // 3. Inbox items received or attempted in the window.
  type I = { id: number; type: string; raw_target: string; enrichment_status: string; enrichment_error: string | null; enrichment_attempted_at: number | null; received_at: number };
  const inbox = db
    .prepare('select id, type, raw_target, enrichment_status, enrichment_error, enrichment_attempted_at, received_at from inbox_items where received_at >= ? or enrichment_attempted_at >= ? or enrichment_status = ?')
    .all(since, since, 'pending') as I[];
  findings.push(
    ...enrichmentFindings(
      inbox.map((r) => ({ id: r.id, type: r.type, target: r.raw_target, status: r.enrichment_status, error: r.enrichment_error, attemptedAt: r.enrichment_attempted_at, receivedAt: r.received_at })),
      now,
    ),
  );

  // 4. Papers added in the window.
  type P = { id: number; title: string | null; pdf_path: string | null; ft: number; ab: number; fo: number; bookmark_date: string };
  const papers = db
    .prepare('select id, title, pdf_path, length(coalesce(fulltext_excerpt_md, \'\')) ft, length(coalesce(abstract, \'\')) ab, length(coalesce(figure_ocr_md, \'\')) fo, bookmark_date from papers where created_at >= ?')
    .all(since) as P[];
  findings.push(...paperFindings(papers.map((p) => ({ id: p.id, title: p.title, hasPdf: !!p.pdf_path, fulltextChars: p.ft, abstractChars: p.ab, figureOcrChars: p.fo }))));

  // 5. New sources on a published card (any date: a source can file on an older date).
  const published = new Set<string>();
  const files = (git('ls-tree', '--name-only', 'origin/main', 'data/digests/') ?? '').split('\n').filter((f) => f.endsWith('.json'));
  const rawAt = (rev: string, path: string) => git('show', `${rev}:${path}`);
  for (const f of files) {
    const raw = rawAt('origin/main', f);
    if (!raw) continue;
    try {
      for (const s of JSON.parse(raw).digest?.sites ?? []) for (const st of s.studies ?? []) for (const r of st.source_ids ?? []) published.add(`${r.type === 'bookmark' ? 'tweet' : r.type}:${r.id}`);
    } catch {
      /* reported by the artifact check */
    }
  }
  const newSources = [
    ...posts.filter((b) => b.created_at >= since).map((b) => ({ type: 'tweet', id: b.id, label: `post ${b.id}`, date: b.bookmark_date })),
    ...papers.map((p) => ({ type: 'paper', id: p.id, label: p.title ?? `paper ${p.id}`, date: p.bookmark_date })),
  ];
  findings.push(...orphanFindings(newSources, published));

  // 6 + 7. Published dates: the artifact and the live page.
  for (const d of dates) {
    const path = `data/digests/${d}.json`;
    const raw = rawAt('origin/main', path);
    if (raw == null && !changed.includes(d)) continue; // no digest that day, nothing built
    let prev: number | null = null;
    const old = base ? rawAt(base, path) : null;
    if (old) {
      try {
        prev = (JSON.parse(old).digest?.sites ?? []).reduce((n: number, s: { studies?: unknown[] }) => n + (s.studies?.length ?? 0), 0);
      } catch {
        prev = null;
      }
    }
    findings.push(...artifactFindings(d, raw, prev));
    if (raw && changed.includes(d) && !flag('no-deploy')) {
      let stamp: number | undefined;
      try {
        stamp = JSON.parse(raw).generated_at;
      } catch {
        stamp = undefined;
      }
      const r = await waitForDeployedDate(d, { siteUrl: siteUrlFromEnv(), expectBuildStamp: stamp, log: () => {} });
      findings.push(...deployFindings(d, r));
    }
  }

  // 8. This run's log.
  const logPath = arg('log') ?? join(homedir(), 'Library/Logs/oncbrain-cron.log');
  if (existsSync(logPath)) findings.push(...logFindings(lastRunSection(readFileSync(logPath, 'utf8'))));
  else findings.push({ check: 'run log', level: 'warn', detail: `no log at ${logPath}` });

  // Report.
  const dir = join(ROOT, 'data/.cache/audit');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${runDate}.md`), formatFull(runDate, findings));
  const text = formatReport(runDate, findings);
  console.log(text);
  console.log(`(full report: data/.cache/audit/${runDate}.md)`);

  if (flag('notify')) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = getCuratorChatId(db);
    if (!token || chatId == null) console.log('audit: no bot token or curator chat, not sent');
    else {
      try {
        await sendMessage(token, chatId, text, { disableWebPagePreview: true });
        // daily-build.sh looks for this exact line; without it the backup alert goes out.
        console.log('audit: DM sent');
      } catch (e) {
        console.log(`audit: DM failed: ${(e as Error).message}`);
      }
    }
  }
  process.exitCode = summarize(findings).fails > 0 ? 1 : 0;
}

main().catch((e) => {
  console.error(`audit:nightly crashed: ${(e as Error).stack ?? e}`);
  process.exitCode = 2;
});
