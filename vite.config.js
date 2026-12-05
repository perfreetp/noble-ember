import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// 前端开发服务器; /api 代理到 Node+SQLite 接口服务(3001)
export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1', // 显式绑定 IPv4 回环,避免 Windows 上 localhost 解析到 ::1 造成困惑
    port: 5181,
    strictPort: false, // 端口被占用时自动顺延
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:47831',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 2000,
  },
});
