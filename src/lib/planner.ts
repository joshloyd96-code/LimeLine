/* Core planner: no DOM and no direct network access. */
import { ApiError, type Api } from './api.ts';
import { crow } from './geo.ts';
import type { Settings } from './settings.ts';
import { stationsNear, type Station } from './stations.ts';
import { MIN } from './time.ts';
import type { Place, Point, TransitLeg } from './types.ts';

const COLORS: Record<string, string> = {
  bakerloo: '#B36305', central: '#E32017', circle: '#FFD300', district: '#00782A', 'hammersmith-city': '#F3A9BB',
  jubilee: '#A0A5A9', metropolitan: '#9B0056', northern: '#3A3A3A', piccadilly: '#003688', victoria: '#0098D4', 'waterloo-city': '#95CDBA',
  dlr: '#00A4A7', elizabeth: '#6950A1', liberty: '#5D6061', lioness: '#FAA61A', mildmay: '#0077AD', suffragette: '#5BBD72', weaver: '#823A62',
  windrush: '#ED1B00', tram: '#84B817', bus: '#DC241F', 'national-rail': '#7A4B9A', walking: '#8A9384', bike: '#8FE31F',
};
export const colorOf = (leg: Leg) => COLORS[leg.line] ?? COLORS[leg.type] ?? '#666666';

export interface BikeLeg extends TransitLeg { type: 'bike'; rideMins: number; cost: number; km: number; a: Point; b: Point }
export type Leg = TransitLeg | BikeLeg;
export const isBike = (l: Leg): l is BikeLeg => l.type === 'bike';
const isTransit = (l: Leg) => l.type !== 'walking' && l.type !== 'bike';

export type Kind = 'pt' | 'bike' | 'bike-pt' | 'pt-bike' | 'bike-pt-bike';
export interface Option {
  kind: Kind; title: string; depart: number; arrive: number; total: number; changes: number; score: number; legs: Leg[];
  /** TfL's adult pay-as-you-go total in pence, or null when TfL gave none. */
  fare: number | null; lime: number; cost: number | null; bikeMins: number; key: string;
}
export interface PlanResult { options: Option[]; ptTotal: number | null; limited: number; failed: number; checked: number;
  /** True when the cycle router did not answer and ride distances are straight-line estimates. */
  estimated: boolean }

/** Lime prices in London, in pence, as published in autumn 2026. LimePrime's monthly fee is not counted per ride. */
export function limeCost(mins: number, cfg: Pick<Settings, 'plan' | 'passRate' | 'primeOver'>): number {
  if (cfg.plan === 'payg') return 100 + 33 * mins;
  if (cfg.plan === 'pass') return Math.round(cfg.passRate * mins);
  return mins <= 5 ? 100 : mins <= 20 ? 170 : Math.round(170 + cfg.primeOver * (mins - 20));
}

const WALKABLE = 900; // metres
const DETOUR = 1.3; // rough street distance when the cycle router is unavailable
type Measured = Station & { metres: number };
const measure = (stations: Station[], metres: (number | null)[]): Measured[] =>
  stations.flatMap((s, i) => { const m = metres[i]; return m == null ? [] : [{ ...s, metres: m }]; });

/* Lines you can already walk to at this end. Riding to another stop on the same line is not a real alternative. */
export const walkableLines = (stations: Measured[]) => new Set(stations.filter((s) => s.metres <= WALKABLE).flatMap((s) => s.lines));

/* The public cycle router answers one call at once, then holds each further call for 5 to 10 s. So a search measures
   every ride in a single table, which this cap keeps under the usual limit of 100 points. */
