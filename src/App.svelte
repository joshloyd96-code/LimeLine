<script lang="ts">
  import PlaceField from './components/PlaceField.svelte';
  import RouteCard from './components/RouteCard.svelte';
  import RouteMap from './components/RouteMap.svelte';
  import SettingsPanel from './components/SettingsPanel.svelte';
  import { api } from './lib/api.ts';
  import { inBounds } from './lib/bounds.ts';
  import { plan, shortlist, type Option, type PlanResult } from './lib/planner.ts';
  import { cleanSettings, loadSettings, loadTrip, saveSettings, saveTrip } from './lib/settings.ts';
  import { matchStations } from './lib/stations.ts';
  import { hhmm, londonNow } from './lib/time.ts';
  import type { Place } from './lib/types.ts';

  const EXAMPLE = {
    from: { name: 'Columbia Road Flower Market', lat: 51.5296, lon: -0.0699 },
    to: { name: 'Battersea Power Station', lat: 51.4816, lon: -0.1447 },
  };
  const trip = loadTrip() ?? EXAMPLE;

  let from = $state<{ text: string; place: Place | null }>({ text: trip.from.name, place: trip.from });
  let to = $state<{ text: string; place: Place | null }>({ text: trip.to.name, place: trip.to });
  let settings = $state(loadSettings());
  let busy = $state(false);
  let status = $state({ text: '', error: false });
  let ptTotal = $state<number | null>(null);
  let options = $state.raw<Option[]>([]);
  let selected = $state(0);

  const fastest = $derived(options.length ? options.reduce((a, b) => (b.total < a.total ? b : a)) : null);
  const cheapest = $derived.by(() => {
    const priced = options.filter((o) => o.cost != null);
    return priced.length > 1 ? priced.reduce((a, b) => (b.cost! < a.cost! ? b : a)) : null;
  });

  $effect(() => saveSettings(cleanSettings($state.snapshot(settings))));

  const say = (text: string, error = false) => (status = { text, error });

  async function resolve(text: string): Promise<Place> {
    const q = text.trim();
    if (q.length < 2) throw new Error('Type a place in both boxes.');
    const isPostcode = /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i.test(q);
    const found = (!isPostcode && matchStations(q)[0]) || (await api.resolve(q));
    if (!found) throw new Error(`Could not find "${q}" in London. Try a postcode or a station name.`);
    return found;
  }

  function summary(res: PlanResult, depart: number): { text: string; error: boolean } {
    const best = res.options.reduce((a, b) => (b.total < a.total ? b : a));
    let text = `Leaving ${hhmm(depart)}. ` + (best.kind === 'pt' ? 'Public transport alone is quickest here.'
      : res.ptTotal != null ? `A Lime saves ${Math.max(0, res.ptTotal - best.total)} min on the best public transport route.` : 'Fastest route found.');
    const missing = res.limited + res.failed;
    if (missing) {
      text += ` Warning: ${missing} station ${missing === 1 ? 'check' : 'checks'} did not get an answer from TfL${res.limited ? ' (rate limit reached)' : ''}, so some ride-and-train routes are missing. Wait a minute and search again.`;
    } else if (!res.checked) {
      text += ' No stations within your longest ride of either end, so there are no ride-and-train routes to compare.';
    }
    if (res.estimated) text += ' The cycle router is busy, so ride times are estimates.';
    return { text, error: missing > 0 };
  }

  async function run(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    options = [];
    try {
      say('Looking up places');
      const [a, b] = await Promise.all([from.place ?? resolve(from.text), to.place ?? resolve(to.text)]);
      from = { text: a.name, place: a };
      to = { text: b.name, place: b };
      saveTrip(a, b);
      const depart = londonNow();
      const res = await plan(a, b, depart, cleanSettings($state.snapshot(settings)), api, say);
      if (!res.options.length) throw new Error('No routes found between those places.');
      ptTotal = res.ptTotal;
      selected = 0;
      options = shortlist(res.options);
      status = summary(res, depart);
    } catch (err) {
      say(err instanceof Error ? err.message : 'Something went wrong. Try again.', true);
    } finally {
      busy = false;
    }
  }

  function swap() { [from, to] = [to, from]; }

  function locate() {
    if (!navigator.geolocation) return say('This browser cannot share your location.', true);
    say('Finding you');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const place = { name: 'My location', lat: coords.latitude, lon: coords.longitude, isDeviceLocation: true };
        if (!inBounds(place)) return say('You seem to be outside the London area Limeline covers. Type a place instead.', true);
        from = { text: place.name, place };
        say('');
      },
      () => say('Location was not shared. Type a place instead.', true),
      { enableHighAccuracy: true, timeout: 10_000 });
  }
</script>

<div class="app">
  <main class="side">
    <header>
      <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 13 L17 39 Q17 47 25 47 L47 47" /><circle cx="17" cy="13" r="5" fill="#0F5E2E" /><circle cx="17" cy="30" r="3" fill="currentColor" stroke="none" /><circle cx="47" cy="47" r="8" fill="#0F5E2E" /><circle cx="47" cy="47" r="3.2" fill="currentColor" stroke="none" /></svg>
      <h1><span>lime</span>line</h1>
    </header>

    <form onsubmit={run} autocomplete="off">
      <PlaceField id="from" label="From" bind:text={from.text} bind:place={from.place}>
        <button type="button" class="btn" onclick={locate} title="Use my current location">Near me</button>
      </PlaceField>
      <PlaceField id="to" label="To" bind:text={to.text} bind:place={to.place} />
      <div class="row">
        <button type="button" class="btn" onclick={swap} title="Swap from and to">Swap</button>
        <button type="submit" class="btn go" disabled={busy}>Find fastest</button>
      </div>
      <SettingsPanel bind:settings />
    </form>

    <div id="status" class={{ err: status.error }} role="status" aria-live="polite">{status.text}</div>
    <ol id="results">
      {#each options as option, i (option.key)}
        <RouteCard {option} {ptTotal} fastest={option === fastest} cheapest={option === cheapest} selected={i === selected} onselect={() => (selected = i)} />
      {/each}
    </ol>

    <footer>
      Limeline cannot see where Lime bikes are parked, so every ride includes your allowance for finding one. Ride times use cycle-friendly routes at your chosen speed.
      Journey data: <a href="https://api.tfl.gov.uk">TfL Unified API</a>. Cycle routing: <a href="https://routing.openstreetmap.de">OSRM on OpenStreetMap</a>. Not affiliated with Lime or TfL.
    </footer>
  </main>
  <RouteMap option={options[selected] ?? null} />
</div>
