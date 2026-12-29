<script lang="ts">
  import { cleanSettings, LIMITS, type NumberKey, type Settings } from '../lib/settings.ts';

  let { settings = $bindable() }: { settings: Settings } = $props();
  const tidy = () => (settings = cleanSettings($state.snapshot(settings)));
</script>

{#snippet num(key: NumberKey, label: string)}
  <div class="field">
    <label for={key}>{label}</label>
    <input type="number" id={key} {...LIMITS[key]} bind:value={settings[key]} onchange={tidy} />
  </div>
{/snippet}

<details>
  <summary>Riding assumptions</summary>
  <div class="settings">
    {@render num('speed', 'Lime speed, km/h')}
    {@render num('maxRide', 'Longest ride to a station, min')}
    {@render num('unlock', 'Find and unlock a bike, min')}
    {@render num('park', 'Park and walk in, min')}
    <div class="field wide">
      <label for="lime-plan">How you pay for Lime</label>
      <select id="lime-plan" bind:value={settings.plan}>
        <option value="prime">LimePrime</option><option value="pass">LimePass</option><option value="payg">Pay as you go</option>
      </select>
    </div>
    {@render num('passRate', 'LimePass, pence a minute')}
    {@render num('primeOver', 'LimePrime after 20 min, pence a minute')}
    <small class="wide">LimePrime: £1 up to 5 minutes, £1.70 up to 20, monthly fee not counted. LimePass 9.25p is the 400-minute bundle. Pay as you go: £1 unlock plus 33p a minute. Train and bus fares are TfL's adult pay-as-you-go prices, before daily caps.</small>
    {@render num('access', 'Street to platform, min')}
    {@render num('maxChanges', 'Most changes allowed')}
    <small class="wide">Each change between trains or buses also counts as 3 extra minutes when ranking, so a route with fewer changes wins a near tie.</small>
  </div>
</details>
