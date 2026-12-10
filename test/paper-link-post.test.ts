import { describe, it, expect } from 'vitest';
import { buildPaperLink } from '../src/lib/paper-link.ts';

describe('a post-only card leads with the post', () => {
  it('makes Post on X the main button and keeps a PubMed search second', () => {
    const l = buildPaperLink({ papers: [], postUrls: ['https://x.com/a/status/1'], studyName: 'mRCAT-III', nct: 'NCT06507371' })!;
    expect(l.kind).toBe('post');
    expect(l.label).toBe('Post on X ↗');
    expect(l.href).toBe('https://x.com/a/status/1');
    expect(l.searchHref).toMatch(/pubmed/);
    expect(l.note).toBe('No paper link in the post');
  });
});
