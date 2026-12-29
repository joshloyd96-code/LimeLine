<script lang="ts">
  import type { Snippet } from 'svelte';
  import { api } from '../lib/api.ts';
  import { matchStations } from '../lib/stations.ts';
  import type { Place } from '../lib/types.ts';

  interface Props { id: string; label: string; text: string; place: Place | null; children?: Snippet }
  let { id, label, text = $bindable(), place = $bindable(), children }: Props = $props();

  let items = $state.raw<Place[]>([]);
  let active = $state(-1);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request = 0; // bumped to discard answers that arrive after the list was closed or retyped

  function close() { clearTimeout(timer); request++; items = []; active = -1; }
  function pick(p: Place) { place = p; text = p.name; close(); }

  function input() {
    place = null;
    clearTimeout(timer);
    const mine = ++request, q = text.trim();
    if (q.length < 3) return close();
    const stations = matchStations(q); // instant, no network
    items = stations;
    active = -1;
    timer = setTimeout(async () => {
      const found = await api.search(q).catch(() => []);
      if (mine === request) items = [...stations, ...found];
    }, 280);
  }
  function keydown(e: KeyboardEvent) {
    if (!items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = items.length;
      active = e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n : active) - 1;
    } else if (e.key === 'Enter' && items[active]) {
      e.preventDefault();
      pick(items[active]!);
    } else if (e.key === 'Escape') close();
  }
</script>

<div class="field">
  <label for={id}>{label}</label>
  <div class="row">
    <input type="text" {id} bind:value={text} oninput={input} onkeydown={keydown} onblur={close} required maxlength="120"
      placeholder="Address, postcode, station or place" role="combobox" aria-autocomplete="list" aria-controls="{id}-list"
      aria-expanded={items.length > 0} aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} />
    {@render children?.()}
  </div>
  <ul class="sugg" id="{id}-list" role="listbox" aria-label="{label} suggestions" hidden={!items.length}>
    {#each items as item, i}
      <!-- Keyboard use goes through the input; mousedown keeps its focus. -->
      <li id="{id}-{i}" role="option" aria-selected={i === active} onmousedown={(e) => { e.preventDefault(); pick(item); }}>
        {item.name}<small>{item.sub ?? ''}</small>
      </li>
    {/each}
  </ul>
</div>
