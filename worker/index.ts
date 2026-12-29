import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { londonNow } from '../src/lib/time.ts';
import { journey, resolvePlace, ride, rideTable, searchPlaces, UpstreamError } from './upstream.ts';
import { BadRequest, departure, point, points, query, record, stop } from './validate.ts';

interface Limiter { limit(o: { key: string }): Promise<{ success: boolean }> }
export interface Bindings {
  VISITOR_LIMIT: Limiter;
  TFL_LIMIT: Limiter;
  /** Optional secret. Without it TfL applies its much lower anonymous limit. */
  TFL_APP_KEY?: string;
}

const app = new Hono<{ Bindings: Bindings }>();
const fail = (error: string, status: number) => Response.json({ error }, { status });

app.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Strict-Transport-Security', 'max-age=31536000');
});

/* Every call is a same-origin JSON POST. Places are sent in the body so journeys stay out of request logs. */
app.use('/api/*', async (c, next) => {
  if (c.req.method !== 'POST') return fail('method_not_allowed', 405);
  const site = c.req.header('sec-fetch-site');
  if (site && site !== 'same-origin') return fail('forbidden', 403);
  if (!c.req.header('content-type')?.startsWith('application/json')) return fail('bad_request', 415);
  const { success } = await c.env.VISITOR_LIMIT.limit({ key: c.req.header('cf-connecting-ip') ?? 'local' });
  if (!success) return fail('rate_limited', 429);
  await next();
});
app.use('/api/*', bodyLimit({ maxSize: 16 * 1024, onError: () => fail('too_large', 413) }));

const body = async (req: { json(): Promise<unknown> }) => {
  try { return record(await req.json()); } catch { throw new BadRequest('Invalid JSON'); }
};

app.post('/api/journey', async (c) => {
  const b = await body(c.req);
  const from = stop(b.from), to = stop(b.to), depart = departure(b.depart, londonNow());
  if (!(await c.env.TFL_LIMIT.limit({ key: 'tfl' })).success) return fail('rate_limited', 429);
  return c.json(await journey(from, to, depart, c.env.TFL_APP_KEY));
});
app.post('/api/rides', async (c) => {
  const b = await body(c.req);
  return c.json(await rideTable(point(b.from), point(b.to), points(b.board, 45), points(b.alight, 45)));
});
app.post('/api/ride', async (c) => {
  const b = await body(c.req);
  return c.json(await ride(point(b.from), point(b.to)));
});
app.post('/api/search', async (c) => c.json(await searchPlaces(query((await body(c.req)).q))));
app.post('/api/resolve', async (c) => c.json(await resolvePlace(query((await body(c.req)).q))));

app.notFound(() => fail('not_found', 404));
app.onError((e) => {
  if (e instanceof BadRequest) return fail('bad_request', 400);
  if (e instanceof UpstreamError) {
    console.warn(JSON.stringify({ event: 'upstream_error', service: e.service, status: e.status }));
    return e.status === 429 ? fail('rate_limited', 429) : fail('upstream_unavailable', 502);
  }
  console.error(JSON.stringify({ event: 'unhandled_error', name: e.name }));
  return fail('internal_error', 500);
});

export default app;