export const MAX_STOPS = 45;
/** Stations worth measuring, judged on straight-line estimates: those in walking range, then the best few for each line. */
export function candidates(p: Point, other: Point, cfg: Settings): Station[] {
  const near = stationsNear(p, Math.min(4500, Math.max(1200, ((cfg.speed * 1000) / 60) * cfg.maxRide)));
  const picks = new Set(near.filter((s) => crow(p, s) <= WALKABLE));
  const score = new Map(near.map((s) => [s, ((crow(p, s) * DETOUR) / 1000 / cfg.speed) * 60 + (crow(s, other) / 1000 / 30) * 60]));
  const byLine = new Map<string, Station[]>();
  for (const s of near.filter((s) => !picks.has(s)).sort((a, b) => score.get(a)! - score.get(b)!))
    for (const line of s.lines) byLine.set(line, [...(byLine.get(line) ?? []), s]);
  for (let rank = 0; rank < 3; rank++) for (const list of byLine.values()) { const s = list[rank]; if (s) picks.add(s); }
  return [...picks].slice(0, MAX_STOPS);
}

/** For each line not walkable from here, the station with the best ride + onward estimate; then the best k stations. */
export function pickStations(stations: Measured[], other: Point, cfg: Settings, k: number): Measured[] {
  const walk = walkableLines(stations);
  const best = new Map<string, { s: Measured; score: number }>();
  for (const s of stations) {
    const ride = (s.metres / 1000 / cfg.speed) * 60;
    if (s.metres <= WALKABLE || ride > cfg.maxRide) continue;
    const score = ride + (crow(s, other) / 1000 / 30) * 60;
    for (const line of s.lines) if (!walk.has(line) && score < (best.get(line)?.score ?? Infinity)) best.set(line, { s, score });
  }
  const picks = new Map<string, Measured>();
  for (const { s } of [...best.values()].sort((a, b) => a.score - b.score)) if (picks.size < k) picks.set(s.id, s);
  return [...picks.values()];
}

function bikeLeg(a: Place, b: Place, metres: number, cfg: Settings, start: number): BikeLeg {
  const rideMins = Math.max(1, Math.round((metres / 1000 / cfg.speed) * 60)), mins = rideMins + cfg.unlock + cfg.park;
  return { type: 'bike', line: 'bike', lineName: '', label: `Lime from ${a.name} to ${b.name}`, rideMins, mins, cost: limeCost(rideMins, cfg),
    km: metres / 1000, from: a.name, to: b.name, start, end: start + mins * MIN, path: null, a, b };
}
function linesOf(legs: Leg[]): string {
  const names = legs.filter(isTransit).map((l) => (l.type === 'bus' ? `bus ${l.lineName}` : l.lineName || l.type));
  return names.length ? [...new Set(names)].join(' + ') : 'walk';
}
const CHANGE_PENALTY = 3; // ranking minutes per change between trains or buses

function option(kind: Kind, title: string, depart: number, legs: Leg[], fare: number | null): Option {
  const arrive = legs.at(-1)?.end ?? depart, total = Math.round((arrive - depart) / MIN);
  const changes = Math.max(0, legs.filter(isTransit).length - 1), bikes = legs.filter(isBike);
  const lime = bikes.reduce((a, l) => a + l.cost, 0);
  return { kind, title, depart, arrive, total, changes, score: total + CHANGE_PENALTY * changes, legs, fare, lime,
    cost: fare == null ? null : fare + lime, bikeMins: bikes.reduce((a, l) => a + l.mins, 0),
    key: `${kind}|${legs.map((l) => l.line + l.from + l.to).join('>')}` };
}

