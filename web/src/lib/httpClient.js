/**
 * 请求层（系统重点）。
 *
 * 职责：
 * 1. 统一注入 Bearer access token、解析 JSON、归一化错误（ApiError）；
 * 2. access token 过期（401 TOKEN_EXPIRED）时：
 *    - 同时发出的多个请求不会各自刷新，而是全部进入 FIFO 等待队列；
 *    - 刷新令牌请求全局单飞（single-flight）；
 *    - 刷新成功后按入队原顺序“串行重放”，保证服务端观测到的顺序与发起顺序一致；
 *    - 刷新失败（含刷新令牌被旋转作废 / 已退出）则清空会话，队列统一拒绝，路由层跳登录；
 * 3. 网络错误归一化为 NETWORK_ERROR，供离线草稿队列与缓存层区分处理；
 * 4. 内置离线/过期模拟开关，便于在界面上直接演示排队重放与草稿同步。
 */
import { session } from './session';
import { eventLog } from './events';

const BASE = globalThis.__API_BASE__ || '/api';

export class ApiError extends Error {
  constructor(status, code, message, data = null) {
    super(message || '请求失败');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
  get isNetwork() {
    return this.code === 'NETWORK_ERROR';
  }
  get isConflict() {
    return this.status === 409;
  }
  get isAuthFailure() {
    return this.status === 401;
  }
}

/* ---------------- 模拟开关（持久化，方便两个页签一致演示） ---------------- */
const SIM_KEY = 'rehab.sim.v1';
function readSim() {
  try { return JSON.parse(localStorage.getItem(SIM_KEY)) || {}; } catch { return {}; }
}
export const networkSim = {
  isOffline() {
    return Boolean(readSim().offline);
  },
  setOffline(offline) {
    const cur = readSim();
    cur.offline = offline;
    localStorage.setItem(SIM_KEY, JSON.stringify(cur));
    eventLog.log(offline ? 'sim:offline' : 'sim:online', {});
    if (!offline) window.dispatchEvent(new Event('app:online'));
  },
  /** 仅抹掉本地 access token（refresh token 保留），下一个请求立即走 401→刷新→排队重放 */
  expireAccessToken() {
    const s = JSON.parse(localStorage.getItem('rehab.session.v1') || 'null');
    if (!s) return;
    delete s.tokens.accessToken;
    localStorage.setItem('rehab.session.v1', JSON.stringify(s));
    eventLog.log('sim:token-expired', {});
  },
};

/* ---------------- 刷新单飞 + FIFO 队列 ---------------- */
let refreshing = null;          // 进行中的刷新 Promise（单飞）
const waitQueue = [];           // 等待刷新结果的请求，按到达顺序排列
let reqSeq = 0;

function rawFetch(config) {
  const { url, method = 'GET', body, auth = true, signal } = config;
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = session.getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  // 模拟离线：在 fetch 之前直接按网络错误处理（真实断网时 fetch 同样 reject）
  if (networkSim.isOffline()) {
    eventLog.log('request:network-blocked', { url });
    return Promise.reject(new ApiError(0, 'NETWORK_ERROR', '当前处于离线状态（模拟）'));
  }

  return fetch(BASE + url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  }).then(
    async (res) => {
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      throw new ApiError(res.status, data.code || 'UNKNOWN', data.message || `请求失败(${res.status})`, data);
    },
    (err) => {
      // 真实断网 / DNS 失败 / 超时 / 被 abort 之外的网络层异常
      if (err.name === 'AbortError') throw err;
      eventLog.log('request:network-error', { url, message: err.message });
      throw new ApiError(0, 'NETWORK_ERROR', '网络连接失败，请检查网络后重试', { cause: err });
    }
  );
}

