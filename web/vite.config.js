import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 前端 5173，/api 代理到纯 Node 模拟接口 4000
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          antd: ['antd', '@ant-design/icons'],
          dayjs: ['dayjs'],
        },
      },
    },
  },
});
