// Opus review r5 and Fable sample review r3 (2026-12-10): each probe that
// failed, as a test. The swapped or unsupported form is refused; the true form
// is kept.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { armFailure } from '../src/lib/meaning-gate.ts';
import { attributionCheck, questionCheck, dropContradictedAbsence, type ProseStudy } from '../src/lib/prose-gate.ts';
import { groundPresentation } from '../src/lib/content-type.ts';
import { makeGroundCtx } from '../src/lib/grounded-text.ts';
import { parseStudyAgentResponse, validateCardBrief, validateDesignBrief, type DigestInputTweet } from '../src/lib/llm-pipeline.ts';

const run = (text: string, quotes: string[], arms: Array<{ name: string; aliases?: string[] }>) => armFailure(text, quotes, arms, true, makeGroundCtx(quotes.join('\n')));

describe('Opus r5: arm binding', () => {
  it('the short name of "RT alone" never binds inside the other arm\'s regimen', () => {
    const arms = [{ name: 'RT alone' }, { name: 'Chemoradiotherapy' }];
    const q = ['62% with chemoradiotherapy and 50% with RT alone'];
    expect(run('Chemoradiotherapy did not help: 5-year OS was 50% with RT plus weekly cisplatin.', q, arms)).not.toBeNull();
    expect(run('5-year OS was 62% with RT plus weekly cisplatin and 50% with RT alone.', q, arms)).toBeNull();
    const cross = [{ name: 'Surgery alone' }, { name: 'Neoadjuvant chemoradiotherapy plus surgery' }];
    expect(run('5-year OS was 47% with neoadjuvant chemoradiotherapy followed by surgery vs 34% with surgery alone.', ['47% with neoadjuvant chemoradiotherapy plus surgery and 34% with surgery alone'], cross)).toBeNull();
  });
  it('"A + B" in the quote is "A plus B" and "B plus A" on the card', () => {
    const arms = [{ name: 'RT alone' }, { name: 'RT plus cetuximab' }];
    const q = ['Median OS was 49.0 months with RT + cetuximab and 29.3 months with RT alone'];
    expect(run('Median OS was 49.0 months with RT plus cetuximab vs 29.3 months with RT alone.', q, arms)).toBeNull();
    expect(run('Median OS was 29.3 months with RT plus cetuximab vs 49.0 months with RT alone.', q, arms)).not.toBeNull();
    const adt = [{ name: 'ADT alone' }, { name: 'RT plus ADT' }];
    expect(run('10-year OS was 66% with ADT plus RT vs 74% with ADT alone.', ['10-year OS was 74% with RT + ADT and 66% with ADT alone'], adt)).not.toBeNull();
  });
  it('"radiotherapy" in the quote is the arm the alias spells "radiation"', () => {
    const arms = [{ name: 'RT+pembro', aliases: ['radiation plus pembrolizumab'] }, { name: 'RT alone', aliases: ['radiation alone'] }];
    const q = ['70% with radiotherapy plus pembrolizumab versus 73% with radiotherapy alone (P=0.68)'];
    expect(run('RFS at 3 years was 70% with RT+pembro vs 73% with RT alone (p=0.68).', q, arms)).toBeNull();
    expect(run('RFS at 3 years was 73% with RT+pembro vs 70% with RT alone (p=0.68).', q, arms)).not.toBeNull();
  });
  it('a rate before "CI" and a response rate "RR 30.1%" are arm values; "Grade 2" is not', () => {
    const arms = [{ name: 'SBRT' }, { name: 'conventional RT' }];
    expect(run('2-yr LC 80.2% CI 75.0-85.0 with SBRT vs 91.5% CI 88.0-94.0 with conventional RT.', ['2-year LC was 91.5% with SBRT and 80.2% with conventional RT'], arms)).not.toBeNull();
    expect(run('With SBRT, RR 30.1%; with conventional RT, RR 45.2%.', ['Response rate was 45.2% with SBRT and 30.1% with conventional RT'], arms)).not.toBeNull();
    const g = ['Grade 2 toxicity was 6.2% with conventional RT and 12.5% with SBRT'];
    expect(run('Grade 2 toxicity was 12.5% with SBRT and 6.2% with conventional RT.', g, arms)).toBeNull();
    expect(run('Grade 2 toxicity was low in each arm: with SBRT, 6.2%, or with conventional RT, 12.5%.', g, arms)).not.toBeNull();
  });
  it('Fable r3 B2: a slide column list binds each value to the arm label above it', () => {
    const arms = [{ name: 'Upfront RT' }, { name: 'Delayed RT' }];
    const nec = ['Radiation Necrosis\nGr 0\nGr 1\nGr 2\nGr 3\nUpfront RT (n-102)\n65(63.7%)\n16(15.7%)\n18(17.6%)\n06 (5.8%)\nDelayed RT (n-40)\nMedian FU (14 m)\n30 (75%)\n07(17.5%)\n03 (7.5%)\n00'];
    expect(run('Grade 3 radiation necrosis: 5.8% with Upfront RT (n=102) vs none with Delayed RT (n=40).', nec, arms)).toBeNull();
    expect(run('Grade 3 radiation necrosis: 5.8% with Delayed RT vs none with Upfront RT.', nec, arms)).not.toBeNull();
    const pfs = ['Upfront RT\n(n-105)\n61\n18.2\n(15.8,25.2)\n38.3%\n(28.9,50.6)\nDelayed RT\n(n-103)\n66\n14.8\n(12.9,19.6)\n30.8%'];
    expect(run('2-year intracranial PFS was 38.3% with Upfront RT vs 30.8% with Delayed RT.', pfs, arms)).toBeNull();
    expect(run('2-year intracranial PFS was 30.8% with Upfront RT vs 38.3% with Delayed RT.', pfs, arms)).not.toBeNull();
  });
});

