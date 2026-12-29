import { BOUNDS, inBounds } from '../src/lib/bounds.ts';
import { parseNaive, tflDateTime } from '../src/lib/time.ts';
import type { BikeRoute, Journey, Path, Place, Point, RideTable } from '../src/lib/types.ts';

const TFL = 'https://api.tfl.gov.uk/Journey/JourneyResults';
const OSRM = 'https://routing.openstreetmap.de/routed-bike';
const MODES = 'tube,dlr,overground,elizabeth-line,national-rail,bus,tram,walking';

export class UpstreamError extends Error {
  constructor(readonly service: string, readonly status: number) { super(`${service} returned ${status}`); }
}

/** Fetch JSON with a timeout, caching only successful answers at Cloudflare's edge. Null means "not found". */
async function getJSON<T>(service: string, url: string, ttl: number,
  { headers = {}, timeout = 4_000 }: { headers?: Record<string, string>; timeout?: number } = {}): Promise<T | null> {
  let r: Response;
  try {
    r = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'london-route-planner/2.0', ...headers },
      signal: AbortSignal.timeout(timeout),
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '300-599': -1 } },
    } as RequestInit);
  } catch {
    throw new UpstreamError(service, 504);
  }
  if (r.status === 404) { await r.body?.cancel(); return null; }
  if (!r.ok) { await r.body?.cancel(); throw new UpstreamError(service, r.status); }
  try { return (await r.json()) as T; } catch { throw new UpstreamError(service, 502); }
}

/* ---------- TfL ---------- */
interface TflLeg {
  duration: number; departureTime: string; arrivalTime: string;
  mode: { id: string }; instruction?: { summary?: string };
  departurePoint?: { commonName?: string }; arrivalPoint?: { commonName?: string };
  routeOptions?: { lineIdentifier?: { id?: string; name?: string } }[];
  path?: { lineString?: string };
}
export interface TflResponse {
  journeys?: { startDateTime: string; arrivalDateTime: string; fare?: { totalCost?: number }; legs: TflLeg[] }[];
}

const shortName = (s = '') => s.replace(/ (Underground|Rail|DLR|Tram)? ?Station$/i, '').replace(/ \(London\)$/, '');

function parsePath(s?: string): Path | null {
  try {
    const p: unknown = JSON.parse(s ?? '');
    if (!Array.isArray(p)) return null;
    return p.filter((c): c is [number, number] => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])).map((c) => [c[0], c[1]]);
  } catch { return null; }
}

/** Keep the earliest arrival and only the fields the page uses: about 110 KB in, a few KB out. */
export function trimJourney(data: TflResponse | null): Journey | null {
  if (!data?.journeys?.length) return null;
  const j = data.journeys.reduce((a, b) => (parseNaive(b.arrivalDateTime) < parseNaive(a.arrivalDateTime) ? b : a));
  return {
    start: parseNaive(j.startDateTime), arrive: parseNaive(j.arrivalDateTime), fare: j.fare?.totalCost ?? null,
    legs: j.legs.map((l) => {
      const line = l.routeOptions?.[0]?.lineIdentifier, mode = l.mode.id;
      return {
        type: mode, line: line?.id || mode, lineName: line?.name ?? '', label: l.instruction?.summary ?? mode, mins: l.duration,
        from: shortName(l.departurePoint?.commonName), to: shortName(l.arrivalPoint?.commonName),
        start: parseNaive(l.departureTime), end: parseNaive(l.arrivalTime), path: parsePath(l.path?.lineString),
      };
    }),
  };
}

export async function journey(from: string, to: string, depart: number, key?: string): Promise<Journey | null> {
  const q = new URLSearchParams({ mode: MODES, timeIs: 'Departing', journeyPreference: 'LeastTime', ...tflDateTime(depart) });
  // The key travels as a header so it never appears in a URL.
  return trimJourney(await getJSON<TflResponse>('TfL', `${TFL}/${from}/to/${to}?${q}`, 60,
    { headers: key ? { app_key: key } : {}, timeout: 10_000 }));
}

