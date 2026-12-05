import { useEffect, useState } from 'react';
import { idb, queueBus } from './idb.js';

/** 订阅 IndexedDB 队列（所有变更经 queueBus 触发重载） */
export function useQueue() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const all = await idb.all('queue');
      if (alive) setItems(all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
    };
    load();
    const off = queueBus.subscribe(load);
    return () => { alive = false; off(); };
  }, []);
  return items;
}

/** 订阅离线发件箱条数 */
export function useOutbox() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const all = await idb.all('outbox');
      if (alive) setItems(all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
    };
    load();
    const off = queueBus.subscribe(load);
    return () => { alive = false; off(); };
  }, []);
  return items;
}

/** 每 30 秒刷新一次的当前时间（驱动漏打/到期状态） */
export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