describe('Opus r5: attribution and questions', () => {
  const src = 'We treated 120 patients with SABR. Five-year OS was 38% and the HR was 0.62. The SABR-COMET trial reported a 5-year OS of 42.3% vs 17.7% (HR 0.47).';
  const c = attributionCheck(src, ['OUR-STUDY']);
  it('a citation in brackets owns the claim before it', () => {
    expect(c('SABR improved OS with HR 0.62 (SABR-COMET).')).toMatch(/SABR-COMET/);
    expect(c('A 5-year OS of 38% was reported (SABR-COMET trial).')).toMatch(/SABR-COMET/);
    expect(c('SABR-COMET reported HR 0.47.')).toBeNull();
  });
  it('a comparison lead-in ends at its comma; "In X," does not', () => {
    for (const s of ['Consistent with SABR-COMET data, 5-year OS was 38% in 120 patients.', 'Like the SABR-COMET trial, this phase 2 cohort reached a 5-year OS of 38%.', 'As in the SABR-COMET trial, SABR was safe, and 5-year OS reached 38%.', 'Building on SABR-COMET results, the authors treated 120 patients.'])
      expect(c(s)).toBeNull();
    expect(c('In SABR-COMET, 5-year OS was 38%.')).toMatch(/SABR-COMET/);
  });
  it('a rounded number is not the source decimal', () => {
    expect(c('SABR-COMET reported 5-year OS of 42%.')).toMatch(/42/);
    expect(c('SABR-COMET reported 5-year OS of 42.3%.')).toBeNull();
  });
  it('a question may ask about a time or a treatment length, not claim a result', () => {
    const base = (t: string) => (/\b(?:14|50|3|18|6)\b/.test(t) ? 'not in sources' : null);
    const q = questionCheck(base);
    for (const s of ['Are 14 months of added survival worth the toxicity?', 'Do 3 months of PFS benefit justify the cost?', 'Will the OS gain persist beyond the observed 50 months?', 'Is SBRT durable for the reported 50 months?'])
      expect(q(s)).not.toBeNull();
    for (const s of ['Does local control hold beyond 50 months?', 'Should ADT continue for 18 months?', 'Is 6 months of ADT enough?', 'Does it hold beyond the first 50 months?'])
      expect(q(s)).toBeNull();
  });
});

