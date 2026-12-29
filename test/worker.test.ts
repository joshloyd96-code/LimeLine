import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { londonNow } from '../src/lib/time.ts';
import app, { type Bindings } from '../worker/index.ts';

const allow = { limit: async () => ({ success: true }) }, deny = { limit: async () => ({ success: false }) };
const env = (o: Partial<Bindings> = {}): Bindings => ({ VISITOR_LIMIT: allow, TFL_LIMIT: allow, ...o });
const post = (path: string, body: unknown, e = env(), headers: Record<string, string> = {}) =>
  app.request(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }, e);

const a = { lat: 51.5296, lon: -0.0699 }, b = { lat: 51.4816, lon: -0.1447 };
const trip = () => ({ from: a, to: b, depart: londonNow() });
const leg = { duration: 5, departureTime: '2026-12-29T09:00:00', arrivalTime: '2026-12-29T09:05:00', mode: { id: 'tube' }, instruction: { summary: 'Victoria line' },
  departurePoint: { commonName: 'Oxford Circus Underground Station' }, arrivalPoint: { commonName: 'Victoria' }, path: { lineString: '[[51.5,-0.1],[51.4,-0.1]]' }, secretExtra: 'x' };
const tfl = { journeys: [
  { startDateTime: '2026-12-29T09:00:00', arrivalDateTime: '2026-12-29T09:30:00', legs: [leg] },
  { startDateTime: '2026-12-29T09:00:00', arrivalDateTime: '2026-12-29T09:20:00', fare: { totalCost: 310 }, legs: [leg] }] };

const upstream = vi.fn<typeof fetch>();
beforeEach(() => { upstream.mockReset(); vi.stubGlobal('fetch', upstream); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('journey', () => {
  it('returns the earliest arrival, trimmed, with the key only in a header', async () => {
    upstream.mockResolvedValue(Response.json(tfl));
    const r = await post('journey', trip(), env({ TFL_APP_KEY: 'test-key' }));
    const j = await r.json() as { fare: number; legs: Record<string, unknown>[] };
    expect(j.fare).toBe(310);
    expect(j.legs[0]).toMatchObject({ from: 'Oxford Circus', label: 'Victoria line', path: [[51.5, -0.1], [51.4, -0.1]] });
    expect(j.legs[0]).not.toHaveProperty('secretExtra');
    const [url, init] = upstream.mock.calls[0]!;
    expect(String(url)).not.toContain('test-key');
    expect((init?.headers as Record<string, string>).app_key).toBe('test-key');
  });
  it('passes on rate limiting and hides other upstream detail', async () => {
    upstream.mockResolvedValueOnce(new Response('', { status: 429 })).mockResolvedValueOnce(new Response('stack trace', { status: 500 }));
    expect((await post('journey', trip())).status).toBe(429);
    const r = await post('journey', trip());
    expect([r.status, await r.json()]).toEqual([502, { error: 'upstream_unavailable' }]);
  });
});

describe('rejected before any upstream call', () => {
  const cases: [string, () => Response | Promise<Response>, number][] = [
    ['path injection in a stop id', () => post('journey', { ...trip(), from: { id: '../../Line' } }), 400],
    ['points outside London', () => post('journey', { ...trip(), to: { lat: 48.85, lon: 2.35 } }), 400],
    ['non-numeric points', () => post('ride', { from: { lat: '51.5', lon: 0 }, to: b }), 400],
    ['far-off dates', () => post('journey', { ...trip(), depart: 0 }), 400],
    ['too many stops', () => post('rides', { from: a, to: b, board: Array(46).fill(b), alight: [] }), 400],
    ['long searches', () => post('search', { q: 'x'.repeat(121) }), 400],
    ['broken JSON', () => post('search', '{'), 400],
    ['oversized bodies', () => post('search', { q: 'x'.repeat(20_000) }, env(), { 'content-length': '20008' }), 413],
    ['other websites', () => post('search', { q: 'bank' }, env(), { 'sec-fetch-site': 'cross-site' }), 403],
    ['form posts', () => post('search', { q: 'bank' }, env(), { 'content-type': 'text/plain' }), 415],
    ['GET', () => app.request('/api/search', {}, env()), 405],
    ['a visitor over the limit', () => post('search', { q: 'bank' }, env({ VISITOR_LIMIT: deny })), 429],
    ['TfL calls over the shared quota', () => post('journey', trip(), env({ TFL_LIMIT: deny })), 429],
    ['unknown routes', () => post('nope', {}), 404],
  ];
  it.each(cases)('%s', async (_, send, status) => {
    const r = await send();
    expect(r.status).toBe(status);
    expect(upstream).not.toHaveBeenCalled();
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('rides', () => {
  it('reads one combined table the right way round', async () => {
    upstream.mockResolvedValue(Response.json({ code: 'Ok', distances: [[100, 1, 2], [30, 0, 0], [null, 0, 0], [50, 0, 0]] }));
    const r = await post('rides', { from: a, to: b, board: [a, b], alight: [a, b, a] });
    expect(await r.json()).toEqual({ whole: 100, board: [1, 2], alight: [30, null, 50] });
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(String(upstream.mock.calls[0]![0])).toContain('?sources=0;4;5;6&destinations=1;2;3&');
  });
});

describe('places', () => {
  it('uses the postcode service for postcodes', async () => {
    upstream.mockResolvedValue(Response.json({ result: { postcode: 'SW1A 1AA', latitude: 51.501, longitude: -0.1416 } }));
    expect(await (await post('resolve', { q: 'sw1a1aa' })).json()).toMatchObject({ name: 'SW1A 1AA' });
  });
  it('drops results outside the covered area', async () => {
    upstream.mockResolvedValue(Response.json({ features: [
      { geometry: { coordinates: [2.35, 48.85] }, properties: { name: 'Paris' } }, { geometry: { coordinates: [-0.1, 51.5] }, properties: { name: 'London' } }] }));
    expect(await (await post('search', { q: 'somewhere' })).json()).toEqual([expect.objectContaining({ name: 'London' })]);
  });
});
