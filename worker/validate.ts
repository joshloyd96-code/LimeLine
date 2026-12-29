import { inBounds } from '../src/lib/bounds.ts';
import type { Point } from '../src/lib/types.ts';

export class BadRequest extends Error {}

const record = (v: unknown): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new BadRequest('Expected an object');
  return v as Record<string, unknown>;
};

export function point(v: unknown): Point {
  const { lat, lon } = record(v);
  if (typeof lat !== 'number' || typeof lon !== 'number' || !inBounds({ lat, lon })) throw new BadRequest('Point is outside London');
  return { lat, lon };
}

/** A TfL stop id if there is one, otherwise "lat,lon". The result is safe to put in a URL path. */
export function stop(v: unknown): string {
  const { id } = record(v);
  if (id !== undefined) {
    if (typeof id !== 'string' || !/^[0-9A-Z]{6,16}$/.test(id)) throw new BadRequest('Bad stop id');
    return id;
  }
  const p = point(v);
  return `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
}

export function points(v: unknown, max: number): Point[] {
  if (!Array.isArray(v) || v.length > max) throw new BadRequest(`Expected up to ${max} points`);
  return v.map(point);
}

/** Departure times must be close to now, which also stops the cache being filled with arbitrary dates. */
export function departure(v: unknown, now: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || Math.abs(v - now) > 24 * 3_600_000) throw new BadRequest('Bad departure time');
  return v;
}

export function query(v: unknown): string {
  const q = typeof v === 'string' ? v.trim() : '';
  if (q.length < 2 || q.length > 120) throw new BadRequest('Search text must be 2 to 120 characters');
  return q;
}

export { record };