export async function plan(origin: Place, dest: Place, depart: number, cfg: Settings, api: Api, progress: (m: string) => void = () => {}): Promise<PlanResult> {
  const K = 5, access = cfg.access * MIN;
  let limited = 0, failed = 0; // station checks that got no answer: reported, never hidden
  const tryJourney = (a: Place, b: Place, t: number) => api.journey(a, b, t).catch((e: unknown) => {
    if (e instanceof ApiError && e.code === 'rate_limited') limited++; else failed++;
    return null;
  });
  const board = candidates(origin, dest, cfg), alight = candidates(dest, origin, cfg);
  let estimated = false;
  const rough = (a: Point, b: Point) => crow(a, b) * DETOUR;

  progress('Asking TfL and measuring rides to nearby stations');
  const [pt, rides] = await Promise.all([
    api.journey(origin, dest, depart),
    api.rides(origin, dest, board, alight).catch(() => {
      estimated = true;
      return { whole: rough(origin, dest), board: board.map((s) => rough(origin, s)), alight: alight.map((s) => rough(s, dest)) };
    })]);
  const nearO = measure(board, rides.board), nearD = measure(alight, rides.alight);
  const cO = pickStations(nearO, dest, cfg, K), cD = pickStations(nearD, origin, cfg, K);
  const walkO = walkableLines(nearO), walkD = walkableLines(nearD);

  /* A ride that only swaps stops on a line you could walk to, or whose transit part is only walking. */
  const pointless = (o: Option) => {
    const t = o.legs.filter(isTransit), first = t[0], last = t.at(-1);
    if (!first || !last) return true;
    return (o.legs[0]?.type === 'bike' && walkO.has(first.line)) || (o.legs.at(-1)?.type === 'bike' && walkD.has(last.line));
  };

  const opts: Option[] = [];
  if (pt) opts.push(option('pt', 'Public transport only', depart, pt.legs, pt.fare));
  opts.push(option('bike', 'Lime the whole way', depart, [bikeLeg(origin, dest, rides.whole ?? rough(origin, dest), cfg, depart)], 0));

  progress(`Timing ${cO.length + cD.length} ride-and-train combinations`);
  const [first, last] = await Promise.all([
    Promise.all(cO.map(async (s) => {
      const b = bikeLeg(origin, s, s.metres, cfg, depart), j = await tryJourney(s, dest, b.end + access);
      return j && { s, opt: option('bike-pt', `Lime to ${s.name}, then ${linesOf(j.legs)}`, depart, [b, ...j.legs], j.fare) };
    })),
    Promise.all(cD.map(async (s) => {
      const j = await tryJourney(origin, s, depart);
      return j && { s, opt: option('pt-bike', `${linesOf(j.legs)} to ${s.name}, then Lime`, depart, [...j.legs, bikeLeg(s, dest, s.metres, cfg, j.arrive + access)], j.fare) };
    })),
  ]);
  const top = (a: typeof first) => a.filter((x) => x !== null).filter((x) => x.opt.changes <= cfg.maxChanges).sort((x, y) => x.opt.score - y.opt.score);
  const f = top(first), l = top(last);
  opts.push(...f.map((x) => x.opt), ...l.map((x) => x.opt));

  if (f.length && l.length) {
    progress('Trying a Lime at both ends');
    const pairs = f.slice(0, 2).flatMap((a) => l.slice(0, 2).map((b) => [a.s, b.s] as const)).filter(([a, b]) => a.id !== b.id && crow(a, b) > 800);
    const both = await Promise.all(pairs.map(async ([a, b]) => {
      const b1 = bikeLeg(origin, a, a.metres, cfg, depart), j = await tryJourney(a, b, b1.end + access);
      return j && option('bike-pt-bike', `Lime to ${a.name}, ${linesOf(j.legs)} to ${b.name}, then Lime`, depart,
        [b1, ...j.legs, bikeLeg(b, dest, b.metres, cfg, j.arrive + access)], j.fare);
    }));
    opts.push(...both.filter((o) => o !== null));
  }

  const seen = new Set<string>();
  const options = opts.filter((o) => {
    if (o.kind !== 'pt' && o.kind !== 'bike' && (pointless(o) || o.changes > cfg.maxChanges)) return false;
    return !seen.has(o.key) && !!seen.add(o.key);
  }).sort((a, b) => a.score - b.score || a.total - b.total || a.bikeMins - b.bikeMins);
  return { options, ptTotal: pt ? Math.round((pt.arrive - depart) / MIN) : null, limited, failed, checked: cO.length + cD.length, estimated };
}

/** Keep the list varied: the baseline, the whole-way ride, and the best two of each mixed kind. */
export function shortlist(options: Option[]): Option[] {
  const per: Partial<Record<Kind, number>> = {};
  return options.filter((o) => o.kind === 'pt' || o.kind === 'bike' || (per[o.kind] = (per[o.kind] ?? 0) + 1) <= 2).slice(0, 8);
}
