// 全局状态：工程数据、UI 状态、视图变换、画布 API 桥接与操作动作
import { writable, derived } from 'svelte/store';
import { createDemoProject, projectFromImport, checkProject, uid } from './model.js';
import { nearestStation, lateralOffsetAt } from './geo.js';

export const project = writable(createDemoProject());

// tool: select | arrow-add | hatch-draw | pan
export const ui = writable({
  tool: 'select',
  selectedIds: [],          // 选中的标线 id（跨层框选）
  selectedSegmentId: 'seg-circle',
  layers: {
    lane: { visible: true, locked: false },
    guide: { visible: true, locked: false },
    arrow: { visible: true, locked: false },
    base: { visible: true, locked: true }
  },
  overlay: { enabled: true, segId: 'seg-circle', slide: 0, opacity: 0.85 },
  showGrid: true,
  cursor: { x: 0, y: 0, s: 0, inside: false },
  toast: ''
});

// 视图变换：screen = world * scale + (tx, ty)
export const view = writable({ scale: 7, tx: 60, ty: 40 });

// 鼠标世界坐标/桩号（高频更新，Canvas 不订阅以免重绘）
export const cursor = writable({ x: 0, y: 0, s: 0, inside: false });

export const violations = derived(project, (p) => checkProject(p));

export const selectedMarks = derived([project, ui], ([$p, $ui]) => {
  const ids = new Set($ui.selectedIds);
  return [
    ...$p.laneMarks.filter((m) => ids.has(m.id)),
    ...$p.hatchAreas.filter((m) => ids.has(m.id)),
    ...$p.arrows.filter((m) => ids.has(m.id))
  ];
});

// CanvasStage 挂载后注册的命令式 API，供侧栏/工具栏调用
export const canvasApi = {
  fit: () => {},
  zoomBy: (_f) => {},
  focusMark: (_id) => {},
  focusSegment: (_segId) => {},
  finishHatchDraft: () => {},
  cancelHatchDraft: () => {}
};

let toastTimer = null;
export function toast(msg) {
  ui.update((u) => ({ ...u, toast: msg }));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.update((u) => ({ ...u, toast: '' })), 2600);
}

/* ---------------- 选择 ---------------- */

export function setTool(tool) {
  ui.update((u) => ({ ...u, tool, selectedIds: tool === 'select' ? u.selectedIds : [] }));
}

export function selectOnly(ids) {
  ui.update((u) => ({ ...u, selectedIds: ids.length ? [...ids] : [] }));
}
export function toggleSelect(id) {
  ui.update((u) => ({
    ...u,
    selectedIds: u.selectedIds.includes(id)
      ? u.selectedIds.filter((x) => x !== id)
      : [...u.selectedIds, id]
  }));
}
export function selectSegment(segId) {
  ui.update((u) => ({ ...u, selectedSegmentId: segId }));
}
export function clearSelection() {
  ui.update((u) => ({ ...u, selectedIds: [] }));
}

export function setLayerState(layer, patch) {
  ui.update((u) => ({ ...u, layers: { ...u.layers, [layer]: { ...u.layers[layer], ...patch } } }));
}

export function setOverlay(patch) {
  ui.update((u) => ({ ...u, overlay: { ...u.overlay, ...patch } }));
}

/* ---------------- 工程载入 / 导出 ---------------- */

export function loadDemo() {
  project.set(createDemoProject());
  ui.update((u) => ({ ...u, selectedIds: [], selectedSegmentId: 'seg-circle', tool: 'select' }));
  setTimeout(() => canvasApi.fit(), 60);
  toast('已载入内置示例匝道');
}

export function importJsonText(text) {
  try {
    const json = JSON.parse(text);
    const p = projectFromImport(json);
    project.set(p);
    ui.update((u) => ({ ...u, selectedIds: [], selectedSegmentId: p.alignment.segments[0]?.id || null, tool: 'select' }));
    setTimeout(() => canvasApi.fit(), 60);
    toast(`导入成功：${p.alignment.segments.length} 个桩号段，${p.laneMarks.length} 条车道线`);
    return true;
  } catch (e) {
    toast(`导入失败：${e.message}`);
    return false;
  }
}

export function replaceProject(p) {
  project.set(p);
}

/* ---------------- 标线增删改 ---------------- */

function mutate(fn) {
  project.update((p) => { fn(p); return p; });
}

