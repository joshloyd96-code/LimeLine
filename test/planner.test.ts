import { describe, expect, it, vi } from 'vitest';
import { ApiError, limiter, type Api } from '../src/lib/api.ts';
import { crow } from '../src/lib/geo.ts';
import { candidates, limeCost, MAX_STOPS, plan, shortlist } from '../src/lib/planner.ts';
import { cleanSettings, DEFAULTS } from '../src/lib/settings.ts';
import { matchStations, STATIONS } from '../src/lib/stations.ts';
import { hhmm, londonNow, MIN, parseNaive, tflDateTime } from '../src/lib/time.ts';
import { inBounds } from '../src/lib/bounds.ts';
import type { Journey, Place } from '../src/lib/types.ts';

const A: Place = { name: 'Columbia Road', lat: 51.5296, lon: -0.0699 };
const B: Place = { name: 'Battersea Power Station', lat: 51.4816, lon: -0.1447 };
const T = Date.UTC(2026, 11, 29, 9, 0);

const fakeApi = (over: Partial<Api> = {}): Api => ({
  journey: async (from, to, depart): Promise<Journey> => {
    const end = depart + Math.round(crow(from, to) / 300) * MIN;
    return { start: depart, arrive: end, fare: 300, legs: [{ type: 'tube', line: 'test-line', lineName: 'Test', label: 'Test line', mins: (end - depart) / MIN, from: from.name, to: to.name, start: depart, end, path: null }] };
  },
  rides: async (a, b, board, alight) => ({ whole: crow(a, b) * 1.2, board: board.map((s) => crow(a, s) * 1.2), alight: alight.map((s) => crow(s, b) * 1.2) }),
  ...over,
});

describe('limeCost', () => {
  it('prices each payment plan', () => {
    expect([5, 6, 20, 25].map((m) => limeCost(m, DEFAULTS))).toEqual([100, 170, 170, 270]);
    expect(limeCost(10, { ...DEFAULTS, plan: 'pass' })).toBe(93);
    expect(limeCost(10, { ...DEFAULTS, plan: 'payg' })).toBe(430);
  });
});

describe('plan', () => {
  it('compares every kind of route and ranks them', async () => {
    const r = await plan(A, B, T, DEFAULTS, fakeApi());
    expect(new Set(r.options.map((o) => o.kind))).toEqual(new Set(['pt', 'bike', 'bike-pt', 'pt-bike', 'bike-pt-bike']));
    expect(r.options.map((o) => o.score)).toEqual(r.options.map((o) => o.score).toSorted((a, b) => a - b));
    expect(new Set(r.options.map((o) => o.key)).size).toBe(r.options.length);
    expect(shortlist(r.options).length).toBeLessThanOrEqual(8);
  });
  it('uses the chosen payment plan', async () => {
    const lime = async (p: 'prime' | 'payg') => (await plan(A, B, T, { ...DEFAULTS, plan: p }, fakeApi())).options.find((o) => o.kind === 'bike')!.lime;
    expect(await lime('payg')).toBeGreaterThan(await lime('prime'));
  });
  it('counts unanswered station checks instead of hiding them', async () => {
    const ok = fakeApi();
    const journey = vi.fn<Api['journey']>(async (a, b, t) => { if (a === A && b === B) return ok.journey(a, b, t); throw new ApiError('rate_limited'); });
    const r = await plan(A, B, T, DEFAULTS, fakeApi({ journey }));
    expect(r.limited).toBe(r.checked);
    expect(r.checked).toBeGreaterThan(0);
  });
  it('still works when cycle routing is down', async () => {
    const down = async () => { throw new ApiError('upstream_unavailable'); };
    const r = await plan(A, B, T, DEFAULTS, fakeApi({ rides: down }));
    expect(r.options.some((o) => o.kind === 'bike-pt')).toBe(true);
    expect(r.estimated).toBe(true);
  });
});

describe('candidates', () => {
  it('stays within the cycle router limit and keeps every walkable station', () => {
    for (const p of [A, B, { lat: 51.5154, lon: -0.1410 }, { lat: 51.5133, lon: -0.0886 }]) {
      const c = candidates(p, p === B ? A : B, { ...DEFAULTS, maxRide: 40 });
      expect(c.length).toBeLessThanOrEqual(MAX_STOPS);
      const ids = new Set(c.map((s) => s.id));
      expect(STATIONS.filter((s) => crow(p, s) <= 900 && !ids.has(s.id))).toEqual([]);
    }
  });
});

describe('helpers', () => {
  it('repairs bad settings', () => {
    expect(cleanSettings({ speed: 900, unlock: null, plan: 'free', maxRide: 10 })).toEqual({ ...DEFAULTS, speed: 25, maxRide: 10 });
    expect(cleanSettings('junk')).toEqual(DEFAULTS);
  });
  it('covers every bundled station', () => expect(STATIONS.filter((s) => !inBounds(s))).toEqual([]));
  it('puts name-start matches first', () => expect(matchStations('victoria')[0]?.name).toMatch(/^Victoria/));
  it('uses London clock time in winter and summer', () => {
    expect(hhmm(londonNow(new Date('2026-12-29T09:05:00Z')))).toBe('09:05');
    expect(hhmm(londonNow(new Date('2026-07-01T09:05:00Z')))).toBe('10:05');
    expect(tflDateTime(parseNaive('2026-12-29T09:05:00'))).toEqual({ date: '20261229', time: '0905' });
  });
  it('never runs more than n tasks at once', async () => {
    let now = 0, peak = 0; const q = limiter(3);
    await Promise.all(Array.from({ length: 12 }, () => q(async () => { peak = Math.max(peak, ++now); await new Promise((r) => setTimeout(r, 2)); now--; })));
    expect(peak).toBe(3);
  });
});