describe('Fable r3 B1, B4', () => {
  it('a rationale that says the slides give no survival numbers goes when the card prints them', () => {
    const study = {
      name: 'X',
      tldr: 'X.',
      verdict: { rationale: 'Known only from X posts. Open-label trial. The slides shown give no survival numbers.' },
      card_brief: { share_line: null, folds: { more: [{ text: '2-year OS: 47.5% with A vs 59.6% with B (HR 1.45).' }] } },
    };
    const notes = dropContradictedAbsence(study as unknown as ProseStudy & { card_brief: Record<string, unknown> });
    expect(study.verdict.rationale).toBe('Known only from X posts. Open-label trial.');
    expect(notes).toHaveLength(1);
    const keep = { name: 'X', tldr: 'X.', verdict: { rationale: 'The slides shown give no toxicity data.' }, card_brief: { folds: { more: [{ text: '2-year OS: 47.5% vs 59.6%.' }] } } };
    dropContradictedAbsence(keep as unknown as ProseStudy & { card_brief: Record<string, unknown> });
    expect(keep.verdict.rationale).toBe('The slides shown give no toxicity data.');
  });
  it('a Primary row keeps its endpoint and drops a statistic printed under another endpoint', () => {
    const prompt = readFileSync(resolve(process.cwd(), 'prompts/digest-v5-study-agent.txt'), 'utf8');
    const B = /EXAMPLE B:[\s\S]*?```json\n([\s\S]*?)\n```\s*\n```json\n([\s\S]*?)\n```/.exec(prompt)!;
    const post = JSON.parse(B[1]!) as { author: string; text: string; note: string | null; images: Array<{ url: string; ocr_text: string }> };
    const tweets = [{ id: 1, author: post.author, text: post.text, note: post.note, image_urls: post.images.map((i) => i.url), image_ocr_texts: post.images.map((i) => i.ocr_text) }] as DigestInputTweet[];
    const raw = B[2]!.replace(
      '"primary": {"text": "Primary: intracranial PFS, not met (p=0.26)", "quotes": ["Primary endpoint: intracranial PFS", "p=0.26 (not significant)"]}',
      '"primary": {"text": "Primary: intracranial PFS. Overall survival 88% vs 86%", "quotes": ["Primary endpoint: intracranial PFS", "12-month overall survival: 88% with SRS + osimertinib vs 86% with osimertinib alone"]}',
    );
    expect(raw).not.toBe(B[2]);
    const cluster = { slug: 'example', name: 'EXAMPLE', disease_site: 'other', tweet_ids: tweets.map((t) => t.id), content_type: 'study_report' as const };
    let study = parseStudyAgentResponse(raw, cluster as Parameters<typeof parseStudyAgentResponse>[1]);
    study.source_basis = 'post_slides';
    const notes: string[] = [];
    study = validateCardBrief(validateDesignBrief(study, tweets, undefined, notes), tweets, undefined, notes);
    expect(notes.join('\n')).toMatch(/primary: statistic removed/);
    expect((study.card_brief?.primary as { text: string } | null)?.text).toBe('Primary: intracranial PFS');
  });
  it('a talk with two printed speakers keeps both; an unprinted one is removed', () => {
    const src = 'Locoregional management\nMeena S. Moran, MD\nYale\nJessica S. Young, MD\nRoswell Park';
    const p = { speaker: 'Meena S. Moran, MD; Jessica S. Young, MD', summary: 'They argue for X.', critique: [] };
    expect(groundPresentation(p, src, () => null).presentation?.speaker).toBe('Meena S. Moran, MD; Jessica S. Young, MD');
    const r = groundPresentation({ ...p, speaker: 'Meena S. Moran, MD; John Q. Public, MD' }, src, () => null);
    expect(r.presentation?.speaker).toBe('Meena S. Moran, MD');
    expect(r.rejectedSpeaker).toBe('John Q. Public, MD');
  });
});

import { redactContacts } from '../src/lib/redact.ts';

