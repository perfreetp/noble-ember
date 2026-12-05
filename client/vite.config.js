import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const versionInfo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'version.json'), 'utf8'));

// https://vitejs.dev/config/
export default defineConfig({
  // 相对路径，便于 Node 服务以任意子路径/局域网 IP 托管
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(versionInfo.version),
    __CACHE_SCHEMA__: JSON.stringify(versionInfo.cacheSchemaVersion),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt', // 发现新版本 SW → 提示哨兵刷新
      includeAssets: ['favicon.png', 'apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: '营区周界巡更',
        short_name: '巡更',
        description: '营区周界围墙与要害部位巡更打卡：离线队列、冲突裁决、报警处置、交接班',
        lang: 'zh-CN',
        dir: 'ltr',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b1f2e',
        theme_color: '#0b1f2e',
        categories: ['business', 'productivity', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webp,woff2}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        runtimeCaching: [
          {
            // 班次/监控等只读接口：网络优先，离线时回退缓存（打卡队列本身在 IndexedDB）
            urlPattern: /\/api\/(version|users|shift|monitor|points)(\?.*)?$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-read-cache-v1',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 40, maxAgeSeconds: 300 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // 现场照片：缓存优先（冲突对比/轨迹回看）
            urlPattern: /\/api\/(photos|handovers\/.*\/signature)\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'photo-cache-v1',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          pwa: ['zustand'],
        },
      },
    },
  },
});
