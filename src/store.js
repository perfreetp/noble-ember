/**
 * 全局前端状态:登录用户、清单数据、本地暂存(staged)、粘贴/编辑校验问题。
 * 暂存按用户持久化到 localStorage,刷新页面不丢;提交成功后清除对应行。
 */
import { reactive, computed } from 'vue';
import { api, ApiError } from './api.js';
import { validateValue } from '../shared/fields.js';

const USER_KEY = 'yb_user';
const stagedKey = (uid) => `yb_staged_${uid}`;

export const store = reactive({
  user: null,
  booted: false,
  entries: [],
  sections: [],
  loadingEntries: false,
  entriesError: '',
  /** key = `${entryId}:${field}` -> { entryId, field, value, baseVersion, baseValue } */
  staged: {},
  /** key -> 原因(单元格标红) */
  issues: {},
  submitting: false,
  conflictDialogVisible: false,
  conflicts: [],
  stagedDrawerVisible: false,
});

/* ---------------- 派生 ---------------- */

export const stagedRowCount = computed(() => new Set(Object.keys(store.staged).map((k) => k.split(':')[0])).size);
export const stagedChangeCount = computed(() => Object.keys(store.staged).length);

export const stagedGroups = computed(() => {
  const map = new Map();
  for (const item of Object.values(store.staged)) {
    if (!map.has(item.entryId)) {
      const row = store.entries.find((e) => e.id === item.entryId);
      map.set(item.entryId, { entryId: item.entryId, name: row?.name || `#${item.entryId}`, items: [] });
    }
    map.get(item.entryId).items.push(item);
  }
  return [...map.values()].sort((a, b) => a.entryId - b.entryId);
});

export function cellKey(entryId, field) {
  return `${entryId}:${field}`;
}

/** 网格单元格应显示的值:有暂存显示暂存值(本人改动),否则服务器值 */
export function displayValue(row, field) {
  const s = store.staged[cellKey(row.id, field)];
  return s ? s.value : row[field];
}

export function issueOf(entryId, field) {
  return store.issues[cellKey(entryId, field)] || '';
}

/* ---------------- 会话 ---------------- */

export function restoreUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (raw) store.user = JSON.parse(raw);
  } catch {
    store.user = null;
  }
  store.booted = true;
}

function persistUser() {
  if (store.user) localStorage.setItem(USER_KEY, JSON.stringify(store.user));
  else localStorage.removeItem(USER_KEY);
}

function loadStaged() {
  if (!store.user) return;
  try {
    const raw = localStorage.getItem(stagedKey(store.user.id));
    store.staged = raw ? JSON.parse(raw) : {};
  } catch {
    store.staged = {};
  }
}

function persistStaged() {
  if (!store.user) return;
  try {
    localStorage.setItem(stagedKey(store.user.id), JSON.stringify(store.staged));
  } catch {
    /* 存储空间不足等情况忽略,内存暂存仍有效 */
  }
}

export async function login(username, password) {
  const data = await api.login(username, password);
  store.user = data.user;
  persistUser();
  loadStaged();
  await Promise.all([loadMeta(), loadEntries()]);
  return data.user;
}

export function logout() {
  store.user = null;
  store.entries = [];
  store.staged = {};
  store.issues = {};
  store.conflicts = [];
  store.conflictDialogVisible = false;
  store.stagedDrawerVisible = false;
  persistUser();
  try {
    localStorage.removeItem('yb_paste_report');
  } catch {
    /* ignore */
  }
}

export async function loadMeta() {
  try {
    const data = await api.meta();
    store.sections = data.sections || [];
  } catch (e) {
    // 元数据失败不阻断,栏目筛选可退化为从数据聚合
    store.sections = [];
  }
}

export async function loadEntries() {
  store.loadingEntries = true;
  store.entriesError = '';
  try {
    const data = await api.entries();
    store.entries = data.entries;
  } catch (e) {
    store.entriesError = e.message || '清单加载失败';
  } finally {
    store.loadingEntries = false;
  }
}

/* ---------------- 暂存与校验 ---------------- */

/**
 * 暂存一个单元格改动。
 * @returns {{ok:true}|{ok:false,reason:string}}
 */
export function stageCell(row, field, raw) {
  const result = validateValue(field, raw);
  const key = cellKey(row.id, field);
  if (!result.ok) {
    store.issues[key] = result.reason;
    return { ok: false, reason: result.reason };
  }
  const value = result.value;
  const existing = store.staged[key];
  const baseValue = existing ? existing.baseValue : row[field];
  const baseVersion = existing ? existing.baseVersion : row.version;

  // 改回原值 => 取消该格暂存
  if (Number(value) === Number(baseValue)) {
    delete store.staged[key];
  } else {
    store.staged[key] = { entryId: row.id, field, value, baseVersion, baseValue };
  }
  delete store.issues[key];
  persistStaged();
  return { ok: true, value };
}

export function setIssue(entryId, field, reason) {
  store.issues[cellKey(entryId, field)] = reason;
}

export function clearIssue(entryId, field) {
  delete store.issues[cellKey(entryId, field)];
}

export function clearAllIssues() {
  store.issues = {};
}

export function revertKey(key) {
  delete store.staged[key];
  persistStaged();
}

export function revertEntry(entryId) {
  const prefix = `${entryId}:`;
  for (const k of Object.keys(store.staged)) if (k.startsWith(prefix)) delete store.staged[k];
  persistStaged();
}

export function clearAllStaged() {
  store.staged = {};
  persistStaged();
}

/** 构造提交载荷(所有暂存项) */
export function buildChanges(skipEntryIds = new Set()) {
  return Object.values(store.staged)
    .filter((s) => !skipEntryIds.has(s.entryId))
    .map((s) => ({
      entryId: s.entryId,
      field: s.field,
      value: s.value,
      baseVersion: s.baseVersion,
      baseValue: s.baseValue,
    }));
}

/**
 * 提交。
 * @returns {Promise<{kind:'ok',data:object}|{kind:'conflict',conflicts:array}>}
 */
export async function submitChanges(resolutions = {}, skipEntryIds = new Set()) {
  const changes = buildChanges(skipEntryIds);
  if (changes.length === 0) return { kind: 'empty' };
  store.submitting = true;
  try {
    const data = await api.submit(changes, resolutions);
    // 成功:清除本次提交涉及行的暂存与问题
    const submittedIds = new Set(changes.map((c) => c.entryId));
    for (const key of Object.keys(store.staged)) {
      const id = Number(key.split(':')[0]);
      if (submittedIds.has(id)) delete store.staged[key];
    }
    for (const key of Object.keys(store.issues)) {
      const id = Number(key.split(':')[0]);
      if (submittedIds.has(id)) delete store.issues[key];
    }
    persistStaged();
    await loadEntries();
    return { kind: 'ok', data };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.data?.code === 'CONFLICT') {
      store.conflicts = e.data.conflicts || [];
      store.conflictDialogVisible = true;
      return { kind: 'conflict', conflicts: store.conflicts };
    }
    throw e;
  } finally {
    store.submitting = false;
  }
}

/** 演示:模拟其他校样员修改指定行(服务端真实写入并推进版本) */
export async function simulateOtherEdits(entryIds) {
  const data = await api.simulateOther(entryIds);
  await loadEntries();
  return data.edited;
}