describe('Opus r6', () => {
  it('a slide title naming both arms is not a table header', () => {
    const arms = [{ name: 'SBRT' }, { name: 'Observation' }];
    const q = ['SBRT versus observation for oligometastatic prostate cancer\nMedian PFS was 5.8 months with observation vs 19.0 months with SBRT'];
    expect(run('Median PFS was 19.0 months with SBRT vs 5.8 months with observation.', q, arms)).toBeNull();
    expect(run('Median PFS was 5.8 months with SBRT vs 19.0 months with observation.', q, arms)).not.toBeNull();
  });
  it('"Compared with ARM," names the other arm; "radiation dermatitis" is no arm', () => {
    expect(run('Compared with SBRT, the control arm reached 70%.', ['2-year local control was 90% with SBRT and 70% with observation'], [{ name: 'SBRT' }, { name: 'Observation' }])).toBeNull();
    const arms = [{ name: 'RT alone' }, { name: 'RT plus cetuximab' }];
    expect(run('Grade 3-5 radiation dermatitis was 34% with added cetuximab.', ['Grade 3-5 radiation dermatitis: RT plus cetuximab 34%, RT alone 18%'], arms)).toBeNull();
  });
  it('phones near an at-risk table are redacted; at-risk rows and lab values stay', () => {
    expect(redactContacts('Overall survival\nNumber at risk\nSBRT 120 110 98 87\nObs 118 100 85 70\nContact: Tel. 020-87343088')).toMatch(/Tel\. \[phone\]$/);
    expect(redactContacts('Overall survival\nNumber at risk\nSBRT 120 110 98 87\n415-555-0123')).toMatch(/\[phone\]$/);
    expect(redactContacts('RT halves that risk\nTel: +34 932 275 400')).toMatch(/\[phone\]$/);
    for (const [i, o] of [['Office: 020 8734 3088', 'Office: [phone]'], ['P: (415) 555 0123', 'P: [phone]'], ['M: 07700 900123', 'M: [phone]'], ['Direct line 0412 345 678', 'Direct line [phone]'], ['j.smith  @  mskcc.org', '[email]'], ['jsmith@mskcc .org', '[email]']]) expect(redactContacts(i!)).toBe(o);
    for (const k of ['pH: 7.32 (7.28-7.36)', 'CD8+ T cell: 245 (180-310)', 'Cell: 350 (200-500)', 'Telephone: 81 (57.9) 86 (61.4)', 'Number at risk\nSBRT 120 110 98 87\nObs +118 100 85 70']) expect(redactContacts(k)).toBe(k);
  });
  const src = 'We treated 120 patients with SABR. Five-year OS was 38% and the HR was 0.62. The SABR-COMET trial reported a 5-year OS of 42% vs 18% (HR 0.47).';
  const c = attributionCheck(src, ['OUR-STUDY']);
  it('a lead-in followed by a relative clause is still the trial; a bracket with its own comparison is not a citation', () => {
    expect(c('Like SABR-COMET, which reported an HR of 0.62, this cohort reached 38%.')).toMatch(/0\.62/);
    expect(c('Similar to SABR-COMET, with an HR of 0.62, SABR helped.')).toMatch(/0\.62/);
    for (const s of ['Five-year OS was 38% (vs 42% in SABR-COMET).', 'Five-year OS reached 38% (SABR-COMET: 42%).', 'SABR gave a 5-year OS of 38% (compared with 42% in the SABR-COMET trial).']) expect(c(s)).toBeNull();
  });
  it('question fillers and absence caveats', () => {
    const q = questionCheck((t: string) => (/\b(?:18|5|10)\b/.test(t) ? 'x' : null));
    for (const s of ['Should ADT continue for at least 18 months?', 'Does control hold beyond about 5 years?', 'Is benefit durable for up to 10 years?']) expect(q(s)).toBeNull();
    for (const [r, item] of [['Interim analysis. No mature OS data are available.', 'OS HR 0.91 (95% CI 0.70-1.18) at interim.'], ['Open-label. The abstract gives no data on toxicity.', '2-year OS 90% vs 70%.'], ['Open-label. The slides give no numbers for the PD-L1-negative subgroup.', '2-year OS 90% vs 70%.']]) {
      const st = { name: 'X', tldr: 'X.', verdict: { rationale: r }, card_brief: { folds: { more: [{ text: item }] } } };
      dropContradictedAbsence(st as unknown as ProseStudy & { card_brief: Record<string, unknown> });
      expect(st.verdict.rationale).toBe(r);
    }
  });
});

