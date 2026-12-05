/**
 * 离线打卡草稿队列。
 *
 * - 断网（真实断网或模拟开关）时提交打卡：不报错，写入 localStorage 草稿并标记“未同步”；
 * - 网络恢复（window online 事件 / 模拟开关关闭 / 跨页签变化）后自动按 FIFO 重试；
 * - 重试成功：移除草稿、失效相关查询缓存（界面随即回显最新进度）；
 * - 409 版本冲突：草稿挂起为 conflict，不再自动重试，由界面展示差异后决定
 *   “按服务端版本合并重提”或“丢弃”；
 * - 其他 4xx：标记 error，保留草稿供人工处理，避免吞数据。
 */
import { httpClient, ApiError, networkSim } from './httpClient';
import { queryClient } from './queryClient';
import { eventLog } from './events';

const DRAFT_KEY = 'rehab.drafts.v1';
const SIM_KEY = 'rehab.sim.v1';
const listeners = new Set();
let processing = false;

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY)) || [];
  } catch {
    return [];
  }
}
function writeAll(drafts) {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  listeners.forEach((fn) => fn(readAll()));
}
function upsert(draft) {
  const all = readAll();
  const idx = all.findIndex((d) => d.id === draft.id);
  if (idx >= 0) all[idx] = draft; else all.push(draft);
  writeAll(all);
}
function remove(id) {
  writeAll(readAll().filter((d) => d.id !== id));
}

export function isOnline() {
  return !networkSim.isOffline() && (typeof navigator === 'undefined' || navigator.onLine);
}

export function getDrafts() {
  return readAll();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 断网时调用：生成草稿（提交层在捕获 NETWORK_ERROR 后入队） */
export function enqueueDraft({ patientId, patientName, payload }) {
  const draft = {
    id: crypto.randomUUID(),
    patientId,
    patientName,
    payload,
    createdAt: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
    lastError: null,
    conflict: null,
  };
  upsert(draft);
  eventLog.log('draft:enqueue', { id: draft.id, patientId, exercise: payload.exercise });
  // 不等待处理结果（离线时 process 会立刻挂起）
  void processQueue();
  return draft;
}

/** 处理整条队列：保持 FIFO；遇到网络问题暂停等待，遇到冲突/4xx 挂起该草稿 */
export async function processQueue() {
  // 离线早退不能占用 processing 标志，否则恢复后队列将永远停摆
  if (!isOnline()) return;
  if (processing) return;
  processing = true;
  try {
    // 每次循环重新读取，处理期间可能有新草稿入队
    while (isOnline()) {
      const next = readAll().find((d) => d.status === 'pending' || d.status === 'syncing');
      if (!next) break;

      next.status = 'syncing';
      next.attempts += 1;
      upsert(next);
      eventLog.log('draft:syncing', { id: next.id, attempt: next.attempts });

      try {
        const detail = await httpClient.post(`/patients/${next.patientId}/checkins`, next.payload);
        eventLog.log('draft:synced', { id: next.id });
        remove(next.id);
        // 成功后直接写入服务端回显的最新进度，并失效患者列表
        queryClient.setQueryData(`program:${next.patientId}`, detail);
        queryClient.invalidate('patients');
      } catch (err) {
        if (err instanceof ApiError && err.isNetwork) {
          // 网络仍不可用：回到 pending，等恢复事件，不再空转
          next.status = 'pending';
          next.lastError = err.message;
          upsert(next);
          eventLog.log('draft:wait-network', { id: next.id });
          break;
        }
        if (err instanceof ApiError && err.isConflict) {
          // 版本冲突：挂起，等待训练师在界面上比对差异后处理
          next.status = 'conflict';
          next.conflict = err.data?.conflict || null;
          next.lastError = err.message;
          upsert(next);
          eventLog.log('draft:conflict', { id: next.id });
          break;
        }
        // 其余错误（参数 400、404 等）：保留草稿并标记，交人工处理
        next.status = 'error';
        next.lastError = err.message;
        upsert(next);
        eventLog.log('draft:error', { id: next.id, message: err.message });
        break;
      }
    }
  } finally {
    processing = false;
  }
}

/** 冲突处理：以服务端当前版本为基准合并后重提 */
export function rebaseAndRetry(draftId) {
  const draft = readAll().find((d) => d.id === draftId);
  if (!draft || draft.status !== 'conflict' || !draft.conflict) return;
  draft.payload = { ...draft.payload, baseVersion: draft.conflict.currentVersion };
  draft.status = 'pending';
  draft.conflict = null;
  draft.lastError = null;
  upsert(draft);
  eventLog.log('draft:rebase', { id: draftId, newBase: draft.payload.baseVersion });
  void processQueue();
}

export function retryDraft(draftId) {
  const draft = readAll().find((d) => d.id === draftId);
  if (!draft) return;
  draft.status = 'pending';
  draft.lastError = null;
  upsert(draft);
  void processQueue();
}

export function discardDraft(draftId) {
  eventLog.log('draft:discard', { id: draftId });
  remove(draftId);
}

/* ---------------- 网络恢复触发器 ---------------- */
window.addEventListener('online', () => {
  eventLog.log('network:online', { source: 'window' });
  void processQueue();
});
window.addEventListener('offline', () => {
  eventLog.log('network:offline', { source: 'window' });
});
// 模拟开关在本页签关闭时，httpClient 会派发 app:online
window.addEventListener('app:online', () => {
  void processQueue();
});
// 模拟开关在另一个页签切换
window.addEventListener('storage', (e) => {
  if (e.key === SIM_KEY) void processQueue();
});

// 页面启动时若存在历史草稿且当前在线，自动补传
if (readAll().length > 0) {
  setTimeout(() => void processQueue(), 300);
}
