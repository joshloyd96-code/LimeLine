<script lang="ts">
  import type { LayerGroup, Map as LeafletMap } from 'leaflet';
  import { onMount } from 'svelte';
  import { api } from '../lib/api.ts';
  import { colorOf, isBike, type BikeLeg, type Option } from '../lib/planner.ts';
  import type { Path } from '../lib/types.ts';

  let { option }: { option: Option | null } = $props();
  let el: HTMLDivElement;
  let ready = $state.raw<{ L: typeof import('leaflet'); map: LeafletMap; layer: LayerGroup } | null>(null);

  onMount(() => {
    let gone = false, map: LeafletMap | undefined;
    // Leaflet loads after the planner, so the form is usable first.
    void Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([mod]) => {
      if (gone) return;
      const L = mod.default;
      map = L.map(el).setView([51.509, -0.1], 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      ready = { L, map, layer: L.layerGroup().addTo(map) };
    });
    return () => { gone = true; map?.remove(); };
  });

  $effect(() => {
    if (!ready) return;
    let stale = false;
    ready.layer.clearLayers();
    if (option) {
      draw(ready, option);
      void loadRides(ready, option, () => stale);
    }
    return () => { stale = true; };
  });

  /* Exact cycle paths can take several seconds, so a dashed straight line stands in until each one arrives.
     One at a time, because the public router slows down parallel callers. */
  async function loadRides(r: NonNullable<typeof ready>, opt: Option, stale: () => boolean) {
    for (const leg of opt.legs) {
      if (!isBike(leg) || leg.path) continue;
      leg.path = (await api.ride(leg.a, leg.b).catch(() => null))?.path ?? null;
      if (stale()) return;
      if (leg.path) draw(r, opt);
    }
  }
  const straight = (l: BikeLeg): Path => [[l.a.lat, l.a.lon], [l.b.lat, l.b.lon]];

  function draw({ L, map, layer }: NonNullable<typeof ready>, opt: Option) {
    layer.clearLayers();
    const paths = opt.legs.map((leg): Path => leg.path ?? (isBike(leg) ? straight(leg) : []));
    const text = (s: string) => Object.assign(document.createElement('span'), { textContent: s });
    const dot = (at: [number, number], label: string, big = false) =>
      L.circleMarker(at, { radius: big ? 7 : 5, color: '#0A3D22', weight: 2, fillColor: big ? '#8FE31F' : '#fff', fillOpacity: 1 }).bindTooltip(text(label)).addTo(layer);

    opt.legs.forEach((leg, i) => {
      const path = paths[i]!;
      if (!path.length) return;
      if (isBike(leg) && !leg.path) {
        L.polyline(path, { color: '#0A3D22', weight: 4, dashArray: '6 8', opacity: 0.8 }).addTo(layer);
      } else if (isBike(leg)) {
        L.polyline(path, { color: '#0A3D22', weight: 8, opacity: 0.9 }).addTo(layer);
        L.polyline(path, { color: '#8FE31F', weight: 4 }).addTo(layer);
      } else {
        const walk = leg.type === 'walking';
        L.polyline(path, { color: colorOf(leg), weight: walk ? 4 : 6, dashArray: walk ? '2 8' : undefined, opacity: 0.95 }).addTo(layer);
      }
      if (i > 0) dot(path[0]!, leg.from);
    });
    const all = paths.flat(), start = all[0], end = all.at(-1);
    if (!start || !end) return;
    dot(start, `Start: ${opt.legs[0]!.from}`, true);
    dot(end, `End: ${opt.legs.at(-1)!.to}`, true);
    map.fitBounds(L.latLngBounds(all), { padding: [40, 40] });
  }
</script>

<div id="map" bind:this={el} role="region" aria-label="Map of the selected route"></div>
