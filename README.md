# Limeline

The fastest way across London when a Lime bike can cover part of the journey.

- **Page:** Svelte 5, TypeScript, Vite and Leaflet, served as static files.
- **API:** a small Hono app on a Cloudflare Worker. The browser never calls TfL or the routing services directly.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install packages |
| `npm run dev` | Run locally in the Workers runtime |
| `npm test` | Unit and API tests |
| `npm run check` | Type-check |
| `npm run deploy` | Build and deploy to Cloudflare |

Needs Node 22 or newer. Sign in once with `npx cf auth login` before deploying.

## TfL key

Without a key TfL allows about 50 requests a minute, and one search uses up to about 15. Get a free key from
https://api-portal.tfl.gov.uk and run `./scripts/set-tfl-key.sh` to store it as the Worker secret `TFL_APP_KEY`. For local use, copy `.env.example` to `.env`.
Never put the key in the source code.

## Layout

- `src/lib/planner.ts`: route comparison and ranking, with no DOM or network code
- `src/data/stations.json`: London stations and their lines, from TfL, 16 December 2026
- `worker/index.ts`: routes, rate limits and same-origin checks
- `worker/validate.ts`: input validation
- `worker/upstream.ts`: TfL, cycle routing and place search
- `public/_headers`: Content-Security-Policy and other security headers
- `cloudflare.config.ts`: Worker configuration

## Privacy

Places are sent to the Worker in request bodies, so they are not in its request logs, and tracing is off because traces would
record them. The last trip is kept in the browser, except when it uses the device's location.

## Old address

GitHub Pages serves `docs/`, which only redirects https://joshloyd96-code.github.io/LimeLine/ to the live site.