/* ---------- Cycle routing ---------- */
const lonlat = (p: Point) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

/** Every bike distance a search needs, in one router call: it slows down callers that send several. */
export async function rideTable(from: Point, to: Point, board: Point[], alight: Point[]): Promise<RideTable> {
  // Rows are the start then the alighting stops; columns are the end then the boarding stops.
  const coords = [from, to, ...board, ...alight].map(lonlat).join(';');
  const sources = [0, ...alight.map((_, i) => 2 + board.length + i)].join(';'), destinations = [1, ...board.map((_, i) => 2 + i)].join(';');
  const d = await getJSON<{ code: string; distances: (number | null)[][] }>('OSRM',
    `${OSRM}/table/v1/driving/${coords}?sources=${sources}&destinations=${destinations}&annotations=distance`, 86_400, { timeout: 7_000 });
  if (d?.code !== 'Ok') throw new UpstreamError('OSRM', 502);
  const [first = [], ...rest] = d.distances;
  return { whole: first[0] ?? null, board: board.map((_, i) => first[i + 1] ?? null), alight: alight.map((_, i) => rest[i]?.[0] ?? null) };
}

export async function ride(a: Point, b: Point): Promise<BikeRoute> {
  const d = await getJSON<{ routes?: { distance: number; geometry: { coordinates: [number, number][] } }[] }>('OSRM',
    `${OSRM}/route/v1/driving/${lonlat(a)};${lonlat(b)}?overview=full&geometries=geojson`, 86_400, { timeout: 15_000 });
  const r = d?.routes?.[0];
  if (!r) throw new UpstreamError('OSRM', 502);
  return { metres: r.distance, path: r.geometry.coordinates.map(([lon, lat]) => [lat, lon]) };
}

/* ---------- Places ---------- */
interface PhotonResponse { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string | undefined> }[] }

export async function searchPlaces(q: string): Promise<Place[]> {
  const params = new URLSearchParams({ q, limit: '5', lang: 'en', bbox: '-0.56,51.26,0.34,51.72' });
  const d = await getJSON<PhotonResponse>('Photon', `https://photon.komoot.io/api/?${params}`, 86_400);
  return (d?.features ?? []).flatMap(({ properties: p, geometry }) => {
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
    const [lon, lat] = geometry.coordinates;
    if (!name || !inBounds({ lat, lon })) return [];
    return [{ name, sub: [p.name ? p.street : '', p.district || p.city, p.postcode].filter(Boolean).join(', '), lat, lon }];
  });
}

/** Best single match for typed text: postcode first, then Photon, then Nominatim. */
export async function resolvePlace(q: string): Promise<Place | null> {
  if (/^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i.test(q)) {
    const d = await getJSON<{ result?: { postcode: string; latitude: number | null; longitude: number | null } }>(
      'postcodes.io', `https://api.postcodes.io/postcodes/${encodeURIComponent(q)}`, 86_400).catch(() => null);
    const r = d?.result;
    if (r?.latitude != null && r.longitude != null) {
      const p = { name: r.postcode, lat: r.latitude, lon: r.longitude };
      if (inBounds(p)) return p;
    }
  }
  const first = (await searchPlaces(q).catch(() => []))[0];
  if (first) return first;
  const params = new URLSearchParams({ format: 'jsonv2', limit: '1', bounded: '1', q,
    viewbox: `${BOUNDS.west},${BOUNDS.north},${BOUNDS.east},${BOUNDS.south}` });
  const n = (await getJSON<{ name?: string; lat: string; lon: string }[]>('Nominatim', `https://nominatim.openstreetmap.org/search?${params}`, 86_400))?.[0];
  return n ? { name: n.name || q, lat: +n.lat, lon: +n.lon } : null;
}