describe('Opus r7', () => {
  it('"radiation" still names an "RT alone" arm; a row label naming an arm does not own the row', () => {
    const arms = [{ name: 'RT alone' }, { name: 'RT plus pembrolizumab' }];
    const q = ['2-year PFS was 73% with radiation and 80% with radiation plus pembrolizumab'];
    expect(run('2-year PFS was 73% with RT plus pembrolizumab vs 80% with RT alone.', q, arms)).not.toBeNull();
    expect(run('2-year PFS was 80% with RT plus pembrolizumab vs 73% with RT alone.', q, arms)).toBeNull();
    expect(run('Crossover to SBRT was 19% with SBRT.', ['Outcome SBRT Observation\nCrossover to SBRT (%) 0 19'], [{ name: 'SBRT' }, { name: 'Observation' }])).not.toBeNull();
  });
  it('a bracketed citation with a year or n= still owns the claim; "Like X, with SABR to every site," is the study', () => {
    const src = 'We treated 120 patients with SABR. Five-year OS was 38% and the HR was 0.62. The SABR-COMET trial reported a 5-year OS of 42% vs 18% (HR 0.47).';
    const c = attributionCheck(src, ['OUR-STUDY']);
    expect(c('SABR improved OS with HR 0.62 (SABR-COMET, 2019).')).toMatch(/0\.62/);
    expect(c('SABR improved OS with HR 0.62 (SABR-COMET; n=99).')).toMatch(/0\.62/);
    expect(c('Like SABR-COMET, with SABR to every site, OS was 38%.')).toBeNull();
  });
  it('redaction: phone words beat an at-risk label; count rows, time axes and doses stay', () => {
    for (const [i, o] of [['Number at risk  Tel. +1 415 555 0123', 'Number at risk  Tel. [phone]'], ['Patients at risk: contact Tel: 020 8734 3088', 'Patients at risk: contact Tel: [phone]'], ['Number at risk\nSBRT 120 110 98 87\n+39 055 794 7264', 'Number at risk\nSBRT 120 110 98 87\n[phone]'], ['T: 020 8734 3088', 'T: [phone]']]) expect(redactContacts(i!)).toBe(o);
    for (const k of ['M: 0 6 12 18 24 30 36', 'Direct: 45 46 47 48 49 50 51', 'Direct 120 110 98 87', 'P: 0.001', 'cohort A @ 12.mo', 'dose 70 Gy @ 2Gy.Total', '#ASCO24 @ASCO .org', 'Number at risk (censored)\nProstate RT 380(0) +363(10) 348(10) 331(11) 308(13)', 'No. at risk\nM: 241 230 211 190 170\nO: 239 220 190 160 130'])
      expect(redactContacts(k)).toBe(k);
  });
  it('absence caveats with a scope stay', () => {
    for (const r of ['Open-label. The slides give no OS data beyond 2 years.', 'Open-label. The abstract reports no OS data by PD-L1 status.', 'Open-label. The slides show no OS data at 5 years.']) {
      const st = { name: 'X', tldr: 'X.', verdict: { rationale: r }, card_brief: { folds: { more: [{ text: '2-year OS 90% vs 70%.' }] } } };
      dropContradictedAbsence(st as unknown as ProseStudy & { card_brief: Record<string, unknown> });
      expect(st.verdict.rationale).toBe(r);
    }
  });
});

describe('checkpoint 2026-12-10: a Result line keeps its passing leading sentences', () => {
  const prompt = readFileSync(resolve(process.cwd(), 'prompts/digest-v5-study-agent.txt'), 'utf8');
  const B = /EXAMPLE B:[\s\S]*?```json\n([\s\S]*?)\n```\s*\n```json\n([\s\S]*?)\n```/.exec(prompt)!;
  const post = JSON.parse(B[1]!) as { author: string; text: string; note: string | null; images: Array<{ url: string; ocr_text: string }> };
  const tweets = [{ id: 1, author: post.author, text: post.text, note: post.note, image_urls: post.images.map((i) => i.url), image_ocr_texts: post.images.map((i) => i.ocr_text) }] as DigestInputTweet[];
  const SHARE = 'Intracranial PFS at 12 months was 61% with SRS + osimertinib vs 54% with osimertinib alone. The difference was not significant (p=0.26).';
  const gate = (text: string) => {
    const raw = B[2]!.replace(`"share_line": {"text": "${SHARE}"`, `"share_line": {"text": "${text}"`);
    expect(raw).not.toBe(B[2]);
    const cluster = { slug: 'example', name: 'EXAMPLE', disease_site: 'other', tweet_ids: [1], content_type: 'study_report' as const };
    let study = parseStudyAgentResponse(raw, cluster as Parameters<typeof parseStudyAgentResponse>[1]);
    study.source_basis = 'post_slides';
    const notes: string[] = [];
    study = validateCardBrief(validateDesignBrief(study, tweets, undefined, notes), tweets, undefined, notes);
    return { share: (study.card_brief?.share_line as { text: string } | null)?.text ?? null, notes: notes.join('\n') };
  };
  it('an unquoted third sentence is dropped, the true first two are kept', () => {
    const r = gate(`${SHARE} Radionecrosis was 9% with SRS + osimertinib.`);
    expect(r.share).toBe(SHARE);
    expect(r.notes).toMatch(/share_line trimmed/);
  });
  it('a swapped first sentence is still withheld', () => {
    const r = gate('Intracranial PFS at 12 months was 54% with SRS + osimertinib vs 61% with osimertinib alone. The difference was not significant (p=0.26).');
    expect(r.share).toBeNull();
  });
});

