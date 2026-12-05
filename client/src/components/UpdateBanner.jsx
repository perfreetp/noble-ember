import { useSync } from '../store.js';
import { RefreshIcon } from './icons.jsx';
import { APP_VERSION } from '../lib/version-check.js';

/** 服务端新版本 / 缓存 schema 升级 / Workbox 新 SW 就绪 → 提示哨兵刷新 */
export default function UpdateBanner() {
  const info = useSync((s) => s.updateInfo);
  const set = useSync((s) => s.set);
  if (!info) return null;

  const refresh = () => {
    if (info.kind === 'sw' && typeof window.__patrolUpdateSW === 'function') {
      window.__patrolUpdateSW(); // 通知 waiting SW skipWaiting，controllerchange 后自动 reload
    } else {
      window.location.reload();
    }
  };

  const text = info.kind === 'sw'
    ? '应用已发布新版本（离线缓存已更新）'
    : info.kind === 'cache'
      ? `本地缓存结构升级（v${info.cacheSchema}），请刷新以完成迁移`
      : `服务端已发布新版本 v${info.serverVersion}（当前 v${info.localVersion || APP_VERSION}），请刷新获取`;

  return (
    <div className="update-banner" role="alert">
      <RefreshIcon width={18} height={18} className="spin-slow" />
      <span className="update-text">{text}</span>
      <button type="button" className="update-btn" onClick={refresh}>立即刷新</button>
      <button type="button" className="update-later" onClick={() => set({ updateInfo: null })}>稍后</button>
    </div>
  );
}
