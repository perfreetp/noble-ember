/**
 * 会话（登录态）存储与跨页签同步。
 *
 * - 持久化在 localStorage，刷新页面不丢登录；
 * - BroadcastChannel 主动广播 + storage 事件兜底，保证两个页签中
 *   一个退出登录 / 切换账号时，另一个页签立刻收到变更并跳转登录页；
 * - 本模块是叶子模块，不依赖 httpClient，避免循环依赖。
 */
const STORAGE_KEY = 'rehab.session.v1';
const CHANNEL_NAME = 'rehab-session-v1';

const listeners = new Set();
let channel = null;
try {
  channel = new BroadcastChannel(CHANNEL_NAME);
} catch {
  channel = null; // 老浏览器降级为 storage 事件
}

function read() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function write(session) {
  if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  else localStorage.removeItem(STORAGE_KEY);
}

function emit(reason, snapshot) {
  const evt = {
    reason,
    authenticated: Boolean(snapshot?.tokens?.accessToken),
    user: snapshot?.user || null,
  };
  listeners.forEach((fn) => fn(evt));
}

// 跨页签：BroadcastChannel（主通道）
if (channel) {
  channel.onmessage = (e) => {
    if (e.data?.kind === 'session-changed') {
      emit(e.data.reason, read());
    }
  };
}

// 跨页签兜底：其他文档修改 localStorage 时本页签触发 storage 事件
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY) {
    emit(e.newValue ? 'external-update' : 'external-clear', read());
  }
});

export const session = {
  isAuthenticated() {
    const s = read();
    return Boolean(s?.tokens?.accessToken && s?.tokens?.refreshToken);
  },
  getUser() {
    return read()?.user || null;
  },
  getAccessToken() {
    return read()?.tokens?.accessToken || null;
  },
  getRefreshToken() {
    return read()?.tokens?.refreshToken || null;
  },
  /** 登录成功：落盘并广播（同账号登录 reason=login，切换账号 reason=switch） */
  setSession(data) {
    const prev = read();
    const reason = prev && prev.user?.id !== data.user?.id ? 'switch' : 'login';
    write(data);
    channel?.postMessage({ kind: 'session-changed', reason });
    emit(reason, data);
    return reason;
  },
  /** 令牌旋转：只换 tokens，不改变登录态，不打扰 UI */
  setTokens(tokens) {
    const s = read();
    if (!s) return;
    s.tokens = tokens;
    write(s);
  },
  /** 退出 / 刷新失败：清盘并广播，其他页签立即跟随 */
  clearSession(reason = 'logout') {
    write(null);
    channel?.postMessage({ kind: 'session-changed', reason });
    emit(reason, null);
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
