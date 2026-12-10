// Nightly audit: after the 1am run, check that each step did its job, and
// tell the curator. Each check reads what the step left behind (DB rows,
// artifacts, the live site, the run's own log), never the step's exit code:
// OCR failed silently for 38 nights (2026-11-02 to 12-09) while every exit
// code was 0, and the Florence APBI card lost its Result line because of it.
//
// Pure functions here; build/nightly-audit.ts gathers the inputs.

export type Level = 'ok' | 'warn' | 'fail';
export type Finding = { check: string; level: Level; detail: string };

const ok = (check: string, detail: string): Finding => ({ check, level: 'ok', detail });

// --- 1. Post images: every image on a post built this run was read ---------
export type PostOcr = { id: number; date: string; images: number; recognized: number };
export function postOcrFindings(posts: PostOcr[]): Finding[] {
  const withImages = posts.filter((p) => p.images > 0);
  if (withImages.length === 0) return [ok('post OCR', 'no post images in this run')];
  const out: Finding[] = [];
  const total = withImages.reduce((n, p) => n + p.images, 0);
  const read = withImages.reduce((n, p) => n + p.recognized, 0);
  for (const p of withImages) {
    if (p.recognized === 0) out.push({ check: 'post OCR', level: 'fail', detail: `post #${p.id} (${p.date}): 0/${p.images} images read` });
    else if (p.recognized < p.images) out.push({ check: 'post OCR', level: 'warn', detail: `post #${p.id} (${p.date}): ${p.recognized}/${p.images} images read` });
  }
  if (out.length === 0) out.push(ok('post OCR', `${read}/${total} images read on ${withImages.length} posts`));
  return out;
}

// --- 2. OCR canary: Vision reads a known image now -------------------------
export function canaryFindings(r: { text: string | null; ms: number; error?: string | null }, expect: string[]): Finding[] {
  if (r.text == null) return [{ check: 'OCR canary', level: 'fail', detail: `Vision OCR failed on the test image: ${r.error ?? 'no text'}` }];
  const t = r.text.toLowerCase();
  const missing = expect.filter((e) => !t.includes(e.toLowerCase()));
  if (missing.length) return [{ check: 'OCR canary', level: 'fail', detail: `Vision OCR misread the test image (missing: ${missing.join(', ')})` }];
  if (r.ms > 60_000) return [{ check: 'OCR canary', level: 'warn', detail: `Vision OCR took ${Math.round(r.ms / 1000)} s on the test image (limit 120 s cold)` }];
  return [ok('OCR canary', `Vision read the test image in ${(r.ms / 1000).toFixed(1)} s`)];
}

// --- 3. Enrichment: what was sent became a source --------------------------
export type InboxRow = { id: number; type: string; target: string; status: string; error: string | null; attemptedAt: number | null; receivedAt: number };
export function enrichmentFindings(rows: InboxRow[], now: number): Finding[] {
  const out: Finding[] = [];
  for (const r of rows) {
    if (r.status === 'enriched') continue;
    const t = r.target.length > 70 ? r.target.slice(0, 67) + '...' : r.target;
    if (r.status === 'pending' && now - r.receivedAt > 3600_000) {
      out.push({ check: 'enrichment', level: 'fail', detail: `inbox #${r.id} ${r.type} still pending: ${t}` });
    } else if (r.status.startsWith('failed')) {
      out.push({ check: 'enrichment', level: r.status === 'failed_permanent' ? 'fail' : 'warn', detail: `inbox #${r.id} ${r.type} ${r.status}: ${r.error ?? 'no error recorded'} (${t})` });
    } else if (r.status === 'deferred') {
      out.push({ check: 'enrichment', level: 'warn', detail: `inbox #${r.id} ${r.type} deferred: ${r.error ?? ''} (${t})` });
    }
  }
  if (out.length === 0) out.push(ok('enrichment', `${rows.length} item(s) enriched`));
  return out;
}

