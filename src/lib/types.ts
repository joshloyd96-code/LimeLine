export interface Point { lat: number; lon: number }
export interface Place extends Point { name: string; sub?: string; id?: string; isDeviceLocation?: boolean }
export type Path = [lat: number, lon: number][];

/** Times are "naive London" milliseconds: wall-clock digits stored as if UTC, so no timezone maths is needed. */
export interface TransitLeg {
  type: string; line: string; lineName: string; label: string; mins: number;
  from: string; to: string; start: number; end: number; path: Path | null;
}
export interface Journey { start: number; arrive: number; fare: number | null; legs: TransitLeg[] }
/** Bike metres for a whole search: door to door, start -> each boarding stop, and each alighting stop -> end. */
export interface RideTable { whole: number | null; board: (number | null)[]; alight: (number | null)[] }
export interface BikeRoute { metres: number; path: Path; rough?: boolean }
