import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'limeline',
    entrypoint,
    compatibilityDate: '2026-12-17',
    workersDev: true,
    previewUrls: false,
    assets: { runWorkerFirst: ['/api/*'], notFoundHandling: 'none' },
    env: {
      // Per visitor: a full search makes roughly 20 calls.
      VISITOR_LIMIT: bindings.rateLimit({ namespace: '2601', simple: { limit: 120, period: 60 } }),
      // All visitors together, counted per Cloudflare location (a worldwide count is not available on this plan).
      // Kept under the 500 a minute that a TfL key allows.
      TFL_LIMIT: bindings.rateLimit({ namespace: '2602', simple: { limit: 450, period: 60 } }),
    },
    // Traces stay off on purpose: they record upstream URLs, which contain where people are travelling.
    observability: { enabled: true, traces: { enabled: false } },
  },
});
