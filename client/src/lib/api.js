/**
 * 接口客户端：生产环境与页面同源（Node 托管 client/dist）；
 * 开发环境由 Vite 把 /api 代理到 127.0.0.1:8080。
 * 登录态 token 持久化在 localStorage（zustand persist 管理），
 * 这里直接读同一份持久化数据，避免模块循环依赖。
 */
const AUTH_KEY = 'patrol-auth-v1';

export function getToken() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    return JSON.parse(raw)?.state?.token || null;
  } catch {
    return null;
  }
}

async function request(path, options = {}) {
  const token = getToken();
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) {
    const err = new Error(data?.error || `请求失败 HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  version: () => request('/api/version'),
  users: () => request('/api/users'),
  login: (userId, code) => request('/api/auth/login', { method: 'POST', body: JSON.stringify({ userId, code }) }),
  currentShift: () => request('/api/shift/current'),
  syncCheckins: (records) => request('/api/sync/checkins', { method: 'POST', body: JSON.stringify({ records }) }),
  conflicts: (status = 'open') => request(`/api/conflicts?status=${status}`),
  resolveConflict: (id, decision) => request(`/api/conflicts/${id}/resolve`, { method: 'POST', body: JSON.stringify({ decision }) }),
  monitor: (shiftId = 'current') => request(`/api/monitor?shiftId=${shiftId}`),
  alarms: () => request('/api/alarms'),
  createAlarm: (body) => request('/api/alarms', { method: 'POST', body: JSON.stringify(body) }),
  alarmAction: (id, body) => request(`/api/alarms/${id}/action`, { method: 'POST', body: JSON.stringify(body) }),
  handovers: (shiftId) => request(`/api/handovers${shiftId ? `?shiftId=${encodeURIComponent(shiftId)}` : ''}`),
  createHandover: (body) => request('/api/handovers', { method: 'POST', body: JSON.stringify(body) }),
};
