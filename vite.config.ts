import { cloudflare } from '@cloudflare/vite-plugin';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [svelte(), cloudflare()],
  // Never inline assets as data: URLs, so the Content-Security-Policy can stay strict.
  build: { assetsInlineLimit: 0 },
});
