import type { Place } from './types.ts';

export type LimePlan = 'prime' | 'pass' | 'payg';
export interface Settings {
  speed: number; maxRide: number; unlock: number; park: number; access: number; maxChanges: number;
  plan: LimePlan; passRate: number; primeOver: number;
}
export type NumberKey = Exclude<keyof Settings, 'plan'>;
export const DEFAULTS: Settings = { speed: 17, maxRide: 15, unlock: 2, park: 2, access: 2, maxChanges: 2, plan: 'prime', passRate: 9.25, primeOver: 20 };
export const LIMITS: Record<NumberKey, { min: number; max: number; step: number }> = {
  speed: { min: 8, max: 25, step: 1 }, maxRide: { min: 3, max: 40, step: 1 }, unlock: { min: 0, max: 15, step: 1 },
  park: { min: 0, max: 15, step: 1 }, access: { min: 0, max: 10, step: 1 }, maxChanges: { min: 0, max: 5, step: 1 },
  passRate: { min: 0, max: 50, step: 0.01 }, primeOver: { min: 0, max: 50, step: 1 },
};

/** Turn anything (stored JSON, half-typed inputs) into usable settings. */
export function cleanSettings(raw: unknown): Settings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out: Settings = { ...DEFAULTS };
  for (const k of Object.keys(LIMITS) as NumberKey[]) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(LIMITS[k].max, Math.max(LIMITS[k].min, v));
  }
  if (r.plan === 'prime' || r.plan === 'pass' || r.plan === 'payg') out.plan = r.plan;
  return out;
}

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(`limeline.${key}`) ?? 'null'); } catch { return null; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(`limeline.${key}`, JSON.stringify(value)); } catch { /* storage is optional */ }
}
const isPlace = (p: unknown): p is Place => {
  const x = p as Place | null;
  return typeof x?.name === 'string' && Number.isFinite(x.lat) && Number.isFinite(x.lon);
};

export const loadSettings = () => cleanSettings(read('settings'));
export const saveSettings = (s: Settings) => write('settings', s);
export function loadTrip(): { from: Place; to: Place } | null {
  const t = read('trip') as { from?: unknown; to?: unknown } | null;
  return isPlace(t?.from) && isPlace(t?.to) ? { from: t.from, to: t.to } : null;
}
/** Device locations are never written to storage. */
export function saveTrip(from: Place, to: Place) {
  if (!from.isDeviceLocation && !to.isDeviceLocation) write('trip', { from, to });
}
