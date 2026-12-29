import type { Point } from './types.ts';

/** Straight-line metres. */
export function crow(a: Point, b: Point): number {
  const t = Math.PI / 180, dl = (b.lat - a.lat) * t, dn = (b.lon - a.lon) * t;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dn / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}
