import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * 共享登录态 + 当前选中哨兵身份（三个业务模块共用）。
 * 持久化到 localStorage；队列与缓存版本在 IndexedDB。
 */
export const useAuth = create(
  persist(
    (set) => ({
      user: null,
      token: null,
      login: (user, token) => set({ user, token }),
      logout: () => set({ user: null, token: null }),
    }),
    { name: 'patrol-auth-v1' },
  ),
);

/**
 * 巡更页 UI 状态：selectedPointId 跨页面切换保留
 * （切到报警/交接再回来，选中点位与未同步条数都还在）。
 */
export const usePatrol = create(
  persist(
    (set) => ({
      selectedPointId: null,
      geoMode: 'auto', // 'auto' | 'sim'
      setSelectedPoint: (id) => set({ selectedPointId: id }),
      setGeoMode: (mode) => set({ geoMode: mode }),
    }),
    { name: 'patrol-ui-v1' },
  ),
);

/** 同步引擎与全局提示状态（不持久化，启动时从 IDB 重新统计） */
export const useSync = create((set) => ({
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  syncing: false,
  lastSyncAt: null,
  pendingCount: 0,   // 未同步条数（queued/failed/syncing）
  conflictCount: 0,  // 待裁决冲突条数
  outboxCount: 0,    // 报警/交接待发条数
  syncError: null,
  conflictGateOpen: false,
  updateInfo: null,  // { kind:'server'|'sw', serverVersion, localVersion }
  toasts: [],
  set: (patch) => set(patch),
  pushToast: (message, type = 'info', ttl = 3200) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, type }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ttl);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
