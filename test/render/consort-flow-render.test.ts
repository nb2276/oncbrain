// ConsortFlow's own render gate, through Astro's container API. The corpus no
// longer holds an incoherent flow (the v0.66 rerun rebuilt the STAR-TREC card),
// so the page sweep in test/consort-render.test.ts checks nothing on that side;
// this pins it with fixtures. StudyCard checks only for two or more arms, so
// the component is the one gate against a flow that allocates more patients
// than were randomized.

import { describe, it, expect, beforeAll } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import ConsortFlow from '../../src/components/ConsortFlow.astro';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const render = (consort: unknown) => container.renderToString(ConsortFlow, { props: { consort } });

describe('ConsortFlow render gate', () => {
  it('draws no flow for the pre-v0.66 STAR-TREC data (426 allocated of a printed 384)', async () => {
    const html = await render({
      enrolled: null,
      excluded: null,
      randomized: 384,
      arms: [
        { label: 'LCCRT-OP', allocated: 172, analyzed: 163 },
        { label: 'SCRT-OP', allocated: 172, analyzed: 168 },
        { label: 'Primary TME (40 randomised + 42 by preference)', allocated: 82, analyzed: 78 },
      ],
    });
    expect(html).not.toMatch(/class="consort-flow/);
  });

  it('draws no flow for one arm', async () => {
    const html = await render({ randomized: null, arms: [{ label: 'A', allocated: 50 }] });
    expect(html).not.toMatch(/class="consort-flow/);
  });

  it('draws the coherent flow the rerun produced for STAR-TREC (no printed total)', async () => {
    const html = await render({
      enrolled: null,
      excluded: null,
      randomized: null,
      arms: [
        { label: 'LCCRT-OP', allocated: 172, analyzed: 163 },
        { label: 'SCRT-OP', allocated: 172, analyzed: 168 },
      ],
    });
    expect(html).toMatch(/class="consort-flow/);
    expect(html).toContain('LCCRT-OP');
  });
});
