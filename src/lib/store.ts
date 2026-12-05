// 全局 Svelte store：工程状态、选中、视图页、放置模式、仿真结果、Toast、相机请求
import { writable, derived, get } from 'svelte/store';
import type { Lamp, ProjectState, SimResult, SurfaceHit, ToastMsg } from './types';
import { buildSeedProject, createLampFromModel, CATALOG_MAP } from './catalog';
import { simulate } from './simulation';
import { HEIGHT_MIN, HEIGHT_MAX } from './geometry';

const STORAGE_KEY = 'bridge-light-planner-v1';

function loadProject(): ProjectState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as ProjectState;
      if (p && Array.isArray(p.lamps) && typeof p.name === 'string') {
        return { ...p, rev: p.rev ?? 1 };
      }
    }
  } catch {
    /* ignore */
  }
  return buildSeedProject();
}

export const project = writable<ProjectState>(loadProject());
export const selectedId = writable<string | null>(null);
export const viewTab = writable<'edit' | 'overall'>('edit');
/** 非 null 表示当前处于「从目录选了灯、等待在画面表面点击放置」模式，值为 modelId */
export const placementModelId = writable<string | null>(null);
export const heatVisible = writable(true);
export const glareVisible = writable(true);
export const labelsVisible = writable(true);
export const bridgeGhost = writable(false);
export const simResult = writable<SimResult | null>(null);
export const toasts = writable<ToastMsg[]>([]);
export const cameraRequest = writable<{ preset: 'perspective' | 'top' | 'side'; n: number } | null>(null);
export const focusRequest = writable<{ x: number; z: number; n: number } | null>(null);
/** 引擎拖拽进行中（用于 UI 屏蔽等） */
export const dragging = writable(false);

let toastSeq = 1;
export function pushToast(kind: ToastMsg['kind'], text: string, ttl = 3400): void {
  const id = toastSeq++;
  toasts.update((list) => [...list.slice(-4), { id, kind, text }]);
  window.setTimeout(() => {
    toasts.update((list) => list.filter((t) => t.id !== id));
  }, ttl);
}

// ---------- 持久化（防抖） ----------
let persistTimer: number | undefined;
project.subscribe((p) => {
  if (persistTimer) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      /* storage full / unavailable */
    }
  }, 500);
});

// ---------- 仿真调度：rAF 合并，拖拽时每帧最多一次 ----------
let simQueued = false;
let simRunning = false;
function runSim(): void {
  const p = get(project);
  const t0 = performance.now();
  const res = simulate(p);
  simResult.set(res);
  const dt = performance.now() - t0;
  if (dt > 120) {
    // 长时间计算时给出提示（不阻塞 UI 线程模型，仅记录）
    console.debug(`[sim] ${p.lamps.length} lamps, ${res.grid.nx}x${res.grid.nz} grid, ${dt.toFixed(0)}ms`);
  }
  simRunning = false;
  if (simQueued) {
    simQueued = false;
    scheduleSim();
  }
}

export function scheduleSim(): void {
  if (simRunning) {
    simQueued = true;
    return;
  }
  if (typeof requestAnimationFrame === 'undefined') {
    runSim();
    return;
  }
  simRunning = true;
  requestAnimationFrame(() => {
    runSim();
  });
}

// 工程变化即调度仿真
project.subscribe(() => scheduleSim());

// 首次立即计算一次
scheduleSim();

// ---------- 工程动作 ----------
function commit(mutate: (p: ProjectState) => ProjectState): void {
  project.update((p) => {
    const next = mutate(p);
    return { ...next, rev: next.rev + 1 };
  });
}

export function selectLamp(id: string | null): void {
  selectedId.set(id);
}

export const selectedLamp = derived([project, selectedId], ([$p, $id]) =>
  $id ? $p.lamps.find((l) => l.id === $id) ?? null : null
);

export function updateLamp(id: string, patch: Partial<Lamp>): void {
  commit((p) => ({
    ...p,
    lamps: p.lamps.map((l) => (l.id === id ? { ...l, ...patch } : l))
  }));
}

export function patchSelected(patch: Partial<Lamp>): void {
  const id = get(selectedId);
  if (id) updateLamp(id, patch);
}

export function addLampFromHit(modelId: string, hit: SurfaceHit): Lamp | null {
  const model = CATALOG_MAP[modelId];
  if (!model) return null;
  const current = get(project);
  const lamp = createLampFromModel(model, hit, current.lamps);
  commit((p) => ({ ...p, lamps: [...p.lamps, lamp] }));
  selectedId.set(lamp.id);
  placementModelId.set(null);
  pushToast('success', `已创建 ${lamp.code} · ${model.name}（${hit.mountLabel}）`);
  return lamp;
}

export function removeLamp(id: string): void {
  commit((p) => ({ ...p, lamps: p.lamps.filter((l) => l.id !== id) }));
  if (get(selectedId) === id) selectedId.set(null);
}

export function duplicateLamp(id: string): void {
  const p = get(project);
  const src = p.lamps.find((l) => l.id === id);
  if (!src) return;
  const lamp: Lamp = {
    ...src,
    id: `lamp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    code: `L-${String(p.lamps.length + 1).padStart(2, '0')}`,
    x: Math.min(40, src.x + 1.2),
    z: Math.min(26, src.z + 1.2)
  };
  commit((proj) => ({ ...proj, lamps: [...proj.lamps, lamp] }));
  selectedId.set(lamp.id);
  pushToast('info', `已复制 ${src.code} → ${lamp.code}`);
}

export function resetProject(): void {
  project.set(buildSeedProject());
  selectedId.set(null);
  placementModelId.set(null);
  pushToast('info', '已恢复示例方案（12 盏灯）');
}

export function clearProject(): void {
  project.update((p) => ({ ...p, lamps: [], rev: p.rev + 1 }));
  selectedId.set(null);
  pushToast('warn', '已清空全部灯具，可从左侧目录拖入或点击放置');
}

export function loadProjectData(p: ProjectState): void {
  project.set({ ...p, rev: (p.rev ?? 1) + 1 });
  selectedId.set(null);
  pushToast('success', `已载入工程：${p.name}（${p.lamps.length} 盏）`);
}

export function requestCamera(preset: 'perspective' | 'top' | 'side'): void {
  cameraRequest.update((r) => ({ preset, n: (r?.n ?? 0) + 1 }));
  if (preset === 'top') bridgeGhost.set(true);
  else if (preset === 'perspective') bridgeGhost.set(false);
}

export function requestFocus(x: number, z: number): void {
  focusRequest.update((r) => ({ x, z, n: (r?.n ?? 0) + 1 }));
}

export function clampHeight(y: number): number {
  return Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, y));
}

// 选中灯被删除/工程重置后清理选择
project.subscribe((p) => {
  const id = get(selectedId);
  if (id && !p.lamps.some((l) => l.id === id)) selectedId.set(null);
});
