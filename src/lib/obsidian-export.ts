// Render a digest artifact as Obsidian-flavored markdown.
//
// What Obsidian gets that the JSON/HTML doesn't:
//   - YAML frontmatter (Obsidian shows in Properties pane, drives queries)
//   - Wikilinks [[NCT04567890]] / [[PMID 12345]] / [[ASCO 2026]] — Obsidian's
//     graph view connects everything
//   - Callouts > [!summary] / > [!info] for visual emphasis
//   - Tags (#oncology/digest etc.) for the tag panel
//
// Output is committed alongside the JSON. User points Obsidian at data/obsidian/
// (open as vault, or symlink into an existing vault).

import { armsLabel, armLine, designRowText, type DesignArm } from './design-brief.ts';
import { exclusionLabels, notYetLabelText, emptyNotForText, type CardBrief } from './card-brief.ts';
import { gText } from './grounded-text.ts';
import { archivedMediaPath } from './tweet-media-archive.ts';

export type DigestArtifactForExport = {
  date: string; // YYYY-MM-DD
  conference: { slug: string; name: string } | null;
  generated_at: number;
  digest: {
    top_line: string;
    tldr: string;
    sites: Array<{
      disease_site: string;
      intro: string | null;
      studies: Array<{
        name: string;
        tldr: string;
        details: Array<
          | string
          | { text: string; subdetails: string[] }
          | { text: string; table: { columns: string[]; rows: string[][] } }
          | { text: string } // v0.26: plain { text, source_tier? } bullet — no subdetails
        >;
        // v0.10: figure gallery. Older artifacts carry the single key_figure_*
        // pair below; the render loop normalizes both shapes.
        figures?: Array<{
          url: string;
          caption?: string | { columns: string[]; rows: string[][] } | null;
        }>;
        key_figure_url?: string | null;
        // v0.4.3: caption can be string or table form
        key_figure_caption?: string | { columns: string[]; rows: string[][] } | null;
        nct: string | null;
        tweet_ids: number[];
        // v0.5+: typed source refs; renderer falls back to tweet_ids when absent.
        source_ids?: Array<{ type: 'tweet' | 'paper' | 'slide'; id: number }>;
        // v0.22: perspective-framed "Why it matters" prose + its lens label.
        design_brief?: { size: string | null; arms: Array<DesignArm | string> } | null;
        card_brief?: CardBrief | null;
        methodology?: string | null;
        significance?: string | null;
        significance_perspective?: string | null;
        open_questions?: string[] | null;
        // v0.59: a talk's summary + adversarial read, and the trials it cites.
        content_type?: string;
        presentation?: { speaker: string | null; summary: string | null; critique: string[] } | null;
        discussed_trials?: string[];
      }>;
      open_questions: string[] | null;
    }>;
    meta?: {
      clusters_total: number;
      studies_analyzed: number;
      dropped: Array<{ slug: string; name: string; reason: string }>;
      ocr_available: boolean;
    };
  };
  bookmarks: Array<{
    id: number;
    url: string;
    author_handle: string | null;
    author_name: string | null;
    text: string;
    note: string | null;
    fetched_via: string;
    conference_slug: string | null;
    // v0.59: the archive path is derived from these, so a presentation's
    // sources can embed the vault copy of each slide.
    bookmark_date?: string;
    image_urls?: string[];
  }>;
  papers?: Array<{
    id: number;
    pmid: string | null; // v0.8: DOI-only / PDF-only papers have no PMID
    doi: string | null;
    pmc_id: string | null;
    title: string;
    authors: string[];
    journal: string | null;
    pub_date: string | null;
    abstract: string | null;
    source_url?: string | null; // v0.15.3: curator-submitted article URL (the link for trade-press papers)
    pdf_path?: string | null; // v0.8 PR2: filed full-text PDF (local vault)
    note: string | null;
  }>;
  slides?: Array<{
    id: number;
    file_path: string;
    source_label: string | null;
    ocr_text: string | null;
    note: string | null;
  }>;
};

export type ObsidianRenderOptions = {
  publicSiteUrl?: string; // e.g. https://oncbrain.oncologytoolkit.com
};