// --- 4. Papers: each new paper has text to analyse -------------------------
export type PaperRow = { id: number; title: string | null; hasPdf: boolean; fulltextChars: number; abstractChars: number; figurePages?: number | null; figureOcrChars: number };
export function paperFindings(papers: PaperRow[]): Finding[] {
  const out: Finding[] = [];
  for (const p of papers) {
    const name = `paper #${p.id} ${(p.title ?? '(no title)').slice(0, 60)}`;
    if (p.hasPdf && p.fulltextChars < 3000) out.push({ check: 'papers', level: 'fail', detail: `${name}: PDF filed but only ${p.fulltextChars} characters of text extracted` });
    else if (!p.hasPdf && p.fulltextChars === 0 && p.abstractChars === 0) out.push({ check: 'papers', level: 'warn', detail: `${name}: title only (no abstract, no text)` });
    if (p.hasPdf && (p.figurePages ?? 0) > 0 && p.figureOcrChars === 0) out.push({ check: 'papers', level: 'warn', detail: `${name}: ${p.figurePages} figure page(s) but no figure OCR` });
  }
  if (out.length === 0) out.push(ok('papers', papers.length ? `${papers.length} new paper(s) have text` : 'no new papers'));
  return out;
}

// --- 5. Every new source is on a published card ----------------------------
export function orphanFindings(newSources: Array<{ type: string; id: number; label: string; date: string }>, published: Set<string>): Finding[] {
  const out: Finding[] = [];
  for (const s of newSources) {
    if (!published.has(`${s.type}:${s.id}`)) out.push({ check: 'on a card', level: 'warn', detail: `${s.type} #${s.id} (${s.date}) is on no published card: ${s.label.slice(0, 70)}` });
  }
  if (out.length === 0) out.push(ok('on a card', newSources.length ? `${newSources.length} new source(s) are on published cards` : 'no new sources'));
  return out;
}

// --- 6. Each published date: safe and complete -----------------------------
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
export function artifactFindings(date: string, raw: string | null, previousCards: number | null): Finding[] {
  const check = `digest ${date}`;
  if (raw == null) return [{ check, level: 'fail', detail: 'artifact missing' }];
  let j: { digest?: { sites?: Array<{ studies?: Array<Record<string, unknown>> }> } };
  try {
    j = JSON.parse(raw);
  } catch (e) {
    return [{ check, level: 'fail', detail: `artifact does not parse: ${(e as Error).message}` }];
  }
  const out: Finding[] = [];
  if (/"(quotes|span|anchor)":/.test(raw)) out.push({ check, level: 'fail', detail: 'a source quote key reached the published artifact' });
  const email = raw.replace(/\\n/g, ' ').match(EMAIL);
  if (email) out.push({ check, level: 'fail', detail: `an email address is published (${email[0].replace(/^[^@]{0,3}/, '***')})` });
  const studies = (j.digest?.sites ?? []).flatMap((s) => s.studies ?? []);
  if (previousCards != null && studies.length < previousCards) out.push({ check, level: 'warn', detail: `card count fell ${previousCards} -> ${studies.length}` });
  for (const s of studies) {
    const tldr = String(s.tldr ?? '');
    if (/result withheld/i.test(tldr)) out.push({ check, level: 'warn', detail: `${s.slug}: result withheld (it could not be checked against the source)` });
  }
  if (out.length === 0) out.push(ok(check, `${studies.length} card(s), no leaks`));
  return out;
}

// --- 7. The live site carries tonight's build ------------------------------
export function deployFindings(date: string, r: { ready: boolean; reason: string }): Finding[] {
  return r.ready ? [ok(`live ${date}`, 'deployed with this build')] : [{ check: `live ${date}`, level: 'fail', detail: `live page does not carry this build (${r.reason})` }];
}

