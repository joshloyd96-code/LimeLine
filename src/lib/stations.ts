/* London stations and the lines that call there, from the TfL Unified API (generated 16 Dec 2026).
   Bundled because TfL's own radius search is too slow for riding distances. */
import raw from '../data/stations.json';
import { crow } from './geo.ts';
import type { Place, Point } from './types.ts';

export interface Station extends Place { id: string; lines: string[] }
export const STATIONS: Station[] = (raw as [string, string, number, number, string][])
  .map(([id, name, lat, lon, lines]) => ({ id, name, lat, lon, lines: lines.split(',') }));

export const stationsNear = (p: Point, radius: number): Station[] =>
  STATIONS.map((s) => ({ s, d: crow(p, s) })).filter((x) => x.d <= radius).sort((a, b) => a.d - b.d).map((x) => x.s);

export function matchStations(q: string): Place[] {
  const ql = q.toLowerCase(), starts = (s: Station) => Number(s.name.toLowerCase().startsWith(ql));
  return STATIONS.filter((s) => s.name.toLowerCase().includes(ql))
    .sort((a, b) => starts(b) - starts(a) || a.name.length - b.name.length)
    .slice(0, 4).map(({ name, lat, lon }) => ({ name, lat, lon, sub: 'Station' }));
}
