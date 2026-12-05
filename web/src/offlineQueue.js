// 离线打卡队列:先进 localStorage,恢复网络后按打卡时间顺序补传
// 每条记录三态:queued(排队)/ uploading(上传中)/ synced(已同步)
// 去重:每条打卡在创建时生成客户端唯一编号 clientId,服务端按 clientId 幂等,
//       同一次打卡无论补传多少次都不会产生第二条。
import { api, isOnline } from './api';

const KEY = 'patrol.checkinQueue';

export function loadQueue() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function saveQueue(q) {
  try { localStorage.setItem(KEY, JSON.stringify(q)); } catch {}
  window.dispatchEvent(new Event('patrol:queuechange'));
}
function updateItem(clientId, patch) {
  const q = loadQueue().map((it) => (it.clientId === clientId ? { ...it, ...patch } : it));
  saveQueue(q);
}

export function enqueueCheckin({ pointId, pointName, ranger, time, note }) {
  const item = {
    clientId: (crypto.randomUUID ? crypto.randomUUID() : `ck-${Date.now()}-${Math.random().toString(36).slice(2)}`),
    pointId, pointName, ranger, time, note,
    status: 'queued',
    createdAt: new Date().toISOString(),
  };
  saveQueue([...loadQueue(), item]);
  return item;
}

let syncing = false;

// 按打卡时间(time)升序逐条补传;断网 8 小时后再恢复,顺序仍由 time 保证
export async function syncQueue() {
  if (syncing || !isOnline()) return;
  syncing = true;
  try {
    for (;;) {
      const pending = loadQueue()
        .filter((it) => it.status === 'queued')
        .sort((a, b) => new Date(a.time) - new Date(b.time));
      if (pending.length === 0) break;
      const item = pending[0];
      updateItem(item.clientId, { status: 'uploading' });
      try {
        const { record, duplicate } = await api.postCheckin({
          clientId: item.clientId,
          pointId: item.pointId,
          ranger: item.ranger,
          time: item.time,
          note: item.note,
        });
        updateItem(item.clientId, { status: 'synced', serverId: record.id, duplicate: !!duplicate });
      } catch (e) {
        updateItem(item.clientId, { status: 'queued' });
        break; // 网络仍不通,停止本轮,待下次触发
      }
    }
  } finally {
    syncing = false;
  }
}

// 网络恢复 / 手动触发时启动补传
export function startQueueSyncListener() {
  const kick = () => { syncQueue(); };
  window.addEventListener('online', kick);
  window.addEventListener('patrol:netchange', kick);
  return () => {
    window.removeEventListener('online', kick);
    window.removeEventListener('patrol:netchange', kick);
  };
}
