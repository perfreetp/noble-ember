import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import { useSync } from './store.js';

// Workbox / PWA：生产构建注册 Service Worker，离线可打开应用外壳；
// registerType: 'prompt' —— 发现新版本时通过 onNeedRefresh 提示哨兵刷新。
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  import('virtual:pwa-register').then(({ registerSW }) => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        useSync.getState().set({ updateInfo: { kind: 'sw' } });
      },
      onOfflineReady() {
        useSync.getState().pushToast('应用已可离线打开，打卡数据保存在本机', 'success', 3600);
      },
    });
    // 新 SW 接管后自动刷新一次，完成版本切换
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!window.__patrolReloading) {
        window.__patrolReloading = true;
        window.location.reload();
      }
    });
    window.__patrolUpdateSW = () => updateSW(true);
  }).catch((e) => console.warn('PWA 注册失败（不影响应用使用）', e));
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
