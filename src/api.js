/** 本地接口封装:开发态经 Vite 代理,生产态与服务同源 */

const BASE = '/api';

function currentUserId() {
  try {
    return JSON.parse(localStorage.getItem('yb_user') || 'null')?.id || '';
  } catch {
    return '';
  }
}

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const uid = currentUserId();
  if (uid) headers['x-user-id'] = uid;
  let res;
  try {
    res = await fetch(BASE + path, { ...options, headers });
  } catch (e) {
    throw new ApiError('无法连接本地接口服务,请确认 `npm run dev:server`(或 `npm start`)已启动', 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    throw new ApiError(`服务返回异常(HTTP ${res.status})`, res.status);
  }
  if (!res.ok || data.ok === false) {
    const err = new ApiError(data.message || `请求失败(HTTP ${res.status})`, res.status, data);
    err.data = data;
    throw err;
  }
  return data;
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data || null;
  }
}

export const api = {
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  me: () => request('/me'),
  meta: () => request('/meta'),
  entries: (params = {}) => {
    const q = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined),
    ).toString();
    return request(`/entries${q ? '?' + q : ''}`);
  },
  summary: () => request('/summary'),
  submissions: () => request('/submissions'),
  submissionDetail: (id) => request(`/submissions/${encodeURIComponent(id)}`),
  review: (id, decision, note) =>
    request(`/submissions/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),
  submit: (changes, resolutions) =>
    request('/submit', { method: 'POST', body: JSON.stringify({ changes, resolutions }) }),
  simulateOther: (entryIds) =>
    request('/demo/simulate-other', { method: 'POST', body: JSON.stringify({ entryIds }) }),
};
