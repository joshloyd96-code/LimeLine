/** The area Limeline covers: every bundled station plus a margin. Shared by the page and the Worker. */
export const BOUNDS = { south: 51.2, north: 51.85, west: -1.05, east: 0.45 };
export const inBounds = (p: { lat: number; lon: number }) =>
  p.lat >= BOUNDS.south && p.lat <= BOUNDS.north && p.lon >= BOUNDS.west && p.lon <= BOUNDS.east;
