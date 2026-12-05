/**
 * 同步引擎：
 *  - 打卡记录先写 IndexedDB queue（离线可用）；
 *  - 在线 / 网络恢复 / 页面重新可见 / 定时 / 手动 时批量推送；
 *  - 服务端逐条返回 created / conflict / exists，冲突项进入冲突裁决队列并自动弹窗；
 *  - 报警、交接等写操作走 outbox，同一引擎顺序回放；
 *  - 所有计数变化通过 queueBus 通知 UI。
 */
import { idb, queueBus } from './idb.js';
import { api } from './api.js';
import { useSync } from '../store.js';
import { uid } from './util.js';

let flushing = false;
let flushTimer = null;

export function scheduleFlush(delay = 900) {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { flushQueue().catch(() => {}); }, delay);
}

export async function refreshCounts() {
  const [queue, outbox] = await Promise.all([idb.all('queue'), idb.all('outbox')]);
  const pending = queue.filter((i) => ['queued', 'failed', 'syncing'].includes(i.status)).length;
  const conflicts = queue.filter((i) => i.status === 'conflict').length;
  useSync.getState().set({ pendingCount: pending, conflictCount: conflicts, outboxCount: outbox.length });
  return { pending, conflicts, outbox: outbox.length };
}

/** 加入一条打卡记录到本地队列 */
export async function enqueueCheckin(record) {
  const item = {
    clientId: record.clientId || uid('ck-'),
    status: 'queued', // queued | syncing | conflict | done | failed
    attempts: 0,
    createdAt: new Date().toISOString(),
    ...record,
  };
  await idb.put('queue', item);
  queueBus.emit();
  await refreshCounts();
  scheduleFlush(1200);
  return item;
}

/** 加入报警/交接等离线发件箱 */
export async function enqueueOutbox(kind, payload) {
  const item = { id: uid('ob-'), kind, payload, createdAt: new Date().toISOString(), attempts: 0 };
  await idb.put('outbox', item);
  queueBus.emit();
  await refreshCounts();
  scheduleFlush(900);
  return item;
}

async function flushOutbox() {
  const items = await idb.all('outbox');
  for (const it of items) {
    try {
      if (it.kind === 'alarm_create') await api.createAlarm(it.payload);
      else if (it.kind === 'alarm_action') await api.alarmAction(it.payload.id, it.payload.body);
      else if (it.kind === 'handover_create') await api.createHandover(it.payload);
      else throw new Error(`未知发件类型 ${it.kind}`);
      await idb.del('outbox', it.id);
    } catch (e) {
      it.attempts = (it.attempts || 0) + 1;
      it.lastError = String(e?.message || e);
      await idb.put('outbox', it);
    }
  }
  queueBus.emit();
}

export async function flushQueue({ manual = false } = {}) {
  if (flushing) return;
  flushing = true;
  const sync = useSync.getState();
  sync.set({ syncing: true, syncError: null });
  try {
    await flushOutbox();

    const items = await idb.all('queue');
    const todo = items.filter((i) => i.status === 'queued' || i.status === 'failed');
    if (todo.length === 0) {
      await refreshCounts();
      return;
    }

    for (const it of todo) {
      it.status = 'syncing';
      it.attempts = (it.attempts || 0) + 1;
      await idb.put('queue', it);
    }
    queueBus.emit();
    await refreshCounts();

    let resp;
    try {
      // 只发送服务端需要的字段（照片为压缩后的 dataURL）
      const wire = todo.map(({ clientId, shiftId, pointId, sentinelId, sentinelName, lat, lng, accuracy, locationSource, checkinAt, note, photoDataUrl, photoSize, device }) => ({
        clientId, shiftId, pointId, sentinelId, sentinelName, lat, lng, accuracy, locationSource, checkinAt, note, photoDataUrl, photoSize, device,
      }));
      resp = await api.syncCheckins(wire);
    } catch (e) {
      // 网络不可达：回到 failed，保留在队列，等 online/定时重试
      for (const it of todo) {
        it.status = 'failed';
        it.lastError = String(e?.message || e);
        await idb.put('queue', it);
      }
      useSync.getState().set({ syncError: manual ? '无法连接接口服务，记录已保留在本地队列' : null });
      queueBus.emit();
      await refreshCounts();
      if (manual) useSync.getState().pushToast('网络不可达，N 条记录已留在本地队列'.replace('N', String(todo.length)), 'warn');
      return;
    }

    let conflictArrived = false;
    for (const result of resp.results || []) {
      const item = todo.find((t) => t.clientId === result.clientId);
      if (!item) continue;
      if (result.outcome === 'created' || result.outcome === 'exists') {
        item.status = 'done';
        item.serverId = result.record?.id || item.serverId || null;
        item.syncedAt = resp.serverTime || new Date().toISOString();
        item.lastError = null;
      } else if (result.outcome === 'conflict') {
        item.status = 'conflict';
        item.conflict = result.conflict;
        item.serverConflictId = result.conflict?.conflictId || null;
        conflictArrived = true;
      } else {
        item.status = 'failed';
        item.lastError = result.error || '服务端处理失败';
      }
      await idb.put('queue', item);
    }
    queueBus.emit();
    await refreshCounts();
    useSync.getState().set({ lastSyncAt: resp.serverTime || new Date().toISOString(), syncError: null });

    const created = (resp.results || []).filter((r) => r.outcome === 'created').length;
    const conflicts = (resp.results || []).filter((r) => r.outcome === 'conflict').length;
    if (manual) {
      useSync.getState().pushToast(`同步完成：新增 ${created} 条${conflicts ? `，${conflicts} 条同点位冲突待裁决` : ''}`, conflicts ? 'warn' : 'success');
    }
    if (conflictArrived) {
      // 冲突逐条弹出（全局冲突门）
      useSync.getState().set({ conflictGateOpen: true });
    }
  } finally {
    flushing = false;
    useSync.getState().set({ syncing: false });
  }
}

/** 裁决一条冲突并立刻回写服务端；成功后该队列项标记 done */
export async function resolveQueueConflict(item, decision) {
  const conf = item.conflict;
  if (!conf?.conflictId) throw new Error('冲突数据缺失');
  const res = await api.resolveConflict(conf.conflictId, decision);
  item.status = 'done';
  item.resolution = decision;
  item.canonicalId = res.canonical?.id || null;
  item.resolvedAt = new Date().toISOString();
  item.conflict = { ...conf, status: 'resolved', resolution: decision };
  await idb.put('queue', item);
  queueBus.emit();
  await refreshCounts();
  return res;
}

/** 启动同步引擎：监听网络/可见性 + 定时重试 + 启动时清点 */
export function startSyncEngine() {
  window.addEventListener('online', () => {
    useSync.getState().set({ online: true });
    useSync.getState().pushToast('网络已恢复，正在自动同步队列…', 'success');
    scheduleFlush(300);
  });
  window.addEventListener('offline', () => useSync.getState().set({ online: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleFlush(400);
  });
  setInterval(() => {
    if (navigator.onLine) flushQueue().catch(() => {});
  }, 15000);
  refreshCounts().then(() => scheduleFlush(1200));
}
