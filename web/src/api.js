// API 封装:支持“模拟断网”开关,断网时请求直接失败,打卡进入本地队列
const OFFLINE_KEY = 'patrol.forceOffline';

export function isForceOffline() {
  try { return localStorage.getItem(OFFLINE_KEY) === '1'; } catch { return false; }
}
export function setForceOffline(v) {
  try { localStorage.setItem(OFFLINE_KEY, v ? '1' : '0'); } catch {}
  window.dispatchEvent(new Event('patrol:netchange'));
}
export function isOnline() {
  return !isForceOffline() && navigator.onLine !== false;
}

async function request(path, options = {}) {
  if (!isOnline()) {
    const err = new Error('当前离线');
    err.code = 'OFFLINE';
    throw err;
  }
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.message || `请求失败(${res.status})`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export const api = {
  overview: () => request('/api/overview'),
  hazards: (params) => request('/api/hazards?' + new URLSearchParams(params)),
  hazard: (id) => request(`/api/hazards/${id}`),
  updateHazard: (id, baseVersion, changes) =>
    request(`/api/hazards/${id}`, { method: 'PUT', body: JSON.stringify({ baseVersion, changes }) }),
  points: () => request('/api/points'),
  checkins: () => request('/api/checkins'),
  postCheckin: (payload) =>
    request('/api/checkins', { method: 'POST', body: JSON.stringify(payload) }),
};