// --- 8. This run's log -----------------------------------------------------
export function logFindings(section: string): Finding[] {
  const lines = section.split('\n');
  const out: Finding[] = [];
  const pick = (re: RegExp) => lines.filter((l) => re.test(l));
  for (const l of pick(/✗/)) out.push({ check: 'run log', level: 'fail', detail: l.trim().slice(0, 160) });
  for (const l of pick(/⚠/)) out.push({ check: 'run log', level: 'warn', detail: l.trim().slice(0, 160) });
  for (const l of pick(/\[ocr\] #\d+ 0\/\d+ image/)) out.push({ check: 'run log', level: 'fail', detail: `OCR read nothing: ${l.trim()}` });
  const timeouts = pick(/timed out/i);
  if (timeouts.length) out.push({ check: 'run log', level: 'warn', detail: `${timeouts.length} time-out line(s), first: ${timeouts[0].trim().slice(0, 120)}` });
  for (const l of pick(/no Result line/)) {
    const slug = l.match(/\[phase2:([^\]]+)\]/)?.[1] ?? '?';
    out.push({ check: 'run log', level: 'warn', detail: `${slug}: card has no Result line (${l.replace(/.*no Result line:\s*/, '').slice(0, 100)})` });
  }
  const auth = pick(/not logged in|please run \/login|sign.?in (?:will )?expire|setup-token|invalid api key/i);
  if (auth.length) out.push({ check: 'run log', level: 'warn', detail: `Claude sign-in: ${auth[0].trim().slice(0, 140)}` });
  const limits = pick(/hit your (?:5-hour )?limit|usage limit|session limit/i);
  if (limits.length) out.push({ check: 'run log', level: 'warn', detail: `${limits.length} usage-limit line(s): some LLM steps did not run` });
  const withheld = pick(/\] (?:card_brief|design_brief) .*withheld/).length;
  if (withheld) out.push(ok('gates', `${withheld} card item(s) withheld by the grounding gates`));
  if (!out.some((f) => f.check === 'run log')) out.push(ok('run log', 'no failure lines'));
  return out;
}

/** The section of the cron log for the current (last) run. */
export function lastRunSection(log: string): string {
  const i = log.lastIndexOf('— oncbrain daily build');
  return i < 0 ? log : log.slice(log.lastIndexOf('\n', i) + 1);
}

// --- Report ----------------------------------------------------------------
export function summarize(findings: Finding[]): { fails: number; warns: number; checks: number } {
  return {
    fails: findings.filter((f) => f.level === 'fail').length,
    warns: findings.filter((f) => f.level === 'warn').length,
    checks: new Set(findings.map((f) => f.check)).size,
  };
}

export function formatReport(runDate: string, findings: Finding[], maxLines = 14): string {
  const { fails, warns, checks } = summarize(findings);
  const head =
    fails === 0 && warns === 0
      ? `✅ Nightly audit ${runDate}: ${checks} checks passed`
      : `${fails ? '❌' : '⚠️'} Nightly audit ${runDate}: ${fails} failed, ${warns} warning(s), ${checks} checks`;
  const bad = [...findings.filter((f) => f.level === 'fail'), ...findings.filter((f) => f.level === 'warn')];
  const lines = bad.slice(0, maxLines).map((f) => `${f.level === 'fail' ? '✗' : '!'} ${f.check}: ${f.detail}`);
  if (bad.length > maxLines) lines.push(`... ${bad.length - maxLines} more in the audit file`);
  const good = findings.filter((f) => f.level === 'ok').map((f) => `✓ ${f.check}: ${f.detail}`);
  return [head, ...lines, ...(bad.length ? [] : good)].join('\n');
}

export function formatFull(runDate: string, findings: Finding[]): string {
  const sym = { ok: '✓', warn: '!', fail: '✗' } as const;
  return [`# Nightly audit ${runDate}`, '', ...findings.map((f) => `- ${sym[f.level]} **${f.check}**: ${f.detail}`), ''].join('\n');
}
