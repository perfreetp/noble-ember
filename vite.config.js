import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: false
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000
  }
});
