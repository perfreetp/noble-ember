/**
 * 版本协商：
 *  - 客户端构建版本 __APP_VERSION__ 与本地缓存 schema __CACHE_SCHEMA__；
 *  - 启动及每 5 分钟拉 /api/version，服务端版本更高或缓存 schema 升级时，
 *    提示哨兵刷新（Workbox 新 SW 就绪也会走同一提示条）。
 */
import { api } from './api.js';
import { useSync } from '../store.js';
import { semverCmp } from './util.js';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
export const CACHE_SCHEMA = typeof __CACHE_SCHEMA__ !== 'undefined' ? Number(__CACHE_SCHEMA__) : 1;

export async function checkServerVersion() {
  try {
    const v = await api.version();
    if (semverCmp(v.version, APP_VERSION) > 0) {
      useSync.getState().set({
        updateInfo: { kind: 'server', serverVersion: v.version, localVersion: APP_VERSION },
      });
    } else if (Number(v.cacheSchemaVersion) > CACHE_SCHEMA) {
      useSync.getState().set({
        updateInfo: { kind: 'cache', serverVersion: v.version, localVersion: APP_VERSION, cacheSchema: v.cacheSchemaVersion },
      });
    }
    return v;
  } catch {
    return null; // 离线时不打扰
  }
}
