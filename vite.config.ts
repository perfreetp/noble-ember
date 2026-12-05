import { defineConfig } from 'vite';

// 原生 TypeScript + Web Components 应用；three.js 与 manifold-3d 均为 npm 依赖。
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          manifold: ['manifold-3d'],
        },
      },
    },
  },
});
