// 全局应用状态（Solid store）+ 动作 + 本地持久化
import { createStore } from 'solid-js/store';
import type { ConflictPair, Nozzle, PoolDef, PoolImportFile } from '../types';
import { NOZZLE_CATALOG } from '../data/catalog';
import { createSamplePool, createSeedNozzles } from '../data/sample';
import { clamp, ELEVATION_MAX, ELEVATION_MIN } from '../lib/arc';

const STORAGE_KEY = 'pool-nozzle-layout-v1';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'ok' | 'warn';
}

export interface AppState {
  pool: PoolDef;
  nozzles: Nozzle[];
  catalog: typeof NOZZLE_CATALOG;
  selectedIds: string[];
  primaryId: string | null;
  activeZoneId: string;
  boxSelectMode: boolean;
  interferenceEnabled: boolean;
  threshold: number;
  conflicts: ConflictPair[];
  exportOpen: boolean;
  savedAt: number | null;
  revision: number;
  toast: Toast | null;
}

interface PersistedShape {
  pool: PoolDef;
  nozzles: Nozzle[];
  savedAt: number;
}

function loadInitial(): Pick<AppState, 'pool' | 'nozzles' | 'savedAt' | 'activeZoneId'> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw) as PersistedShape;
      if (data && data.pool && Array.isArray(data.pool.profile) && Array.isArray(data.nozzles)) {
        const zoneId = data.pool.zones?.[0]?.id ?? 'Z2';
        return { pool: data.pool, nozzles: data.nozzles, savedAt: data.savedAt ?? null, activeZoneId: zoneId };
      }
    }
  } catch {
    // 本地缓存损坏时回退示例工程
  }
  return {
    pool: createSamplePool(),
    nozzles: createSeedNozzles(),
    savedAt: null,
    activeZoneId: 'Z2',
  };
}

const initial = loadInitial();

const [state, setState] = createStore<AppState>({
  pool: initial.pool,
  nozzles: initial.nozzles,
  catalog: NOZZLE_CATALOG,
  selectedIds: [],
  primaryId: null,
  activeZoneId: initial.activeZoneId,
  boxSelectMode: false,
  interferenceEnabled: false,
  threshold: 0.5,
  conflicts: [],
  exportOpen: false,
  savedAt: initial.savedAt,
  revision: 0,
  toast: null,
});

let toastTimer: number | undefined;
let toastSeq = 0;

function showToast(text: string, kind: Toast['kind'] = 'info') {
  toastSeq += 1;
  const id = toastSeq;
  setState('toast', { id, text, kind });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (state.toast?.id === id) setState('toast', null);
  }, 2800);
}

function bump() {
  setState('revision', (r) => r + 1);
}

function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function nextCode(nozzles: Nozzle[]): string {
  let max = 0;
  for (const n of nozzles) {
    const m = /^NZ-(\d+)$/.exec(n.code);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `NZ-${String(max + 1).padStart(3, '0')}`;
}

function persist() {
  const data: PersistedShape = { pool: state.pool, nozzles: state.nozzles, savedAt: Date.now() };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // 存储不可用时忽略（仍可导出文件）
  }
  setState('savedAt', data.savedAt);
}

