<script lang="ts">
  import { colorOf, isBike, type Option } from '../lib/planner.ts';
  import { hhmm, MIN } from '../lib/time.ts';

  interface Props { option: Option; ptTotal: number | null; fastest: boolean; cheapest: boolean; selected: boolean; onselect: () => void }
  let { option: o, ptTotal, fastest, cheapest, selected, onselect }: Props = $props();

  const money = (p: number) => `£${(p / 100).toFixed(2)}`;
  const diff = $derived(ptTotal != null && o.kind !== 'pt' ? ptTotal - o.total : 0);
  const comparison = $derived(diff > 0 ? `${diff} min faster than public transport alone`
    : diff < 0 ? `${-diff} min slower than public transport alone`
    : o.kind === 'pt' ? 'The baseline, no bike'
    : ptTotal == null ? 'No public transport route to compare' : 'Same time as public transport alone');
  const facts = $derived([
    o.bikeMins ? `${o.bikeMins} min on Lime` : '',
    o.kind === 'bike' ? '' : o.changes ? `${o.changes} change${o.changes > 1 ? 's' : ''}` : 'no changes',
  ].filter(Boolean).map((t) => ` · ${t}`).join(''));
  const split = $derived(o.fare && o.lime ? ` (${money(o.fare)} TfL + ${money(o.lime)} Lime)` : o.lime ? ' Lime' : o.fare ? ' TfL fare' : '');
  const segments = $derived.by(() => {
    const out: { flex: number; color: string | null; title: string }[] = [];
    let t = o.depart;
    for (const l of o.legs) {
      const wait = Math.round((l.start - t) / MIN);
      if (wait >= 2) out.push({ flex: wait, color: null, title: `Wait ${wait} min` });
      out.push({ flex: Math.max(1, l.mins), color: colorOf(l), title: `${l.label}, ${l.mins} min` });
      t = l.end;
    }
    return out;
  });
</script>

<li class={["opt", { selected }]}>
  <button type="button" class="pick" aria-expanded={selected} onclick={onselect}>
    <span class="title">{o.title}</span>
    <span class="mins">{o.total}<small>min, arrive {hhmm(o.arrive)}</small></span>
    <span class="meta">
      {#if fastest}<span class="pill">Fastest</span>{/if}{#if cheapest}<span class="pill cheap">Cheapest</span>{/if}<span class={{ faster: diff > 0 }}>{comparison}</span>{facts}
    </span>
    <span class="meta cost">
      {#if o.cost == null}Lime {money(o.lime)}, TfL fare not available{:else}<b>{money(o.cost)}</b>{split}{/if}
    </span>
    <span class="bar" aria-hidden="true">
      {#each segments as s}<i class={{ wait: !s.color }} style:flex={s.flex} style:background-color={s.color} title={s.title}></i>{/each}
    </span>
  </button>
  {#if selected}
    <ol class="legs">
      {#each o.legs as l}
        <li>
          <b style:background-color={colorOf(l)}></b>
          <span>{isBike(l) ? `Lime to ${l.to} (${l.km.toFixed(1)} km, incl. unlock and parking)` : l.label}</span>
          <span>{hhmm(l.start)} · {l.mins} min{isBike(l) ? ` · ${money(l.cost)}` : ''}</span>
        </li>
      {/each}
    </ol>
  {/if}
</li>
