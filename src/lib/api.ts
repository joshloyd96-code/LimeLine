import type { BikeRoute, Journey, Place, Point, RideTable } from './types.ts';

export class ApiError extends Error {
  constructor(readonly code: string) {
    super(
      code === 'rate_limited' ? 'Too many requests are going to TfL right now. Wait a minute and try again.'
      : code === 'offline' ? 'Could not reach Limeline. Check your connection and try again.'
      : code === 'bad_request' ? 'One of those places is outside the London area Limeline covers.'
      : 'A travel data service is not answering. Try again in a minute.');
  }
}

async function post<T>(path: string, data: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  } catch { throw new ApiError('offline'); }
  if (!r.ok) throw new ApiError(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'unavailable');
  return r.json() as Promise<T>;
}

/** Run at most n tasks at once. */
export function limiter(n: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r)); else active++;
    try { return await task(); } finally { const next = waiting.shift(); if (next) next(); else active--; }
  };
}
const tflQueue = limiter(4);

const bare = ({ lat, lon }: Point): Point => ({ lat, lon });
const stop = (p: Point & { id?: string }) => (p.id ? { id: p.id } : bare(p));

export const api = {
  journey: (from: Place, to: Place, depart: number) => tflQueue(() => post<Journey | null>('journey', { from: stop(from), to: stop(to), depart })),
  rides: (from: Point, to: Point, board: Point[], alight: Point[]) => post<RideTable>('rides', { from: bare(from), to: bare(to), board: board.map(bare), alight: alight.map(bare) }),
  ride: (from: Point, to: Point) => post<BikeRoute>('ride', { from: bare(from), to: bare(to) }),
  search: (q: string) => post<Place[]>('search', { q }),
  resolve: (q: string) => post<Place | null>('resolve', { q }),
};
export type Api = Pick<typeof api, 'journey' | 'rides'>;