export const actions = {
  showToast,

  /** 从目录拖入/点击添加喷头；坐标会被约束到当前编辑分区内 */
  addNozzle(modelId: string, x: number, z: number): Nozzle | null {
    const model = state.catalog.find((m) => m.id === modelId);
    if (!model) return null;
    const zone = state.pool.zones.find((zn) => zn.id === state.activeZoneId) ?? state.pool.zones[0];
    let nx = x;
    let nz = z;
    if (zone) {
      const m = 0.25;
      nx = clamp(x, zone.rect.minX + m, zone.rect.maxX - m);
      nz = clamp(z, zone.rect.minZ + m, zone.rect.maxZ - m);
    } else {
      nx = clamp(x, -state.pool.length / 2 + 0.3, state.pool.length / 2 - 0.3);
      nz = clamp(z, -state.pool.width / 2 + 0.3, state.pool.width / 2 - 0.3);
    }
    const nozzle: Nozzle = {
      id: uid(),
      code: nextCode(state.nozzles),
      modelId: model.id,
      zoneId: zone?.id ?? state.activeZoneId,
      x: Number(nx.toFixed(3)),
      z: Number(nz.toFixed(3)),
      heading: 0,
      elevation: model.defaultElevation,
    };
    setState('nozzles', (arr) => [...arr, nozzle]);
    setState('selectedIds', [nozzle.id]);
    setState('primaryId', nozzle.id);
    bump();
    showToast(`已添加 ${nozzle.code} ${model.name}（${zone?.name ?? ''}）`, 'ok');
    return nozzle;
  },

  patchNozzle(id: string, patch: Partial<Omit<Nozzle, 'id'>>) {
    setState('nozzles', (arr) => arr.map((n) => (n.id === id ? { ...n, ...patch } : n)));
    bump();
  },

  /** 指针点击选择；additive 时 Shift/Ctrl 多选 */
  pointerSelect(id: string, additive: boolean) {
    if (additive) {
      const exists = state.selectedIds.includes(id);
      const next = exists
        ? state.selectedIds.filter((s) => s !== id)
        : [...state.selectedIds, id];
      setState('selectedIds', next);
      setState('primaryId', exists ? state.primaryId : id);
    } else {
      setState('selectedIds', [id]);
      setState('primaryId', id);
    }
    bump();
  },

  setSelection(ids: string[]) {
    setState('selectedIds', ids);
    setState('primaryId', ids.length > 0 ? ids[0] : null);
    bump();
  },

  clearSelection() {
    if (state.selectedIds.length === 0 && state.primaryId === null) return;
    setState('selectedIds', []);
    setState('primaryId', null);
    bump();
  },

  removeNozzle(id: string) {
    setState('nozzles', (arr) => arr.filter((n) => n.id !== id));
    setState('selectedIds', (arr) => arr.filter((s) => s !== id));
    if (state.primaryId === id) setState('primaryId', null);
    bump();
    showToast('喷头已删除', 'info');
  },

  removeSelected() {
    const ids = new Set(state.selectedIds);
    if (ids.size === 0) return;
    setState('nozzles', (arr) => arr.filter((n) => !ids.has(n.id)));
    setState('selectedIds', []);
    setState('primaryId', null);
    bump();
    showToast(`已删除 ${ids.size} 支喷头`, 'info');
  },

  setActiveZone(id: string) {
    if (id === state.activeZoneId) return;
    setState('activeZoneId', id);
    setState('selectedIds', []);
    setState('primaryId', null);
    bump();
  },

  setBoxSelectMode(on: boolean) {
    setState('boxSelectMode', on);
    if (on) showToast('框选模式：在池底空白处拖拽拉出选框', 'info');
  },

  toggleInterference() {
    setState('interferenceEnabled', !state.interferenceEnabled);
    bump();
  },

  setThreshold(v: number) {
    setState('threshold', clamp(Number.isFinite(v) ? v : 0.5, 0.1, 3));
    bump();
  },

  /** 干涉结果（不触发 revision，避免检查 effect 循环） */
  setConflicts(pairs: ConflictPair[]) {
    setState('conflicts', pairs);
  },

  /** 批量调整选中喷头仰角（绝对统一值）；朝向保持不变 */
  batchSetElevation(value: number) {
    const ids = new Set(state.selectedIds);
    if (ids.size === 0) return;
    const elev = clamp(value, ELEVATION_MIN, ELEVATION_MAX);
    setState('nozzles', (arr) =>
      arr.map((n) => (ids.has(n.id) ? { ...n, elevation: Math.round(elev * 10) / 10 } : n)),
    );
    bump();
  },

  /** 批量微调仰角（相对增量）；朝向保持不变 */
  batchAdjustElevation(delta: number) {
    const ids = new Set(state.selectedIds);
    if (ids.size === 0) return;
    setState('nozzles', (arr) =>
      arr.map((n) =>
        ids.has(n.id)
          ? { ...n, elevation: Math.round(clamp(n.elevation + delta, ELEVATION_MIN, ELEVATION_MAX) * 10) / 10 }
          : n,
      ),
    );
    bump();
  },

  openExport() {
    setState('exportOpen', true);
  },
  closeExport() {
    setState('exportOpen', false);
  },

  /** 保存摆位到本地并打开坐标表 */
  saveLayout() {
    persist();
    setState('exportOpen', true);
    showToast('摆位已保存到本机，并生成安装坐标表', 'ok');
  },

  /** 仅持久化（不弹窗），供自动保存/快捷键用 */
  persistOnly() {
    persist();
    showToast('摆位已保存到本机', 'ok');
  },

  resetSample() {
    setState('pool', createSamplePool());
    setState('nozzles', createSeedNozzles());
    setState('activeZoneId', 'Z2');
    setState('selectedIds', []);
    setState('primaryId', null);
    setState('conflicts', []);
    bump();
    showToast('已载入示例水池与预置摆位', 'ok');
  },

  /** 导入水池剖面/管沟 JSON */
  importPool(data: PoolImportFile) {
    if (!data || !Array.isArray(data.profile) || data.profile.length < 2) {
      showToast('导入失败：JSON 中需要至少 2 个剖面点 profile', 'warn');
      return false;
    }
    const length = typeof data.length === 'number' ? data.length : 26;
    const width = typeof data.width === 'number' ? data.width : 18;
    const zones =
      Array.isArray(data.zones) && data.zones.length > 0
        ? data.zones
        : [
            {
              id: 'Z-ALL',
              name: '全池分区',
              waterType: '未分区',
              color: '#34d399',
              rect: { minX: -length / 2 + 0.5, maxX: length / 2 - 0.5, minZ: -width / 2 + 0.5, maxZ: width / 2 - 0.5 },
              note: '导入文件未提供分区，自动生成全池分区',
            },
          ];
    const pool: PoolDef = {
      id: `pool-${Date.now().toString(36)}`,
      name: data.name || '导入的水池',
      length,
      width,
      profile: [...data.profile].sort((a, b) => a.x - b.x),
      trenches: Array.isArray(data.trenches) ? data.trenches : [],
      zones,
    };
    setState('pool', pool);
    setState('nozzles', []);
    setState('activeZoneId', zones[0].id);
    setState('selectedIds', []);
    setState('primaryId', null);
    setState('conflicts', []);
    bump();
    showToast(`已导入「${pool.name}」：${pool.profile.length} 个剖面点、${pool.trenches.length} 条管沟、${zones.length} 个分区`, 'ok');
    return true;
  },
};

export { state, STORAGE_KEY };
