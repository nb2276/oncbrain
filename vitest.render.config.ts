// v0.65: component render tests through Astro's container API. Separate from
// vitest.config.ts because .astro files need Astro's Vite plugin; npm test
// runs both configs.
import { getViteConfig } from 'astro/config';

export default getViteConfig({
  test: {
    include: ['test/render/**/*.test.ts'],
    environment: 'node',
  },
});