export function renderObsidian(
  artifact: DigestArtifactForExport,
  opts: ObsidianRenderOptions = {},
): string {
  return [renderFrontmatter(artifact, opts), renderBody(artifact)].join('\n') + '\n';
}

// Regexes that match the same citation forms as src/lib/extract.ts, but emit
// Obsidian wikilinks `[[NCT04567890]]` instead of <a> tags. Trial numbers and
// PMIDs become standalone notes Obsidian can backlink across digests.
const NCT_RE = /\bNCT\d{8}\b/gi;
const PMID_RE = /\b(?:PMID|PubMed)[:\s]\s*(\d{4,9})\b/gi;
const DOI_RE = /(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,}\/[^\s"<>)]+)/gi;

export function wikilinkify(text: string): string {
  if (!text) return '';
  type Span = { start: number; end: number; label: string };
  const spans: Span[] = [];

  const collect = (re: RegExp, labelFor: (m: RegExpExecArray) => string) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      spans.push({ start: m.index, end: m.index + m[0]!.length, label: labelFor(m) });
    }
  };

  collect(new RegExp(NCT_RE.source, 'gi'), (m) => m[0]!.toUpperCase());
  collect(new RegExp(PMID_RE.source, 'gi'), (m) => `PMID ${m[1]!}`);
  collect(new RegExp(DOI_RE.source, 'gi'), (m) => `doi:${m[1]!}`);

  // First-wins on overlap.
  spans.sort((a, b) => a.start - b.start);
  const filtered: Span[] = [];
  let cursor = 0;
  for (const s of spans) {
    if (s.start < cursor) continue;
    filtered.push(s);
    cursor = s.end;
  }

  let out = '';
  let last = 0;
  for (const s of filtered) {
    out += text.slice(last, s.start);
    out += `[[${s.label}]]`;
    last = s.end;
  }
  out += text.slice(last);
  return out;
}

function renderFrontmatter(artifact: DigestArtifactForExport, opts: ObsidianRenderOptions): string {
  const tags = ['oncology/digest'];
  if (artifact.conference) {
    const confTag = artifact.conference.slug
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-');
    tags.push(`conference/${confTag}`);
  }
  const year = artifact.date.slice(0, 4);
  tags.push(`year/${year}`);

  const url = opts.publicSiteUrl ? `${opts.publicSiteUrl.replace(/\/$/, '')}/${artifact.date}/` : null;

  const lines = ['---', `date: ${artifact.date}`];
  if (artifact.conference) {
    lines.push(`conference: ${quote(artifact.conference.name)}`);
    lines.push(`conference-slug: ${artifact.conference.slug}`);
  }
  lines.push(`source-count: ${artifact.bookmarks.length}`);
  if (url) lines.push(`url: ${url}`);
  lines.push('tags:');
  for (const t of tags) lines.push(`  - ${t}`);
  lines.push('---');
  return lines.join('\n');
}

// Disease-site label/emoji map. Duplicated from disease-sites.ts to keep
// obsidian-export.ts importable in test/runtime contexts without pulling the
// full Astro graph; the source of truth is src/lib/disease-sites.ts and these
// strings should match it.
const SITE_LABEL: Record<string, { label: string; emoji: string }> = {
  cns: { label: 'CNS', emoji: '🧠' },
  'head-neck': { label: 'Head & Neck', emoji: '👄' },
  thoracic: { label: 'Thoracic / Lung', emoji: '🫁' },
  breast: { label: 'Breast', emoji: '🎀' },
  'upper-gi': { label: 'GI Upper', emoji: '🍽️' },
  hepatobiliary: { label: 'Hepatobiliary', emoji: '🟡' },
  'lower-gi': { label: 'GI Lower', emoji: '🌀' },
  gyn: { label: 'Gynecologic', emoji: '🌷' },
  prostate: { label: 'Prostate', emoji: '🌰' },
  bladder: { label: 'Bladder', emoji: '💧' },
  kidney: { label: 'Kidney', emoji: '🫘' },
  'gu-other': { label: 'Germ Cell / Other GU', emoji: '♂️' },
  skin: { label: 'Skin / Melanoma', emoji: '🌞' },
  sarcoma: { label: 'Sarcoma', emoji: '🦴' },
  leukemia: { label: 'Leukemia', emoji: '🩸' },
  lymphoma: { label: 'Lymphoma', emoji: '🌐' },
  myeloma: { label: 'Myeloma / Plasma Cell', emoji: '🩹' },
  'oligo-mets': { label: 'Oligometastatic / Mets', emoji: '🎯' },
  supportive: { label: 'Supportive / QoL', emoji: '🤝' },
  safety: { label: 'Safety / Regulatory', emoji: '⚠️' },
  'multi-site': { label: 'Cross-cutting', emoji: '📊' },
  other: { label: 'Other', emoji: '📋' },
};