export function updateMark(id, patch) {
  mutate((p) => {
    for (const arr of [p.laneMarks, p.hatchAreas, p.arrows]) {
      const m = arr.find((x) => x.id === id);
      if (m) { Object.assign(m, patch); break; }
    }
  });
}

export function deleteMarks(ids) {
  const set = new Set(ids);
  mutate((p) => {
    p.laneMarks = p.laneMarks.filter((m) => !set.has(m.id));
    p.hatchAreas = p.hatchAreas.filter((m) => !set.has(m.id));
    p.arrows = p.arrows.filter((m) => !set.has(m.id));
  });
  ui.update((u) => ({ ...u, selectedIds: u.selectedIds.filter((id) => !set.has(id)) }));
}

export function addArrowAtWorld(wp) {
  let created = null;
  mutate((p) => {
    const ns = nearestStation(p.alignment, wp);
    const off = lateralOffsetAt(p.alignment, ns.s, wp);
    created = {
      id: uid('arrow'), kind: 'arrow', layer: 'arrow',
      name: `导向箭头 A${p.arrows.length + 1}`,
      s: +ns.s.toFixed(2), offset: +clampNum(off, -5.5, 5.5).toFixed(2),
      length: 4.6, width: 0.18, color: '#f8fafc', dx: 0, dy: 0
    };
    p.arrows.push(created);
  });
  if (created) {
    ui.update((u) => ({ ...u, selectedIds: [created.id] }));
    toast(`已在 ${stationOf(created.s)} 插入箭头，方向自动取切线`);
  }
}

export function addHatchArea(boundary, opts = {}) {
  let created = null;
  mutate((p) => {
    created = {
      id: uid('hatch'), kind: 'hatch', layer: 'guide',
      name: opts.name || `导流区 Q${p.hatchAreas.length + 1}`,
      boundary: boundary.map((q) => ({ x: q.x, y: q.y })),
      angle: opts.angle ?? 45, spacing: opts.spacing ?? 0.4, lineWidth: opts.lineWidth ?? 0.15,
      color: '#f8fafc', dx: 0, dy: 0
    };
    p.hatchAreas.push(created);
  });
  if (created) {
    ui.update((u) => ({ ...u, tool: 'select', selectedIds: [created.id] }));
    toast('导流区已创建，可拖动边界顶点调整渠化范围');
  }
  return created;
}

// 框选/拖拽组平移：增量作用于所有选中标线
export function nudgeSelected(dx, dy) {
  ui.update((u) => {
    const ids = new Set(u.selectedIds);
    project.update((p) => {
      for (const arr of [p.laneMarks, p.hatchAreas, p.arrows]) {
        for (const m of arr) if (ids.has(m.id)) { m.dx = (m.dx || 0) + dx; m.dy = (m.dy || 0) + dy; }
      }
      return p;
    });
    return u;
  });
}

// 组改线宽：车道线 width / 导流线 lineWidth / 箭头杆宽 width
export function setSelectedWidth(w) {
  const ids = new Set(getSelectedIds());
  mutate((p) => {
    for (const m of p.laneMarks) if (ids.has(m.id)) m.width = w;
    for (const m of p.hatchAreas) if (ids.has(m.id)) m.lineWidth = w;
    for (const m of p.arrows) if (ids.has(m.id)) m.width = w;
  });
}

export function getSelectedIds() {
  let ids = [];
  ui.subscribe((u) => { ids = u.selectedIds; })();
  return ids;
}

// 复位某接缝两侧车道线的平移量（feature 6 辅助）
export function resetJunctionShift(segId) {
  mutate((p) => {
    const idx = p.alignment.segments.findIndex((s) => s.id === segId);
    if (idx <= 0) return;
    const ids = new Set([p.alignment.segments[idx - 1].id, segId]);
    for (const m of p.laneMarks) if (ids.has(m.segmentId)) { m.dx = 0; m.dy = 0; }
  });
  toast('已复位接缝两侧段落的平移量');
}

export function resetAllShifts() {
  mutate((p) => {
    for (const arr of [p.laneMarks, p.hatchAreas, p.arrows])
      for (const m of arr) { m.dx = 0; m.dy = 0; }
  });
  toast('所有标线平移量已复位');
}

function clampNum(v, a, b) { return Math.min(b, Math.max(a, v)); }
function stationOf(s) {
  const km = Math.floor(s / 1000);
  return `K${km}+${(s - km * 1000).toFixed(2).padStart(6, '0')}`;
}
