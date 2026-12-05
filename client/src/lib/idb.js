/**
 * IndexedDB 本地缓存层 —— 巡更队列 / 离线下发箱 / KV 缓存。
 * 数据库带版本号 DB_VERSION；升级时在 onupgradeneeded 中迁移。
 */
const DB_NAME = 'camp-patrol-cache';
export const DB_VERSION = 1;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('queue')) {
        // 打卡队列：keyPath = clientId（客户端生成的全局唯一 ID，用于幂等同步）
        const q = db.createObjectStore('queue', { keyPath: 'clientId' });
        q.createIndex('status', 'status', { unique: false });
        q.createIndex('pointId', 'pointId', { unique: false });
        q.createIndex('shiftId', 'shiftId', { unique: false });
        q.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        // 报警/交接等写操作的离线发件箱
        const o = db.createObjectStore('outbox', { keyPath: 'id' });
        o.createIndex('kind', 'kind', { unique: false });
        o.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' }); // 班次快照、监控缓存等
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
  });
  return dbPromise;
}

function requestAsPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    const maybeReq = fn(store);
    if (maybeReq && typeof maybeReq.onsuccess !== 'undefined') {
      maybeReq.onsuccess = () => { result = maybeReq.result; };
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error('IDB 事务失败'));
    tx.onabort = () => reject(tx.error || new Error('IDB 事务中止'));
  });
}

export const idb = {
  put(store, value) { return withStore(store, 'readwrite', (s) => s.put(value)); },
  get(store, key) { return withStore(store, 'readonly', (s) => s.get(key)); },
  del(store, key) { return withStore(store, 'readwrite', (s) => s.delete(key)); },
  all(store) { return withStore(store, 'readonly', (s) => s.getAll()); },
  clear(store) { return withStore(store, 'readwrite', (s) => s.clear()); },
  async kvGet(key) {
    const row = await withStore('kv', 'readonly', (s) => s.get(key));
    return row ? row.value : undefined;
  },
  kvSet(key, value) { return withStore('kv', 'readwrite', (s) => s.put({ key, value })); },
};

/** 队列变更总线：所有写入/同步状态变化后 emit，UI hook 订阅刷新 */
const listeners = new Set();
export const queueBus = {
  emit() { listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
