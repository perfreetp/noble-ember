/**
 * 数据查询层（与请求层配合）。
 *
 * - 同一份疗程进度被同页多个组件同时请求时，按 queryKey 合并成一次网络请求（在途单飞）；
 * - 成功结果进入缓存，按 staleTime 判定新鲜度：
 *   · 新鲜（未过失效时间）直接返回缓存，不发请求；
 *   · 过期则后台重取，挂载场景先用旧数据渲染（stale-while-revalidate）；
 * - 提交成功后调用 invalidateQueries 主动失效，下一次读取即重取；
 * - 网络错误不污染缓存，离线恢复后可自动重试。
 */
import { useEffect, useRef, useState } from 'react';
import { eventLog } from './events';

// 默认失效时间 30s；演示面板可随时调整
const DEFAULT_STALE_MS = 30 * 1000;

const entries = new Map();       // key -> { data, error, updatedAt, staleMs }
const inflight = new Map();     // key -> Promise（在途合并）
const subscribers = new Map();  // key -> Set<listener>
let querySeq = 0;

function notify(key, reason = 'update') {
  const set = subscribers.get(key);
  if (set) set.forEach((fn) => fn(entries.get(key), reason));
}

function subscribe(key, fn) {
  if (!subscribers.has(key)) subscribers.set(key, new Set());
  subscribers.get(key).add(fn);
  return () => subscribers.get(key)?.delete(fn);
}

function getEntry(key) {
  return entries.get(key);
}

function isFresh(entry) {
  if (!entry || entry.data === undefined) return false;
  const staleMs = entry.staleMs ?? DEFAULT_STALE_MS;
  return Date.now() - entry.updatedAt < staleMs;
}

/**
 * 读取查询：
 * @param {object}   opts
 * @param {string}   opts.key       缓存键（同 key 合并）
 * @param {Function} opts.fetcher   返回 Promise 的取数函数
 * @param {number}   opts.staleMs   失效时间
 * @param {boolean}  opts.force     强制走网络（失效重取/手动刷新）
 */
async function fetchQuery({ key, fetcher, staleMs = DEFAULT_STALE_MS, force = false }) {
  const entry = getEntry(key);
  if (!force && entry && isFresh(entry)) {
    eventLog.log('query:cache-hit', { key, ageMs: Date.now() - entry.updatedAt });
    return entry.data;
  }

  // 同 key 在途：多个组件同时请求时合并成一次
  if (inflight.has(key)) {
    eventLog.log('query:dedup', { key });
    return inflight.get(key);
  }

  const qid = ++querySeq;
  eventLog.log('query:fetch', { qid, key });
  const promise = (async () => {
    try {
      const data = await fetcher();
      entries.set(key, { data, error: null, updatedAt: Date.now(), staleMs });
      eventLog.log('query:cached', { qid, key });
      notify(key);
      return data;
    } catch (error) {
      // 保留旧缓存，只记录错误；不把失败结果写进 data
      const prev = entries.get(key);
      entries.set(key, {
        data: prev?.data,
        error,
        updatedAt: prev?.updatedAt ?? 0,
        staleMs,
      });
      eventLog.log('query:error', { qid, key, message: error.message });
      notify(key);
      throw error;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}

function setQueryData(key, data) {
  const prev = entries.get(key);
  entries.set(key, {
    data,
    error: null,
    updatedAt: Date.now(),
    staleMs: prev?.staleMs ?? DEFAULT_STALE_MS,
  });
  inflight.delete(key);
  eventLog.log('query:set-data', { key });
  notify(key);
}

function invalidate(keyPrefix) {
  let count = 0;
  for (const [key, entry] of entries) {
    if (key === keyPrefix || key.startsWith(`${keyPrefix}:`) || keyPrefix === '*') {
      count += 1;
      // 标记为已过期：未挂载的查询下次挂载会强制重取
      entry.updatedAt = 0;
      eventLog.log('query:invalidate', { key });
      // 已挂载的订阅者收到 invalidate 后会自行后台重取（见 useQuery）
      notify(key, 'invalidate');
    }
  }
  return count;
}

function setStaleTime(keyPrefix, staleMs) {
  for (const [key, entry] of entries) {
    if (key === keyPrefix || key.startsWith(`${keyPrefix}:`) || keyPrefix === '*') {
      entry.staleMs = staleMs;
    }
  }
}

function clearAll() {
  entries.clear();
  inflight.clear();
  eventLog.log('query:clear-all', {});
}

/**
 * React Hook：
 * - 挂载即读；有缓存先用缓存渲染，过期则后台重取；
 * - 同 key 的多个组件实例共享同一次请求与同一份缓存；
 * - refetch 强制重取；mutate 可做乐观/本地更新。
 */
export function useQuery(key, fetcher, options = {}) {
  const { staleMs = DEFAULT_STALE_MS, enabled = true } = options;
  const [state, setState] = useState(() => {
    const e = getEntry(key);
    return {
      data: e?.data,
      error: e?.error || null,
      loading: enabled && !(e && isFresh(e)),
      fetching: false,
    };
  });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const mountedSeq = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;

    const entry0 = getEntry(key);
    const run = async (force) => {
      const mySeq = ++mountedSeq.current;
      setState((s) => ({ ...s, error: null, fetching: true, loading: !entry0?.data && !force ? true : s.loading }));
      try {
        const data = await fetchQuery({
          key,
          staleMs,
          force,
          fetcher: (...args) => fetcherRef.current(...args),
        });
        if (!cancelled && mySeq === mountedSeq.current) {
          setState({ data, error: null, loading: false, fetching: false });
        }
      } catch (error) {
        if (!cancelled && mySeq === mountedSeq.current) {
          setState((s) => ({
            data: s.data ?? getEntry(key)?.data,
            error,
            loading: false,
            fetching: false,
          }));
        }
      }
    };

    const unsub = subscribe(key, (entry, reason) => {
      if (cancelled) return;
      setState((s) => ({
        ...s,
        data: entry?.data,
        error: entry?.error || null,
        loading: false,
        fetching: inflight.has(key),
      }));
      // 失效通知：后台重取；若已有在途请求，fetchQuery 会自动合并，不会重复发请求
      if (reason === 'invalidate' && !inflight.has(key)) {
        void run(true);
      }
    });

    if (entry0 && isFresh(entry0)) {
      setState({ data: entry0.data, error: null, loading: false, fetching: false });
    } else if (entry0?.data) {
      // 有过期缓存：先回显旧数据，再后台重取
      setState({ data: entry0.data, error: null, loading: false, fetching: true });
      void run(true);
    } else {
      void run(false);
    }
    return () => {
      cancelled = true;
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, staleMs]);

  const refetch = () => fetchQuery({
    key,
    staleMs,
    force: true,
    fetcher: (...args) => fetcherRef.current(...args),
  });

  return { ...state, refetch };
}

export const queryClient = {
  fetchQuery,
  setQueryData,
  invalidate,
  setStaleTime,
  clearAll,
  getEntry,
  isFresh,
  DEFAULT_STALE_MS,
};