describe('Opus r8', () => {
  it('a line that opens with an arm owns its values under a title naming both arms', () => {
    const arms = [{ name: 'SBRT' }, { name: 'Observation' }];
    const q = ['SBRT vs observation\nObservation arm: median PFS 7.4 months (95% CI 5.1-9.8)\nSBRT arm: median PFS 11.9 months (95% CI 9.0-15.2)'];
    expect(run('Median PFS was 7.4 months with SBRT.', q, arms)).not.toBeNull();
    expect(run('Median PFS was 7.4 months with observation vs 11.9 months with SBRT.', q, arms)).toBeNull();
  });
  it('emails with a digit-first domain are redacted; one-letter arm labels with counts stay', () => {
    for (const e of ['wangwei@163.com', 'Contact: li@126.com', 'x.y@21cn.com']) expect(redactContacts(e)).toMatch(/\[email\]/);
    for (const k of ['Number at risk\nT: 1120 1010 980 870\nC: 1118 1000 950 860', 'No. at risk\nM: 2410 2300 2110\nO: 2390 2200 1900']) expect(redactContacts(k)).toBe(k);
    expect(redactContacts('Number at risk\nSBRT 120 110 98 87\nDr Jean Dupont\n+33 1 44 32 10 00')).toMatch(/\[phone\]$/);
  });
  it('an allocation ratio in a bracket is not a trial result', () => {
    const c = attributionCheck('Our trial: HR 0.62. The SABR-COMET trial reported HR 0.47.', ['OUR-STUDY']);
    expect(c('The HR for OS was 0.62 (SABR-COMET design, 1:1 randomisation).')).toBeNull();
    expect(c('SABR improved OS with HR 0.62 (SABR-COMET, 2019).')).toMatch(/0\.62/);
  });
});

import { parseCardBrief } from '../src/lib/card-brief.ts';
describe('checkpoint 2026-12-11: a Result line over 45 words keeps its leading sentences', () => {
  const base = { card_kind: 'trial', topic_subject: 'x', question: 'Does it work?', chart: { kind: 'abstain', reason: 'none' }, folds: {}, fits: [], not_for: [], not_yet: [] };
  it('cut at a sentence, never mid-sentence; a contrast opening the cut keeps nothing', () => {
    const long = 'Median intracranial PFS was 18.2 months with Upfront RT vs 14.8 months with Delayed RT (HR 0.82, 95% CI 0.59-1.16), p=0.26. 2-year intracranial progression was 21.7% with Upfront RT vs 50% with Delayed RT. Sub-HR 0.35 (95% CI 0.21-0.59), p<0.001. Per the slide, RT timing did not affect survival.';
    const b = parseCardBrief({ ...base, share_line: { text: long, quotes: ['q'] } });
    expect(b?.share_line?.text).toBe('Median intracranial PFS was 18.2 months with Upfront RT vs 14.8 months with Delayed RT (HR 0.82, 95% CI 0.59-1.16), p=0.26. 2-year intracranial progression was 21.7% with Upfront RT vs 50% with Delayed RT. Sub-HR 0.35 (95% CI 0.21-0.59), p<0.001.');
    const contrast = 'OS was 61% with A vs 62% with B over twenty long years of careful follow up in a very large cohort of many patients treated at many centres across Europe. However, the confidence interval was very wide and the trial was clearly underpowered for this secondary endpoint.';
    expect(parseCardBrief({ ...base, share_line: { text: contrast, quotes: ['q'] } })?.share_line).toBeNull();
  });
});