function siteHeader(slug: string): { label: string; emoji: string } {
  return SITE_LABEL[slug] ?? SITE_LABEL['other']!;
}

function renderBody(artifact: DigestArtifactForExport): string {
  const { date, conference, digest, bookmarks } = artifact;
  const bookmarksById = new Map(bookmarks.map((b) => [b.id, b]));
  const papersById = new Map((artifact.papers ?? []).map((p) => [p.id, p]));
  const slidesById = new Map((artifact.slides ?? []).map((s) => [s.id, s]));
  const titleSuffix = conference ? ` — ${conference.name}` : '';

  const lines: string[] = [];
  lines.push('', `# ${date}${titleSuffix}`, '');

  if (digest.top_line) {
    lines.push(`**${wikilinkify(digest.top_line)}**`, '');
  }

  lines.push('> [!summary] TL;DR');
  for (const line of wikilinkify(digest.tldr).split('\n')) {
    lines.push(`> ${line}`);
  }
  lines.push('');

  for (const site of digest.sites) {
    const header = siteHeader(site.disease_site);
    lines.push(`## ${header.emoji} ${header.label}`, '');

    if (site.intro) {
      lines.push(wikilinkify(site.intro), '');
    }

    for (const study of site.studies) {
      const nctSuffix = study.nct ? ` · [[${study.nct}]]` : '';
      lines.push(`### ${study.name}${nctSuffix}`, '');
      lines.push(`> ${wikilinkify(study.tldr)}`, '');

      // v0.64: the trial question (arms, then study type + size), the same
      // rows the card rests on. Absent on older artifacts.
      const brief = study.design_brief;
      if (brief && typeof brief === 'object') {
        const arms = Array.isArray(brief.arms)
          ? brief.arms.map((a) => armLine(a)).filter((a) => a.trim())
          : [];
        if (arms.length > 0) {
          lines.push(`**${armsLabel({ arms }, study.content_type)}:** ${wikilinkify(arms.join(' vs '))}`);
        }
        const designLine = designRowText(study.methodology ?? null, brief.size);
        if (designLine) lines.push(`**Design:** ${wikilinkify(designLine)}`);
        if (arms.length > 0 || designLine) lines.push('');
      }

      // v0.65: the clinic brief, in the card's order: question, who, fits /
      // not for, the chart's share line, not yet, then the three folds.
      const cb = study.card_brief;
      if (cb && typeof cb === 'object') {
        const labels = exclusionLabels(cb.card_kind);
        const postOnly = (study.source_ids ?? []).length > 0 && (study.source_ids ?? []).every((r) => r.type === 'tweet');
        if (cb.question) lines.push(`**Asked:** ${wikilinkify(cb.question)}`);
        if (cb.key_point) lines.push(`**Key point:** ${wikilinkify(cb.key_point)}`);
        if (cb.who) lines.push(`**${cb.card_kind === 'consensus' ? 'Panel' : 'Who'}:** ${wikilinkify(gText(cb.who))}`);
        if (cb.fits?.length) lines.push(`**${labels.fits}:** ${wikilinkify(cb.fits.map((f) => f.text).join(' · '))}`);
        if (cb.card_kind !== 'editorial') {
          lines.push(`**${labels.notFor}:** ${cb.not_for?.length ? wikilinkify(cb.not_for.map((f) => f.text).join(' · ')) : emptyNotForText(cb.not_for_status, postOnly)}`);
        }
        if (cb.share_line) lines.push(`**Result:** ${wikilinkify(gText(cb.share_line))}`);
        if (cb.not_yet?.length) lines.push(`**${notYetLabelText(cb.not_yet_label, postOnly)}:** ${wikilinkify(cb.not_yet.map((f) => f.text).join(' · '))}`);
        lines.push('');
        const foldTitles: Array<[keyof CardBrief['folds'], string]> = [
          ['more', 'What else did it find?'],
          ['sure', 'How sure can we be?'],
          ['compare', 'Compared with other work'],
          ['methods', 'How it was done'],
        ];
        for (const [key, title] of foldTitles) {
          const items = cb.folds?.[key] ?? [];
          if (items.length === 0) continue;
          lines.push(`**${title}**`);
          for (const g of items) lines.push(`- ${wikilinkify(gText(g))}`);
          lines.push('');
        }
      }

      // v0.22: perspective-framed "Why it matters" prose as an Obsidian callout,
      // heading carrying the active lens label when stamped. Faithful twin of
      // the site's significance callout.
      if (typeof study.significance === 'string' && study.significance.trim()) {
        const lens =
          typeof study.significance_perspective === 'string' &&
          study.significance_perspective.trim()
            ? ` · ${study.significance_perspective.trim()}`
            : '';
        lines.push(`> [!info] Why it matters${lens}`);
        for (const line of wikilinkify(study.significance.trim()).split('\n')) {
          lines.push(`> ${line}`);
        }
        lines.push('');
      }

      // v0.59: a talk's summary + adversarial read, as two callouts so the
      // argument and its critique stay visibly separate in the vault too.
      const pres = study.content_type === 'presentation' ? study.presentation : null;
      if (pres) {
        if (pres.summary) {
          lines.push(`> [!abstract] Presentation${pres.speaker ? ` · ${pres.speaker}` : ''}`);
          for (const line of wikilinkify(pres.summary).split('\n')) lines.push(`> ${line}`);
          lines.push('');
        }
        if (pres.critique.length > 0) {
          lines.push('> [!warning] Adversarial read');
          for (const c of pres.critique) lines.push(`> - ${wikilinkify(c)}`);
          lines.push('');
        }
      }
      if (study.content_type === 'presentation' && study.discussed_trials?.length) {
        lines.push(`**Trials cited:** ${study.discussed_trials.join(' · ')}`, '');
      }

      // v0.10: render the figure gallery. Normalize the v0.4 single-figure
      // shape (key_figure_url/caption) into the array so old artifacts export
      // identically.
      const studyFigures =
        study.figures && study.figures.length > 0
          ? study.figures
          : study.key_figure_url
            ? [{ url: study.key_figure_url, caption: study.key_figure_caption ?? null }]
            : [];
      for (const fig of studyFigures) {
        const cap = fig.caption;
        const altText = typeof cap === 'string' && cap ? cap : study.name;
        lines.push(`![${altText}](${fig.url})`);
        if (typeof cap === 'string' && cap) {
          lines.push(`*${cap}*`);
        } else if (cap && typeof cap !== 'string') {
          // Table caption: render as a small markdown table immediately
          // after the figure. Same syntax as details-table rendering.
          const escapeCell = (c: string) => wikilinkify(c).replace(/\|/g, '\\|');
          lines.push('');
          lines.push(`| ${cap.columns.map(escapeCell).join(' | ')} |`);
          lines.push(`|${cap.columns.map(() => '---').join('|')}|`);
          for (const row of cap.rows) {
            lines.push(`| ${row.map(escapeCell).join(' | ')} |`);
          }
        }
        lines.push('');
      }

      if (study.details.length > 0) {
        for (const d of study.details) {
          if (typeof d === 'string') {
            lines.push(`- ${wikilinkify(d)}`);
          } else if ('table' in d) {
            lines.push(`- ${wikilinkify(d.text)}`);
            // Markdown table — Obsidian and standard markdown viewers both render.
            // Header row + separator + data rows. Cell text is wikilinkified.
            const escapeCell = (c: string) => wikilinkify(c).replace(/\|/g, '\\|');
            lines.push('');
            lines.push(`  | ${d.table.columns.map(escapeCell).join(' | ')} |`);
            lines.push(`  |${d.table.columns.map(() => '---').join('|')}|`);
            for (const row of d.table.rows) {
              lines.push(`  | ${row.map(escapeCell).join(' | ')} |`);
            }
            lines.push('');
          } else {
            lines.push(`- ${wikilinkify(d.text)}`);
            // v0.26: a plain { text, source_tier? } bullet carries no subdetails.
            if ('subdetails' in d) {
              for (const sub of d.subdetails) {
                lines.push(`  - ${wikilinkify(sub)}`);
              }
            }
          }
        }
        lines.push('');
      }

      // v0.5: walk source_ids (typed); fall back to tweet_ids for v0.4
      // artifacts. Tweet sources render as inline blockquotes; papers and
      // slides get their own line format with source-type pills.
      const refs: Array<{ type: 'tweet' | 'paper' | 'slide'; id: number }> =
        study.source_ids ?? study.tweet_ids.map((id) => ({ type: 'tweet' as const, id }));
      if (refs.length > 0) {
        lines.push('**Sources:**');
        for (const ref of refs) {
          if (ref.type === 'tweet') {
            const b = bookmarksById.get(ref.id);
            if (!b) continue;
            const who = b.author_name ?? b.author_handle ?? 'unknown';
            const handleSuffix = b.author_handle && b.author_name ? ` (${b.author_handle})` : '';
            lines.push(`- 🐦 [${who}${handleSuffix}](${b.url})`);
            lines.push(`  > ${wikilinkify(b.text).replace(/\n/g, '\n  > ')}`);
            // v0.59: a talk's slides from the local archive (gitignored
            // media/ subtree), so the deck survives the post being deleted.
            if (study.content_type === 'presentation' && b.bookmark_date) {
              for (const url of b.image_urls ?? []) {
                const rel = archivedMediaPath(b.bookmark_date, url);
                if (rel) lines.push(`  - ![[${rel}]]`);
              }
            }
            if (b.note) lines.push(`  - 📝 *Curator note:* ${b.note}`);
          } else if (ref.type === 'paper') {
            const p = papersById.get(ref.id);
            if (!p) continue;
            const authorList = p.authors.slice(0, 3).join('; ') + (p.authors.length > 3 ? ' et al.' : '');
            // v0.8: pmid may be null (DOI-only / PDF-only paper) — lead with
            // the PMID wikilink only when present.
            const idTag = p.pmid ? `[[PMID ${p.pmid}]] ` : '';
            // Percent-encode ')' so a DOI/URL containing it (e.g. 10.1002/(SICI)…)
            // doesn't terminate the markdown link target early.
            const mdUrl = (u: string) => u.replace(/\)/g, '%29');
            const doiSuffix = p.doi ? `. [doi:${p.doi}](${mdUrl(`https://doi.org/${p.doi}`)})` : '';
            // v0.15.3: link the source article when present and not the
            // doi.org/dx.doi.org resolver we already render (anchored so a URL
            // merely containing "doi.org/" isn't false-suppressed). The only link
            // for trade-press papers.
            const articleSuffix =
              p.source_url && !(p.doi && /^https?:\/\/(www\.|dx\.)?doi\.org\//i.test(p.source_url))
                ? `. [article](${mdUrl(p.source_url)})`
                : '';
            lines.push(
              `- 📄 ${idTag}**${p.title}** — ${authorList}${
                p.journal ? `. *${p.journal}*` : ''
              }${p.pub_date ? ` (${p.pub_date.slice(0, 7)})` : ''}${doiSuffix}${articleSuffix}`,
            );
            if (p.abstract) {
              lines.push(`  > ${wikilinkify(p.abstract).replace(/\n+/g, '\n  > ')}`);
            }
            // v0.8 PR2: link the filed full-text PDF. Vault-local only — the
            // path is under the gitignored papers/ subtree and never published.
            if (p.pdf_path) {
              const vaultRel = p.pdf_path.replace(/^data\/obsidian\//, '');
              lines.push(`  - 📎 [[${vaultRel}|${study.name} (full text)]]`);
            }
            if (p.note) lines.push(`  - 📝 *Curator note:* ${p.note}`);
          } else {
            const s = slidesById.get(ref.id);
            if (!s) continue;
            const label = s.source_label ? ` — ${s.source_label}` : '';
            lines.push(`- 🩻 Slide photo${label}`);
            lines.push(`  - ![slide](${s.file_path})`);
            if (s.ocr_text) {
              const trimmed = s.ocr_text.length > 400 ? s.ocr_text.slice(0, 400) + '…' : s.ocr_text;
              lines.push(`  > OCR: ${trimmed.replace(/\n+/g, ' ')}`);
            }
            if (s.note) lines.push(`  - 📝 *Curator note:* ${s.note}`);
          }
        }
        lines.push('');
      }

      // v0.8.1: per-study open questions, rendered under each study.
      if (study.open_questions && study.open_questions.length > 0) {
        lines.push('> [!question] Open questions');
        for (const q of study.open_questions) lines.push(`> - ${wikilinkify(q)}`);
        lines.push('');
      }
    }

    // Back-compat: older artifacts carried open questions at the site level;
    // render those only when no study in this site has its own (post-v0.8.1).
    if (
      !site.studies.some((s) => s.open_questions && s.open_questions.length > 0) &&
      site.open_questions &&
      site.open_questions.length > 0
    ) {
      lines.push(`> [!question] Open questions`);
      for (const q of site.open_questions) lines.push(`> - ${wikilinkify(q)}`);
      lines.push('');
    }
  }

  const seeAlso: string[] = [];
  if (conference) seeAlso.push(`[[${conference.name}]]`);
  const prev = shiftDate(date, -1);
  const next = shiftDate(date, +1);
  seeAlso.push(`[[${prev}]]`);
  seeAlso.push(`[[${next}]]`);

  // v0.4: surface build disclosures (dropped clusters, OCR availability) so
  // the reader can audit what was excluded rather than silently inferring
  // completeness.
  if (digest.meta && (digest.meta.dropped.length > 0 || !digest.meta.ocr_available)) {
    lines.push('---', '', '## Build disclosures', '');
    lines.push(
      `${digest.meta.studies_analyzed}/${digest.meta.clusters_total} study cluster${digest.meta.clusters_total === 1 ? '' : 's'} analyzed successfully.`,
    );
    if (!digest.meta.ocr_available) {
      lines.push('On-device OCR was unavailable — figure captions omitted.');
    }
    if (digest.meta.dropped.length > 0) {
      lines.push('', '**Dropped clusters:**', '');
      for (const d of digest.meta.dropped) {
        lines.push(`- **${d.name}** (\`${d.slug}\`): ${d.reason}`);
      }
    }
    lines.push('');
  }

  lines.push('---', '', '## See also', '');
  for (const s of seeAlso) lines.push(`- ${s}`);
  lines.push('');

  return lines.join('\n');
}

// Shift a YYYY-MM-DD string by N days (positive or negative). Returns YYYY-MM-DD.
function shiftDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map((s) => parseInt(s, 10)) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

// YAML scalar that contains characters needing quoting (colons, # signs, etc.)
// — wrap in double quotes and escape embedded double quotes.
function quote(s: string): string {
  if (/[:#&*!|>'"%@`]/.test(s) || /^[-?\s]/.test(s) || /\s$/.test(s)) {
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return s;
}

/** The note's file name for a date: `<date>-<conference>.md`, or `<date>.md`. */
export function obsidianNoteName(date: string, conferenceSlug: string | null | undefined): string {
  return conferenceSlug ? `${date}-${conferenceSlug}.md` : `${date}.md`;
}

/**
 * v0.63.1: the OTHER generated notes for this date in `files`. A date has one
 * note, named after its day label; when the label changes on a rebuild the old
 * name would otherwise linger as a stale twin of the same digest.
 *
 * data/obsidian is the curator's real vault, so a name match is not enough: a
 * hand-made "2026-10-25-tumor-board.md" fits the pattern. A file counts only
 * when its own frontmatter says it is this pipeline's digest for this date
 * (`date: <date>` and the `oncology/digest` tag renderObsidian writes).
 */
export function staleObsidianNotes(
  files: string[],
  date: string,
  keep: string,
  read: (file: string) => string | null,
): string[] {
  const named = new RegExp(`^${date.replace(/[^0-9-]/g, '')}(?:-[a-z0-9-]+)?\\.md$`);
  return files.filter((f) => {
    if (f === keep || !named.test(f)) return false;
    const head = (read(f) ?? '').slice(0, 600);
    return /^---\n/.test(head) && head.includes(`\ndate: ${date}\n`) && /\n {2}- oncology\/digest\n/.test(head);
  });
}
