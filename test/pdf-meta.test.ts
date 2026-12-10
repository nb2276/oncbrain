import { describe, it, expect, vi } from 'vitest';
import { parsePdfMeta, extractPaperMetaFromText } from '../src/lib/pdf-meta.ts';
import type { LlmClient } from '../src/lib/llm-client.ts';

describe('parsePdfMeta', () => {
  it('parses a well-formed response', () => {
    const raw = JSON.stringify({
      title: 'A Randomized Trial',
      authors: ['Smith J', 'Doe A'],
      journal: 'NEJM',
      pub_date: '2026',
      doi: '10.1056/x',
      pmid: '123456',
      abstract: 'Background: ...',
      disease_site: 'prostate',
    });
    const m = parsePdfMeta(raw);
    expect(m.title).toBe('A Randomized Trial');
    expect(m.authors).toEqual(['Smith J', 'Doe A']);
    expect(m.journal).toBe('NEJM');
    expect(m.disease_site).toBe('prostate');
    expect(m.doi).toBe('10.1056/x');
    expect(m.pmid).toBe('123456');
  });

  it('falls back disease_site to "other" for an invalid slug', () => {
    const m = parsePdfMeta(JSON.stringify({ title: 'X', disease_site: 'not-a-site' }));
    expect(m.disease_site).toBe('other');
  });

  it('uses a text-derived title when the LLM omits one', () => {
    const m = parsePdfMeta(JSON.stringify({ authors: [] }), 'A Long Enough First Line\nbody text');
    expect(m.title).toBe('A Long Enough First Line');
  });

  it('degrades to minimal meta on malformed JSON', () => {
    const m = parsePdfMeta('this is not json', 'Salvageable Title Line here');
    expect(m.title).toBe('Salvageable Title Line here');
    expect(m.disease_site).toBe('other');
    expect(m.doi).toBeNull();
    expect(m.authors).toEqual([]);
  });

  it('normalizes a doi.org-prefixed DOI', () => {
    const m = parsePdfMeta(JSON.stringify({ title: 'X', doi: 'https://doi.org/10.1056/ABC' }));
    expect(m.doi).toBe('10.1056/abc');
  });

  it('rejects a non-numeric pmid', () => {
    const m = parsePdfMeta(JSON.stringify({ title: 'X', pmid: 'not-a-pmid' }));
    expect(m.pmid).toBeNull();
  });

  it('normalizes pub_date to YYYY when given a longer string', () => {
    const m = parsePdfMeta(JSON.stringify({ title: 'X', pub_date: 'Published 2026 May' }));
    expect(m.pub_date).toBe('2026');
  });
});

describe('extractPaperMetaFromText (regex backstop)', () => {
  const fakeClient = (response: string): LlmClient =>
    ({ complete: vi.fn(async () => response) }) as unknown as LlmClient;

  it('fills a DOI the LLM missed from the raw text', async () => {
    const client = fakeClient(JSON.stringify({ title: 'X', authors: [], disease_site: 'other' }));
    const m = await extractPaperMetaFromText(
      'Body ... available at https://doi.org/10.1056/NEJMoa2034577 ... end',
      { client },
    );
    expect(m.doi).toBe('10.1056/nejmoa2034577');
  });

  it('fills a PMID the LLM missed from the raw text', async () => {
    const client = fakeClient(JSON.stringify({ title: 'Prostate nodal SBRT toxicity', authors: [], disease_site: 'other' }));
    // PubMed confirms the PMID is this paper (same title), so it is kept.
    const summarize = async () => [{ pmid: '40123456', title: 'Prostate nodal SBRT toxicity.', doi: null }];
    const m = await extractPaperMetaFromText('footer ... PMID: 40123456 ...', { client, summarize });
    expect(m.pmid).toBe('40123456');
  });

  it('drops a backstop PMID that PubMed says is another paper', async () => {
    const client = fakeClient(JSON.stringify({ title: 'Prostate nodal SBRT toxicity', authors: [], disease_site: 'other' }));
    const summarize = async () => [{ pmid: '40123456', title: 'Breast reconstruction outcomes', doi: null }];
    const m = await extractPaperMetaFromText('references ... PMID: 40123456 ...', { client, summarize });
    expect(m.pmid).toBeNull();
  });

  it('keeps the LLM DOI when present (no backstop override)', async () => {
    const client = fakeClient(
      JSON.stringify({ title: 'X', authors: [], doi: '10.1000/fromllm', disease_site: 'breast' }),
    );
    const m = await extractPaperMetaFromText('no identifiers in this text', { client });
    expect(m.doi).toBe('10.1000/fromllm');
    expect(m.disease_site).toBe('breast');
  });
});