import { labelFailure } from '../src/lib/meaning-gate.ts';
describe('Opus r9 and checkpoint 2026-12-11', () => {
  it('a header list binds values in order (ESAONA); a swap is refused', () => {
    const src = 'Phase II ESAONA Trial\nASANDEUTERTINIB\nn=111\nVS\n@ DrRishabhOnco\nOSIMERTINIB\nn=113\nINTRACRANIAL RESPONSE (BICR-ASSESSED iORR)\n95.5%\n(89.8%—98.5%)\n79.6%\n(71.0%-86.6%)\np = 0.0004\nINTRACRANIAL PFS (BICR\nNR';
    const arms = [{ name: 'Asandeutertinib' }, { name: 'Osimertinib' }];
    const q = ['INTRACRANIAL RESPONSE (BICR-ASSESSED iORR)', '95.5%', '79.6%', 'p = 0.0004'];
    expect(armFailure('Intracranial ORR by BICR was 95.5% with asandeutertinib vs 79.6% with osimertinib (p=0.0004).', q, arms, true, makeGroundCtx(src))).toBeNull();
    expect(armFailure('Intracranial ORR by BICR was 79.6% with asandeutertinib vs 95.5% with osimertinib (p=0.0004).', q, arms, true, makeGroundCtx(src))).not.toBeNull();
  });
  it('endpoint words: iORR is intracranial ORR, an unqualified survival rate is OS, a decimal median takes its unit from a header', () => {
    const q1 = ['INTRACRANIAL RESPONSE (BICR-ASSESSED iORR)', '95.5%'];
    expect(labelFailure('Intracranial ORR was 95.5%', q1, makeGroundCtx(q1.join('\n')))).toBeNull();
    const q2 = ['Estimated survival rates at 15 years were 65.0% in patients with IMNI and 60.8% without IMNI'];
    expect(labelFailure('15-year OS was 65.0%', q2, makeGroundCtx(q2.join('\n')))).toBeNull();
    const q3 = ['Estimated disease-free survival rates at 15 years were 65.0%'];
    expect(labelFailure('15-year OS was 65.0%', q3, makeGroundCtx(q3.join('\n')))).not.toBeNull();
    const q4 = ['median icPFS\nmonth (95% CI)', 'Upfront RT\n(n-105)\n61\n18.2\n(15.8,25.2)'];
    expect(labelFailure('Median intracranial PFS was 18.2 months', q4, makeGroundCtx(q4.join('\n')))).toBeNull();
    const q5 = ['2-year local control was 24%'];
    expect(labelFailure('24-month local control was 24%', q5, makeGroundCtx(q5.join('\n')))).not.toBeNull();
  });
  it('a phone after a digit and a space is redacted; "In the observation arm," owns its value', () => {
    expect(redactContacts('Boston, MA 02215 +1 617 632 3000')).toMatch(/\[phone\]$/);
    const arms = [{ name: 'SBRT' }, { name: 'Observation' }];
    const q = ['SBRT vs observation\nIn the observation arm, median PFS 7.4 months (95% CI 5.1-9.8 months)'];
    expect(run('Median PFS was 7.4 months with SBRT.', q, arms)).not.toBeNull();
    expect(run('Median PFS was 7.4 months with observation.', q, arms)).toBeNull();
  });
});

import { normText, gFailure } from '../src/lib/grounded-text.ts';
describe('full run 2026-12-11: respectively in a bracket; HTML entities in sources', () => {
  it('values in a bracket with its own "respectively" bind in that order (ARTO)', () => {
    const arms = [{ name: 'AAP with concomitant SBRT', aliases: ['experimental arm', 'experimental'] }, { name: 'AAP alone', aliases: ['control arm', 'control'] }];
    const q = ['BR was detected in 79.6% of patients (92% v 68.3% in the experimental v control arm, respectively), with an odds ratio (OR) of 5.34 (95% CI, 2.05 to 13.88; P = .001)'];
    expect(run('It was 92% with AAP with concomitant SBRT vs 68.3% with AAP alone.', q, arms)).toBeNull();
    expect(run('It was 68.3% with AAP with concomitant SBRT vs 92% with AAP alone.', q, arms)).not.toBeNull();
  });
  it('a source with &#xb7; matches a quote with a middle dot (RADIOSA)', () => {
    expect(normText('15&#xb7;1 months &lt;0.001 &amp; 5&#183;2')).toBe('15.1 months <0.001 & 5.2');
    const src = 'the median clinical progression-free survival was 15&#xb7;1 months (95% CI 12&#xb7;4-22&#xb7;8) for the SBRT group';
    const q = ['the median clinical progression-free survival was 15·1 months (95% CI 12·4-22·8) for the SBRT group'];
    expect(gFailure({ text: 'Median cPFS was 15.1 months with SBRT.', quotes: q } as never, makeGroundCtx(src))).toBeNull();
  });
});