/** 启动（或复用）一次刷新，并在结束后负责排空队列 */
function startRefresh() {
  if (refreshing) return refreshing;

  const refreshToken = session.getRefreshToken();
  if (!refreshToken) {
    const err = new ApiError(401, 'NO_SESSION', '登录状态缺失，请重新登录');
    drainAsFailed(err);
    return Promise.reject(err);
  }

  eventLog.log('refresh:start', { queued: waitQueue.length });
  const promise = (async () => {
    try {
      const data = await rawFetch({
        url: '/auth/refresh', method: 'POST', auth: false,
        body: { refreshToken },
      });
      // 旋转成功：静默落盘新令牌对，不触发会话广播
      session.setTokens(data.tokens);
      eventLog.log('refresh:success', { newAccessPrefix: data.tokens.accessToken.slice(0, 18) });
      await drainAsReplayed();
    } catch (err) {
      eventLog.log('refresh:failed', { message: err.message });
      // 刷新失败 = 会话不可恢复：统一清登录态，所有排队请求一起拒绝
      session.clearSession('refresh-failed');
      const authErr = new ApiError(401, 'SESSION_EXPIRED', '登录已失效，请重新登录');
      drainAsFailed(authErr);
      throw authErr;
    } finally {
      refreshing = null;
    }
  })();
  // 单飞 Promise 可能没有调用方（失败时调用方都在队列里），挂静默 handler 防止 unhandledRejection；
  // 错误仍会在 waitForRefresh 的 item.reject 中传给各请求
  promise.catch(() => {});
  refreshing = promise;
  return refreshing;
}

/** 刷新成功：严格按入队顺序串行重放（后一个请求等前一个落地后才发出） */
async function drainAsReplayed() {
  const queued = waitQueue.splice(0, waitQueue.length);
  for (let i = 0; i < queued.length; i += 1) {
    const item = queued[i];
    eventLog.log('queue:replay', { order: i + 1, total: queued.length, url: item.config.url, reqId: item.reqId });
    try {
      const result = await doRequest(item.config);
      item.resolve(result);
    } catch (err) {
      item.reject(err);
    }
  }
}

function drainAsFailed(err) {
  const queued = waitQueue.splice(0, waitQueue.length);
  eventLog.log('queue:reject-all', { count: queued.length });
  queued.forEach((item) => item.reject(err));
}

/** 收到 401 后的请求在这里“卡住”，直到刷新流程结束 */
function waitForRefresh(config) {
  return new Promise((resolve, reject) => {
    const reqId = config.reqId;
    waitQueue.push({ config, resolve, reject });
    eventLog.log('queue:enqueue', { reqId, url: config.url, queueLength: waitQueue.length });
    if (!refreshing) startRefresh();
  });
}

async function doRequest(config) {
  const reqId = config.reqId ?? ++reqSeq;
  const labeled = { ...config, reqId };
  eventLog.log('request:send', { reqId, url: config.url, method: config.method || 'GET' });
  let result;
  try {
    result = await rawFetch(labeled);
  } catch (err) {
    if (err instanceof ApiError && err.isAuthFailure && err.code === 'TOKEN_EXPIRED' && config.auth !== false) {
      if (config._replayed) {
        // 重放后仍然 401，不再入队，防止死循环
        eventLog.log('request:auth-giveup', { reqId, url: config.url });
        throw err;
      }
      eventLog.log('request:token-expired', { reqId, url: config.url });
      return waitForRefresh({ ...labeled, _replayed: true });
    }
    throw err;
  }
  eventLog.log('request:done', { reqId, url: config.url });
  return result;
}

export const httpClient = {
  request(config) {
    return doRequest(config);
  },
  get(url, config = {}) {
    return doRequest({ ...config, url, method: 'GET' });
  },
  post(url, body, config = {}) {
    return doRequest({ ...config, url, method: 'POST', body });
  },
  /** 当前排队长度（调试面板用） */
  queueLength() {
    return waitQueue.length;
  },
  isRefreshing() {
    return Boolean(refreshing);
  },
};