// 2026-12-09: 4 of 6 PDF-ingested papers with a PMID carried one taken from
// their reference list (ReTEC -> Grimm 2011; vestibular schwannoma series ->
// a 2021 NEJM review), so the Sources fold linked the wrong article.
import { verifyPdfPmid } from '../src/lib/pdf-meta.ts';
describe('verifyPdfPmid', () => {
  const summary = (pmid: string, title: string, doi: string | null) => async () => [{ pmid, title, doi }];
  it('keeps a PMID whose PubMed DOI is the paper DOI', async () => {
    expect(await verifyPdfPmid({ pmid: '41956162', doi: '10.1016/j.ijrobp.2026.03.036', title: 'FIRESTORM' },
      'Int J Radiat Oncol Biol Phys. https://doi.org/10.1016/j.ijrobp.2026.03.036 FIRESTORM ...', summary('41956162', 'Improved PFS ... (FIRESTORM).', '10.1016/J.IJROBP.2026.03.036'))).toBe(true);
  });
  it('drops a PMID whose title, DOI and PMID all came from a reference (nothing on page 1)', async () => {
    expect(await verifyPdfPmid({ pmid: '29482870', doi: '10.1016/j.ijrobp.2017.12.290', title: 'Radiation Dose-Volume Effects for Liver SBRT' },
      'A different paper about prostate SBRT.' + ' x'.repeat(2000) + ' References: Miften M. Radiation Dose-Volume Effects for Liver SBRT. doi 10.1016/j.ijrobp.2017.12.290',
      summary('29482870', 'Radiation Dose-Volume Effects for Liver SBRT.', '10.1016/j.ijrobp.2017.12.290'))).toBe(false);
  });
  it('drops a PMID that PubMed says is another paper (a cited reference)', async () => {
    expect(await verifyPdfPmid({ pmid: '21587185', doi: '10.1002/acm2.70557', title: 'ReTEC proposal' },
      '', summary('21587185', 'Dose tolerance limits and dose volume histogram evaluation for SBRT', '10.1120/jacmp.v12i2.3368'))).toBe(false);
  });
  it('with no DOI on the paper, keeps it only when the titles agree', async () => {
    const t = 'Radiation Dose-Volume Effects for Liver SBRT';
    expect(await verifyPdfPmid({ pmid: '29482870', doi: null, title: t }, `${t}. Miften M, et al. Abstract ...`, summary('29482870', 'Radiation Dose-Volume Effects for Liver SBRT.', null))).toBe(true);
    expect(await verifyPdfPmid({ pmid: '33826821', doi: null, title: 'Outcomes for vestibular schwannomas treated with radiosurgery' },
      '', summary('33826821', 'Vestibular Schwannomas.', null))).toBe(false);
  });
  it('if PubMed cannot be reached, keeps only a PMID printed in the front matter', async () => {
    const down = async () => { throw new Error('offline'); };
    expect(await verifyPdfPmid({ pmid: '12345678', doi: null, title: 'x' }, 'Title. PMID: 12345678. Abstract ...', down)).toBe(true);
    expect(await verifyPdfPmid({ pmid: '12345678', doi: null, title: 'x' }, 'Title. Abstract ...' + ' x'.repeat(2000) + ' References: PMID 12345678', down)).toBe(false);
  });
  it('round 5: a reference PMID is not proof, even on a short first page or with an empty PubMed answer', async () => {
    const page = 'Long-term outcomes of stereotactic radiosurgery for vestibular schwannomas: a 20-year series\nPurpose: ...\nReferences\n1. Carlson ML. Vestibular Schwannomas. N Engl J Med 2021. doi:10.1056/NEJMra2020394 PMID 33826821';
    expect(await verifyPdfPmid({ pmid: '33826821', doi: '10.1056/NEJMra2020394', title: 'Long-term outcomes of stereotactic radiosurgery for vestibular schwannomas' }, page,
      summary('33826821', 'Vestibular Schwannomas.', '10.1056/NEJMra2020394'))).toBe(false);
    expect(await verifyPdfPmid({ pmid: '33826821', doi: null, title: 'x' }, page, async () => [])).toBe(false);
  });
});

import { pdfIdentityOnFrontPage, frontPageTitle, frontMatter } from '../src/lib/pdf-meta.ts';
describe('holdout round 6: PDF identity comes from its own first page', () => {
  const page = 'HHS Public Access\nAuthor manuscript\nInt J Radiat Oncol Biol Phys. Author manuscript; available in PMC 2022 May 01.\nProstate SBRT: An Overview of Genitourinary / Rectal Toxicity\nand Dose Response\nKyle Wang, MD1, Panayiotis Mavroidis, PhD1\nAbstract\nTo investigate the predictors of toxicity after stereotactic body radiation therapy for prostate cancer ...\nReferences\n1. Fuller DB, et al. Phase 2 Multicenter Trial of Heterogeneous-dosing Stereotactic Body Radiotherapy. doi:10.1016/j.euo.2018.06.013';
  it('refuses a title and DOI taken from the reference list', () => {
    expect(pdfIdentityOnFrontPage({ title: 'Phase 2 Multicenter Trial of Heterogeneous-dosing Stereotactic Body Radiotherapy for Low- and Intermediate-risk Prostate Cancer: 5-year Outcomes', doi: '10.1016/j.euo.2018.06.013' }, frontMatter(page))).toBe(false);
    expect(frontPageTitle(frontMatter(page))).toBe('Prostate SBRT: An Overview of Genitourinary / Rectal Toxicity and Dose Response');
  });
  it('accepts the real title, and a first page that prints a shortened title', () => {
    expect(pdfIdentityOnFrontPage({ title: 'Prostate Stereotactic Body Radiation Therapy: An Overview of Toxicity and Dose Response', doi: null }, frontMatter(page))).toBe(true);
    expect(pdfIdentityOnFrontPage({ title: 'The European Association for Neuro-oncology (EANO) Consensus Statement on Radiation Necrosis', doi: null }, 'Consensus Statement on Radiation Necrosis\nJohnny Duerinck1, Martin Van Den Bent2, Petter Brandal3\n')).toBe(true);
  });
});
