<script>
  import { onMount, onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import Konva from 'konva';
  import {
    project, ui, view, cursor, violations, canvasApi,
    selectOnly, toggleSelect, selectSegment, clearSelection,
    deleteMarks, setTool, addArrowAtWorld, addHatchArea, nudgeSelected
  } from '../lib/store.js';
  import {
    clamp, nearestStation, lateralOffsetAt, lanePolyline,
    hatchSegments, jointRibbon, rectFromPoints,
    polylineHitsRect, polygonHitsRect, fmtStation, fmtStationShort,
    pointAtStation as pointAtStationRaw, offsetPointAt as offsetPointAtRaw
  } from '../lib/geo.js';
  import {
    laneGeometry, arrowPolygon, hatchBoundary, projectBounds,
    violationMap, markStatus, seamReport, chainJoints
  } from '../lib/model.js';

  let container;
  let stage;
  let bgLayer, baseLayer, laneLayer, guideLayer, arrowLayer, fxLayer;
  let ro;
  let unsubs = [];
  let rafView = 0;
  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; renderAll(); });
  }

  // 交互临时状态
  let draftPts = [];          // 导流区绘制中的世界点
  let draftMouse = null;
  let marquee = null;        // 屏幕坐标框选矩形
  let dragState = null;
  let spaceDown = false;
  let wheelHandler = null;
  let ctxMenuHandler = null;
  let keyDownHandler = null;
  let keyUpHandler = null;

  const FLAT = (pts) => pts.flatMap((q) => [q.x, q.y]);

  function pointerScreen(evt) {
    const r = stage.container().getBoundingClientRect();
    return { x: evt.clientX - r.left, y: evt.clientY - r.top };
  }
  function screenToWorld(sx, sy) {
    const v = get(view);
    return { x: (sx - v.tx) / v.scale, y: (sy - v.ty) / v.scale };
  }
  function worldToScreen(wx, wy) {
    const v = get(view);
    return { x: wx * v.scale + v.tx, y: wy * v.scale + v.ty };
  }

  /* ---------------- 视图 ---------------- */

  function applyView() {
    const v = get(view);
    for (const l of [baseLayer, laneLayer, guideLayer, arrowLayer]) {
      if (!l) continue;
      l.scale({ x: v.scale, y: v.scale });
      l.position({ x: v.tx, y: v.ty });
    }
  }

  function animateView(target) {
    cancelAnimationFrame(rafView);
    const from = { ...get(view) };
    const t0 = performance.now();
    const dur = 260;
    const step = (now) => {
      const t = clamp((now - t0) / dur, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      view.set({
        scale: from.scale + (target.scale - from.scale) * e,
        tx: from.tx + (target.tx - from.tx) * e,
        ty: from.ty + (target.ty - from.ty) * e
      });
      if (t < 1) rafView = requestAnimationFrame(step);
    };
    rafView = requestAnimationFrame(step);
  }

  function fitView() {
    const p = get(project);
    const b = projectBounds(p);
    const w = container.clientWidth, h = container.clientHeight;
    const scale = clamp(Math.min(w / (b.maxX - b.minX + 60), h / (b.maxY - b.minY + 60)), 0.4, 40);
    animateView({
      scale,
      tx: w / 2 - ((b.minX + b.maxX) / 2) * scale,
      ty: h / 2 - ((b.minY + b.maxY) / 2) * scale
    });
  }

  function focusBounds(b, opts = {}) {
    const w = container.clientWidth, h = container.clientHeight;
    const fit = Math.min((w - 220) / (b.maxX - b.minX + 1), (h - 220) / (b.maxY - b.minY + 1));
    const scale = clamp(opts.scale || Math.max(get(view).scale, fit, opts.minScale || 8), 0.5, 30);
    animateView({
      scale,
      tx: w / 2 - ((b.minX + b.maxX) / 2) * scale,
      ty: h / 2 - ((b.minY + b.maxY) / 2) * scale
    });
  }

  function focusMark(id) {
    const p = get(project);
    let pts = [];
    const lm = p.laneMarks.find((m) => m.id === id);
    const ha = p.hatchAreas.find((m) => m.id === id);
    const ar = p.arrows.find((m) => m.id === id);
    if (lm) pts = laneGeometry(p, lm, 2);
    else if (ha) pts = hatchBoundary(ha);
    else if (ar) pts = arrowPolygon(p, ar);
    if (!pts.length) return;
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    selectOnly([id]);
    if (lm) selectSegmentSafe(lm.segmentId);
    focusBounds({ minX: Math.min(...xs) - 6, maxX: Math.max(...xs) + 6, minY: Math.min(...ys) - 6, maxY: Math.max(...ys) + 6 }, { minScale: 10 });
  }

  function selectSegmentSafe(segId) {
    ui.update((u) => ({ ...u, selectedSegmentId: segId, overlay: { ...u.overlay, segId: u.overlay.enabled ? segId : u.overlay.segId } }));
  }

  function focusSegment(segId, scaleOpt) {
    const p = get(project);
    const seg = p.alignment.segments.find((s) => s.id === segId);
    if (!seg) return;
    const pts = p.alignment.points.slice(seg.i0, seg.i1 + 1);
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    selectSegmentSafe(segId);
    focusBounds({ minX: Math.min(...xs) - 14, maxX: Math.max(...xs) + 14, minY: Math.min(...ys) - 14, maxY: Math.max(...ys) + 14 },
      typeof scaleOpt === 'number' ? { scale: scaleOpt } : { minScale: 9 });
  }

  function zoomAt(sx, sy, f) {
    const v = get(view);
    const scale = clamp(v.scale * f, 0.5, 120);
    const k = scale / v.scale;
    const wx = (sx - v.tx) / v.scale, wy = (sy - v.ty) / v.scale;
    view.set({ scale, tx: sx - wx * scale, ty: sy - wy * scale });
  }

  /* ---------------- 渲染：底图 ---------------- */

  function renderBase(p, u) {
    baseLayer.destroyChildren();
    const al = p.alignment;
    const vb = get(view);

    // 世界网格
    if (u.showGrid) {
      const b = projectBounds(p);
      const grid = new Konva.Group({ listening: false });
      for (let gx = Math.floor(b.minX / 10) * 10; gx <= b.maxX; gx += 10) {
        grid.add(new Konva.Line({ points: [gx, b.minY, gx, b.maxY], stroke: '#dde3ec', strokeWidth: 0.06, listening: false }));
      }
      for (let gy = Math.floor(b.minY / 10) * 10; gy <= b.maxY; gy += 10) {
        grid.add(new Konva.Line({ points: [b.minX, gy, b.maxX, gy], stroke: '#dde3ec', strokeWidth: 0.06, listening: false }));
      }
      for (let gx = Math.floor(b.minX / 50) * 50; gx <= b.maxX; gx += 50) {
        grid.add(new Konva.Line({ points: [gx, b.minY, gx, b.maxY], stroke: '#ccd4e0', strokeWidth: 0.12, listening: false }));
      }
      for (let gy = Math.floor(b.minY / 50) * 50; gy <= b.maxY; gy += 50) {
        grid.add(new Konva.Line({ points: [b.minX, gy, b.maxX, gy], stroke: '#ccd4e0', strokeWidth: 0.12, listening: false }));
      }
      baseLayer.add(grid);
    }

    // 路面带
    const leftFlat = FLAT(p.curbLeft);
    const rightRev = [...p.curbRight].reverse();
    const pavementPts = FLAT([...p.curbLeft, ...rightRev]);
    baseLayer.add(new Konva.Line({
      points: pavementPts, closed: true, fill: '#3a4150', stroke: '#20252e', strokeWidth: 0.25, listening: false
    }));
    baseLayer.add(new Konva.Line({ points: leftFlat, stroke: '#c6cdd9', strokeWidth: 0.18, listening: false }));
    baseLayer.add(new Konva.Line({ points: FLAT(p.curbRight), stroke: '#c6cdd9', strokeWidth: 0.18, listening: false }));

    // 中心线
    baseLayer.add(new Konva.Line({
      points: FLAT(al.points), stroke: '#f59e0b', strokeWidth: 0.14,
      dash: [1.6, 1.4], opacity: 0.95, listening: false
    }));

    // 桩号刻度（里程文字注记统一在屏幕空间 FX 层绘制，保证缩放时字号恒定）
    for (let s = 0; s <= al.total + 0.1; s += 25) {
      const qq = require_point(al, s);
      const nx = -Math.sin(qq.angle), ny = Math.cos(qq.angle);
      baseLayer.add(new Konva.Line({
        points: [qq.x + nx * 0.9, qq.y + ny * 0.9, qq.x - nx * 0.9, qq.y - ny * 0.9],
        stroke: '#fbbf24', strokeWidth: 0.14, listening: false
      }));
    }

    // 桩号段：分界、段名、可点击热区、选中高亮
    al.segments.forEach((seg) => {
      const pts = al.points.slice(seg.i0, seg.i1 + 1);
      const flat = FLAT(pts);
      const q0 = require_point(al, seg.s0);
      const nx = -Math.sin(q0.angle), ny = Math.cos(q0.angle);
      baseLayer.add(new Konva.Line({
        points: [q0.x + nx * 4.8, q0.y + ny * 4.8, q0.x - nx * 4.8, q0.y - ny * 4.8],
        stroke: '#38bdf8', strokeWidth: 0.22, listening: false
      }));

      // 选中段高亮
      if (u.selectedSegmentId === seg.id) {
        baseLayer.add(new Konva.Line({
          points: flat, stroke: '#38bdf8', strokeWidth: 0.8, opacity: 0.55,
          lineCap: 'round', listening: false, shadowColor: '#38bdf8', shadowBlur: 6
        }));
      }

      // 点击热区（宽透明线）
      const hit = new Konva.Line({
        points: flat, stroke: 'rgba(0,0,0,0)', strokeWidth: 9,
        hitStroke: '#000', hitStrokeWidth: 9, lineCap: 'round',
        name: 'seg-hit', id: seg.id
      });
      hit.on('mousedown', (e) => {
        if (get(ui).tool !== 'select') return;
        e.cancelBubble = true;
        if (e.evt.button !== 0) return;
        selectSegment(seg.id);
        if (get(ui).overlay.enabled) ui.update((uu) => ({ ...uu, overlay: { ...uu.overlay, segId: seg.id } }));
      });
      hit.on('mouseenter', () => { container.style.cursor = 'pointer'; });
      hit.on('mouseleave', () => { container.style.cursor = ''; });
      baseLayer.add(hit);
    });
    baseLayer.draw();
  }
  // 小工具：直接用 geo 函数（集中导入名）
  function require_point(al, s) { return pointAtStationRaw(al, s); }
  function require_offset(al, s, o) { return offsetPointAtRaw(al, s, o); }

  /* ---------------- 渲染：车道线层 ---------------- */

  function renderLane(p, u, vmap) {
    laneLayer.destroyChildren();
    const cfg = u.layers.lane;
    laneLayer.visible(cfg.visible);
    laneLayer.listening(!cfg.locked);
    if (!cfg.visible) { laneLayer.draw(); return; }

    const selected = new Set(u.selectedIds);

    // 接头自动补顺（feature 7）：同链相邻段端点错位/线宽变化时生成渐变 Ribbon
    for (const j of chainJoints(p)) {
      if (j.gap < 0.05 && j.widthDiff < 0.01) continue;
      const ribbon = jointRibbon(j.pA, j.dirA, j.wA, j.pB, j.dirB, j.wB, 16);
      laneLayer.add(new Konva.Line({
        points: FLAT(ribbon), closed: true, fill: '#f1f5f9', stroke: '#f1f5f9',
        strokeWidth: 0.02, listening: false, opacity: 0.96
      }));
    }

    for (const m of p.laneMarks) {
      const geom = laneGeometry(p, m, 0.9);
      const flat = FLAT(geom);
      const st = markStatus(m.id, vmap);
      const isSel = selected.has(m.id);
      const g = new Konva.Group({ name: 'mark', id: m.id });

      // 命中热区
      g.add(new Konva.Line({
        points: flat, stroke: 'rgba(0,0,0,0)', strokeWidth: Math.max(0.9, m.width + 0.7),
        hitStroke: '#000', hitStrokeWidth: Math.max(0.9, m.width + 0.7), lineCap: 'round'
      }));

      // 超限红色描红底晕
      if (st !== 'ok') {
        g.add(new Konva.Line({
          points: flat, stroke: '#ff2d2d', strokeWidth: m.width + 0.34,
          opacity: 0.45, lineCap: 'round', listening: false
        }));
      }
      if (isSel) {
        g.add(new Konva.Line({
          points: flat, stroke: '#22d3ee', strokeWidth: m.width + 0.26,
          opacity: 0.9, lineCap: 'round', listening: false
        }));
      }
      const col = st === 'error' ? '#ff3b30' : st === 'warn' ? '#f59e0b' : m.color;
      g.add(new Konva.Line({
        points: flat, stroke: col, strokeWidth: m.width,
        lineCap: 'butt', lineJoin: 'round',
        dash: m.lineType === 'dashed' ? [m.dashLen, m.gapLen] : undefined,
        listening: false
      }));
      g.on('mousedown', (e) => onMarkMouseDown(e, m));
      g.on('mouseenter', () => { if (!dragState) container.style.cursor = 'grab'; });
      g.on('mouseleave', () => { if (!dragState) container.style.cursor = ''; });
      laneLayer.add(g);
    }

    // 接缝叠看上一段（feature 6）
    renderOverlay(p, u);
    laneLayer.draw();
  }

  function renderOverlay(p, u) {
    const ov = u.overlay;
    if (!ov.enabled) return;
    const idx = p.alignment.segments.findIndex((s) => s.id === ov.segId);
    if (idx <= 0) return;
    const prevSeg = p.alignment.segments[idx - 1];
    const prevMarks = p.laneMarks.filter((m) => m.segmentId === prevSeg.id);
    for (const m of prevMarks) {
      const s0 = clamp(m.s0 + ov.slide, 0, p.alignment.total);
      const s1 = clamp(m.s1 + ov.slide, 0, p.alignment.total);
      if (s1 - s0 < 0.5) continue;
      const g = lanePolyline(p.alignment, s0, s1, m.offset, 1, { x: m.dx || 0, y: m.dy || 0 });
      laneLayer.add(new Konva.Line({
        points: FLAT(g), stroke: '#ff4fd8', strokeWidth: m.width + 0.06,
        dash: [1.5, 1.1], opacity: ov.opacity, listening: false
      }));
    }
    // 接缝偏差标记（Δ 文字在屏幕空间注记层绘制）
    const rows = seamReport(p).filter((r) => r.junctionSegId === ov.segId && r.delta > 0.03);
    for (const r of rows) {
      laneLayer.add(new Konva.Line({
        points: [r.ax, r.ay, r.bx, r.by], stroke: '#ff4fd8', strokeWidth: 0.14,
        dash: [0.6, 0.5], listening: false
      }));
      laneLayer.add(new Konva.Circle({ x: r.ax, y: r.ay, radius: 0.4, fill: '#ff4fd8', listening: false }));
      laneLayer.add(new Konva.Circle({ x: r.bx, y: r.by, radius: 0.4, fill: '#38bdf8', listening: false }));
    }
  }

  /* ---------------- 渲染：导流线层 ---------------- */

  function renderGuide(p, u, vmap) {
    guideLayer.destroyChildren();
    const cfg = u.layers.guide;
    guideLayer.visible(cfg.visible);
    guideLayer.listening(!cfg.locked);
    if (!cfg.visible) { guideLayer.draw(); return; }

    const selected = new Set(u.selectedIds);
    for (const h of p.hatchAreas) {
      const bnd = hatchBoundary(h);
      const segs = hatchSegments(bnd, h.angle, h.spacing);
      const st = markStatus(h.id, vmap);
      const isSel = selected.has(h.id);
      const g = new Konva.Group({ name: 'mark', id: h.id });

      // 整块命中热区
      g.add(new Konva.Line({
        points: FLAT(bnd), closed: true,
        stroke: 'rgba(0,0,0,0)', strokeWidth: 2,
        hitFill: '#000', hitStroke: '#000', hitStrokeWidth: 2
      }));

      const col = st === 'error' ? '#ff3b30' : st === 'warn' ? '#f59e0b' : h.color;
      for (const s of segs) {
        g.add(new Konva.Line({
          points: [s.x1, s.y1, s.x2, s.y2], stroke: col, strokeWidth: h.lineWidth,
          lineCap: 'butt', listening: false
        }));
      }
      // 边界
      g.add(new Konva.Line({
        points: FLAT(bnd), closed: true,
        stroke: isSel ? '#22d3ee' : (st === 'ok' ? '#9fb0c7' : col),
        strokeWidth: isSel ? 0.3 : 0.16, dash: isSel ? [1.2, 0.7] : [0.8, 0.6],
        listening: false
      }));
      g.on('mousedown', (e) => onMarkMouseDown(e, h));
      g.on('mouseenter', () => { if (!dragState) container.style.cursor = 'grab'; });
      g.on('mouseleave', () => { if (!dragState) container.style.cursor = ''; });
      guideLayer.add(g);
    }
    guideLayer.draw();
  }

  /* ---------------- 渲染：箭头层 ---------------- */

  function renderArrow(p, u, vmap) {
    arrowLayer.destroyChildren();
    const cfg = u.layers.arrow;
    arrowLayer.visible(cfg.visible);
    arrowLayer.listening(!cfg.locked);
    if (!cfg.visible) { arrowLayer.draw(); return; }

    const selected = new Set(u.selectedIds);
    for (const a of p.arrows) {
      const poly = arrowPolygon(p, a);
      const flat = FLAT(poly);
      const st = markStatus(a.id, vmap);
      const isSel = selected.has(a.id);
      const g = new Konva.Group({ name: 'mark', id: a.id });
      g.add(new Konva.Line({
        points: flat, closed: true,
        stroke: 'rgba(0,0,0,0)', strokeWidth: 2,
        hitFill: '#000', hitStroke: '#000', hitStrokeWidth: 2
      }));
      if (isSel) {
        g.add(new Konva.Line({ points: flat, closed: true, stroke: '#22d3ee', strokeWidth: 0.3, listening: false }));
      }
      const col = st === 'error' ? '#ff3b30' : st === 'warn' ? '#f59e0b' : a.color;
      g.add(new Konva.Line({
        points: flat, closed: true, fill: col, stroke: '#0b0f16', strokeWidth: 0.08,
        listening: false
      }));
      g.on('mousedown', (e) => onMarkMouseDown(e, a));
      g.on('mouseenter', () => { if (!dragState) container.style.cursor = 'grab'; });
      g.on('mouseleave', () => { if (!dragState) container.style.cursor = ''; });
      arrowLayer.add(g);
    }
    arrowLayer.draw();
  }

  /* ---------------- 渲染：屏幕空间 FX（框选矩形/手柄/草稿） ---------------- */

  function renderFx() {
    if (!fxLayer) return;
    fxLayer.destroyChildren();
    const u = get(ui);
    const p = get(project);
    const v = get(view);

    // 屏幕空间文字注记（恒定字号，随视图平移/缩放刷新）
    drawAnnotations(p, u);

    // 框选矩形
    if (marquee) {
      const x = Math.min(marquee.x0, marquee.x1), y = Math.min(marquee.y0, marquee.y1);
      const w = Math.abs(marquee.x1 - marquee.x0), h = Math.abs(marquee.y1 - marquee.y0);
      fxLayer.add(new Konva.Rect({
        x, y, width: w, height: h, fill: 'rgba(34,211,238,0.12)',
        stroke: '#0891b2', strokeWidth: 1.4, dash: [5, 3], listening: false
      }));
    }

    // 草稿导流多边形
    if (u.tool === 'hatch-draw' && draftPts.length) {
      const screenPts = draftPts.map((q) => worldToScreen(q.x, q.y));
      const flat = screenPts.flatMap((q) => [q.x, q.y]);
      if (draftPts.length >= 2) {
        fxLayer.add(new Konva.Line({ points: flat, stroke: '#0891b2', strokeWidth: 2, listening: false }));
      }
      if (draftMouse && draftPts.length) {
        const last = screenPts[screenPts.length - 1];
        fxLayer.add(new Konva.Line({
          points: [last.x, last.y, draftMouseScreen().x, draftMouseScreen().y],
          stroke: '#0891b2', strokeWidth: 1.5, dash: [5, 4], listening: false
        }));
      }
      screenPts.forEach((q, i) => {
        const c = new Konva.Circle({ x: q.x, y: q.y, radius: 5, fill: i === 0 ? '#0891b2' : '#22d3ee', stroke: '#fff', strokeWidth: 1.5 });
        c.on('mousedown', (e) => { e.cancelBubble = true; if (i === 0 && draftPts.length >= 3) finishDraft(); });
        fxLayer.add(c);
      });
    }

    // 选中集手柄 / 包围框
    const ids = u.selectedIds;
    if (ids.length === 1) {
      const id = ids[0];
      const lm = p.laneMarks.find((m) => m.id === id);
      const ha = p.hatchAreas.find((m) => m.id === id);
      const ar = p.arrows.find((m) => m.id === id);
      if (lm) {
        const geom = laneGeometry(p, lm, 0.9);
        [['s0', geom[0]], ['s1', geom[geom.length - 1]]].forEach(([end, q]) => {
          const s = worldToScreen(q.x, q.y);
          const hit = new Konva.Circle({ x: s.x, y: s.y, radius: 13, hitFill: '#000', hitStroke: '#000', hitStrokeWidth: 1 });
          const hnd = new Konva.Rect({ x: s.x - 6, y: s.y - 6, width: 12, height: 12, fill: '#22d3ee', stroke: '#0e7490', strokeWidth: 1.5, cornerRadius: 2 });
          hnd.on('mousedown', (e) => { e.cancelBubble = true; startLaneEndDrag(lm.id, end); });
          hit.on('mousedown', (e) => { e.cancelBubble = true; startLaneEndDrag(lm.id, end); });
          fxLayer.add(hit, hnd);
        });
      } else if (ha) {
        const bnd = hatchBoundary(ha);
        bnd.forEach((q, i) => {
          const s = worldToScreen(q.x, q.y);
          const hit = new Konva.Circle({ x: s.x, y: s.y, radius: 13, hitFill: '#000', hitStroke: '#000', hitStrokeWidth: 1 });
          const c = new Konva.Circle({ x: s.x, y: s.y, radius: 6, fill: '#fbbf24', stroke: '#92400e', strokeWidth: 1.6 });
          const go = (e) => { e.cancelBubble = true; startVertexDrag(ha.id, i); };
          c.on('mousedown', go); hit.on('mousedown', go);
          fxLayer.add(hit, c);
        });
      } else if (ar) {
        const q = offsetPointAtRaw(p.alignment, ar.s, ar.offset);
        const s = worldToScreen(q.x + (ar.dx || 0), q.y + (ar.dy || 0));
        fxLayer.add(new Konva.Circle({ x: s.x, y: s.y, radius: 11, stroke: '#22d3ee', strokeWidth: 2, listening: false }));
      }
    } else if (ids.length > 1) {
      const pts = [];
      for (const id of ids) {
        const lm = p.laneMarks.find((m) => m.id === id);
        const ha = p.hatchAreas.find((m) => m.id === id);
        const ar = p.arrows.find((m) => m.id === id);
        if (lm) pts.push(...laneGeometry(p, lm, 3));
        else if (ha) pts.push(...hatchBoundary(ha));
        else if (ar) pts.push(...arrowPolygon(p, ar));
      }
      if (pts.length) {
        const xs = pts.map((q) => q.x * v.scale + v.tx), ys = pts.map((q) => q.y * v.scale + v.ty);
        fxLayer.add(new Konva.Rect({
          x: Math.min(...xs) - 6, y: Math.min(...ys) - 6,
          width: Math.max(...xs) - Math.min(...xs) + 12,
          height: Math.max(...ys) - Math.min(...ys) + 12,
          stroke: '#22d3ee', strokeWidth: 1.4, dash: [7, 4], listening: false
        }));
      }
    }
    fxLayer.draw();
  }
  function draftMouseScreen() { return draftMouse ? worldToScreen(draftMouse.x, draftMouse.y) : { x: 0, y: 0 }; }

  // 屏幕空间文字注记：里程、分段名、接缝 Δ（字号不随缩放变化）
  function labelWidthPx(text, fs) {
    let w = 0;
    for (const ch of String(text)) w += /[⺀-鿿　-〿＀-￯]/.test(ch) ? fs : fs * 0.62;
    return w;
  }
  function addScreenText(opts) {
    const t = new Konva.Text({ listening: false, ...opts });
    fxLayer.add(t);
    return t;
  }
  function drawAnnotations(p, u) {
    const al = p.alignment;
    // 里程注记（每 50m，位于中心线法向 -6.6m 处）
    for (let s = 0; s <= al.total + 0.1; s += 25) {
      if (Math.round(s / 50) * 50 !== s) continue;
      const lq = offsetPointAtRaw(al, s, -6.6);
      const sp = worldToScreen(lq.x, lq.y);
      addScreenText({
        x: sp.x, y: sp.y, text: fmtStation(s), fontSize: 11, fill: '#334155',
        fontStyle: 'bold', shadowColor: 'rgba(255,255,255,0.95)', shadowBlur: 2, shadowOffsetX: 0, shadowOffsetY: 0
      });
    }
    // 桩号段名称 + 桩号范围（沿段中点切线旋转，归一到可读角度）
    al.segments.forEach((seg) => {
      const mid = (seg.s0 + seg.s1) / 2;
      const mq = offsetPointAtRaw(al, mid, 7.4);
      const sp = worldToScreen(mq.x, mq.y);
      let rot = (pointAtStationRaw(al, mid).angle * 180) / Math.PI;
      if (rot > 90) rot -= 180;
      if (rot < -90) rot += 180;
      const text = `${seg.name}  ${fmtStationShort(seg.s0)}~${fmtStationShort(seg.s1)}`;
      const fs = 12;
      addScreenText({
        x: sp.x, y: sp.y, text, fontSize: fs, fill: '#0f172a', fontStyle: '700',
        rotation: rot, offsetX: labelWidthPx(text, fs) / 2, offsetY: fs * 0.62,
        shadowColor: 'rgba(255,255,255,0.95)', shadowBlur: 3, shadowOffsetX: 0, shadowOffsetY: 0
      });
    });
    // 接缝错位 Δ 注记（高对比品红，位于深色路面附近）
    if (u.overlay.enabled) {
      const rows = seamReport(p).filter((r) => r.junctionSegId === u.overlay.segId && r.delta > 0.03);
      for (const r of rows) {
        const sp = worldToScreen((r.ax + r.bx) / 2, (r.ay + r.by) / 2);
        addScreenText({
          x: sp.x + 14, y: sp.y - 22, text: `Δ${r.delta.toFixed(2)}m`, fontSize: 11,
          fontStyle: 'bold', fill: '#ff4fd8',
          shadowColor: 'rgba(15,23,42,0.9)', shadowBlur: 3, shadowOffsetX: 0, shadowOffsetY: 0
        });
      }
    }
  }

  function renderAll() {
    const p = get(project);
    const u = get(ui);
    const vmap = violationMap(get(violations));
    applyView();
    renderBase(p, u);
    renderLane(p, u, vmap);
    renderGuide(p, u, vmap);
    renderArrow(p, u, vmap);
    renderFx();
  }

  /* ---------------- 交互：标线按下 / 拖拽 ---------------- */

  function onMarkMouseDown(e, m) {
    // 绘制/插箭头/平移工具下不拦截，事件冒泡到舞台执行对应工具动作
    if (get(ui).tool !== 'select') return;
    e.cancelBubble = true;
    if (e.evt.button !== 0) return;
    const u0 = get(ui);
    const cfg = u0.layers[m.layer];
    if (cfg && (cfg.locked || !cfg.visible)) return;

    if (e.evt.shiftKey) toggleSelect(m.id);
    else if (!get(ui).selectedIds.includes(m.id)) selectOnly([m.id]);

    const ids = get(ui).selectedIds;
    const sp = pointerScreen(e.evt);
    if (m.kind === 'arrow' && ids.length === 1 && ids[0] === m.id) {
      startArrowCurveDrag(m.id);
    } else {
      startGroupMove(sp);
    }
  }

  function bindWindowDrag(onMove, onUp) {
    const move = (ev) => onMove(ev);
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      dragState = null;
      container.style.cursor = '';
      onUp && onUp(ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  function startGroupMove(startScreen) {
    const startW = screenToWorld(startScreen.x, startScreen.y);
    dragState = { mode: 'group', lastW: startW, moved: false };
    container.style.cursor = 'grabbing';
    bindWindowDrag((ev) => {
      const sp = pointerScreen(ev);
      const wp = screenToWorld(sp.x, sp.y);
      const dx = wp.x - dragState.lastW.x, dy = wp.y - dragState.lastW.y;
      dragState.lastW = wp;
      if (Math.abs(dx) + Math.abs(dy) > 0.0001) dragState.moved = true;
      const p = get(project);
      const ids = new Set(get(ui).selectedIds);
      for (const arr of [p.laneMarks, p.hatchAreas, p.arrows]) {
        for (const m of arr) if (ids.has(m.id)) { m.dx = (m.dx || 0) + dx; m.dy = (m.dy || 0) + dy; }
      }
      project.set(p);
    });
  }

  function startArrowCurveDrag(id) {
    dragState = { mode: 'arrow-curve', id, moved: false };
    container.style.cursor = 'grabbing';
    bindWindowDrag((ev) => {
      const sp = pointerScreen(ev);
      const wp = screenToWorld(sp.x, sp.y);
      const p = get(project);
      const a = p.arrows.find((x) => x.id === id);
      if (!a) return;
      const ns = nearestStation(p.alignment, wp);
      const off = lateralOffsetAt(p.alignment, ns.s, wp);
      a.s = +ns.s.toFixed(3);
      a.offset = +clamp(off, -6, 6).toFixed(2);
      a.dx = 0; a.dy = 0;
      dragState.moved = true;
      project.set(p);
    });
  }

  function startLaneEndDrag(id, end) {
    dragState = { mode: 'lane-end', id, end };
    container.style.cursor = 'grabbing';
    bindWindowDrag((ev) => {
      const wp = screenToWorld(pointerScreen(ev).x, pointerScreen(ev).y);
      const p = get(project);
      const m = p.laneMarks.find((x) => x.id === id);
      if (!m) return;
      const ns = nearestStation(p.alignment, wp);
      if (end === 's0') m.s0 = +clamp(ns.s, 0, m.s1 - 0.6).toFixed(2);
      else m.s1 = +clamp(ns.s, m.s0 + 0.6, p.alignment.total).toFixed(2);
      project.set(p);
    });
  }

  function startVertexDrag(areaId, index) {
    dragState = { mode: 'vertex', areaId, index };
    container.style.cursor = 'grabbing';
    bindWindowDrag((ev) => {
      const wp = screenToWorld(pointerScreen(ev).x, pointerScreen(ev).y);
      const p = get(project);
      const h = p.hatchAreas.find((x) => x.id === areaId);
      if (!h || !h.boundary[index]) return;
      h.boundary[index] = { x: +(wp.x - (h.dx || 0)).toFixed(2), y: +(wp.y - (h.dy || 0)).toFixed(2) };
      project.set(p);
    });
  }

  /* ---------------- 框选 / 工具 / 平移（舞台空白按下） ---------------- */

  function onStageMouseDown(e) {
    const evt = e.evt;
    if (evt.button === 2 || evt.button === 1 || spaceDown || get(ui).tool === 'pan') {
      if (evt.button === 1) evt.preventDefault();
      startPan(evt);
      return;
    }
    if (evt.button !== 0) return;
    const sp = pointerScreen(evt);
    const wp = screenToWorld(sp.x, sp.y);
    const u = get(ui);

    if (u.tool === 'arrow-add') {
      addArrowAtWorld(wp);
      return;
    }
    if (u.tool === 'hatch-draw') {
      draftPts.push({ x: wp.x, y: wp.y });
      renderFx();
      return;
    }
    // 选择工具：开始框选
    marquee = { x0: sp.x, y0: sp.y, x1: sp.x, y1: sp.y, shift: evt.shiftKey };
    renderFx();
    bindWindowDrag((ev) => {
      const p = pointerScreen(ev);
      marquee.x1 = p.x; marquee.y1 = p.y;
      renderFx();
    }, (ev) => {
      if (!marquee) return;
      const mq = marquee;
      marquee = null;
      const w = Math.abs(mq.x1 - mq.x0), h = Math.abs(mq.y1 - mq.y0);
      if (w < 5 && h < 5) {
        if (!mq.shift) clearSelection();
        renderFx();
        return;
      }
      const p = get(project);
      const w0 = screenToWorld(Math.min(mq.x0, mq.x1), Math.min(mq.y0, mq.y1));
      const w1 = screenToWorld(Math.max(mq.x0, mq.x1), Math.max(mq.y0, mq.y1));
      const r = rectFromPoints(w0, w1);
      const u2 = get(ui);
      const hits = [];
      if (u2.layers.lane.visible && !u2.layers.lane.locked) {
        for (const m of p.laneMarks) if (polylineHitsRect(laneGeometry(p, m, 1), r)) hits.push(m.id);
      }
      if (u2.layers.guide.visible && !u2.layers.guide.locked) {
        for (const h2 of p.hatchAreas) if (polygonHitsRect(hatchBoundary(h2), r)) hits.push(h2.id);
      }
      if (u2.layers.arrow.visible && !u2.layers.arrow.locked) {
        for (const a of p.arrows) if (polygonHitsRect(arrowPolygon(p, a), r)) hits.push(a.id);
      }
      if (mq.shift) {
        const union = [...new Set([...u2.selectedIds, ...hits])];
        selectOnly(union);
      } else {
        selectOnly(hits);
      }
      renderFx();
    });
  }

  function startPan(evt) {
    const sp = pointerScreen(evt);
    const v = get(view);
    const start = { sx: sp.x, sy: sp.y, tx: v.tx, ty: v.ty };
    container.style.cursor = 'grabbing';
    bindWindowDrag((ev) => {
      const p = pointerScreen(ev);
      view.set({ ...get(view), tx: start.tx + (p.x - start.sx), ty: start.ty + (p.y - start.sy) });
    }, () => { container.style.cursor = ''; });
  }

  function finishDraft() {
    if (draftPts.length >= 3) {
      addHatchArea(draftPts);
      draftPts = [];
      draftMouse = null;
    }
    renderFx();
  }

  function exportPng() {
    try {
      const url = stage.toDataURL({ pixelRatio: 2, mimeType: 'image/png' });
      const a = document.createElement('a');
      a.href = url; a.download = '匝道标线画布.png';
      document.body.appendChild(a); a.click(); a.remove();
    } catch (err) { console.error(err); }
  }

  /* ---------------- 生命周期 ---------------- */

  onMount(() => {
    stage = new Konva.Stage({ container, width: container.clientWidth, height: container.clientHeight });
    bgLayer = new Konva.Layer();
    baseLayer = new Konva.Layer();
    laneLayer = new Konva.Layer();
    guideLayer = new Konva.Layer();
    arrowLayer = new Konva.Layer();
    fxLayer = new Konva.Layer();
    stage.add(bgLayer, baseLayer, laneLayer, guideLayer, arrowLayer, fxLayer);

    const bgRect = new Konva.Rect({ x: 0, y: 0, width: container.clientWidth, height: container.clientHeight, fill: '#eef1f5', listening: false });
    bgLayer.add(bgRect);
    bgLayer.draw();

    stage.on('mousedown', onStageMouseDown);
    stage.on('mousemove', (e) => {
      const evt = e.evt;
      const sp = pointerScreen(evt);
      const wp = screenToWorld(sp.x, sp.y);
      const p = get(project);
      const ns = nearestStation(p.alignment, wp);
      cursor.set({ x: +wp.x.toFixed(2), y: +wp.y.toFixed(2), s: +ns.s.toFixed(2), inside: true });
      if (get(ui).tool === 'hatch-draw') { draftMouse = wp; renderFx(); }
    });
    stage.on('mouseleave', () => cursor.update((c) => ({ ...c, inside: false })));

    wheelHandler = (e) => {
      e.preventDefault();
      const r = container.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0012));
    };
    container.addEventListener('wheel', wheelHandler, { passive: false });

    ctxMenuHandler = (e) => e.preventDefault();
    container.addEventListener('contextmenu', ctxMenuHandler);

    keyDownHandler = (e) => {
      const tag = document.activeElement?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
      if (e.key === ' ') { spaceDown = true; e.preventDefault(); return; }
      if (typing) return;
      const u = get(ui);
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (u.selectedIds.length) { deleteMarks(u.selectedIds); }
      } else if (e.key === 'Escape') {
        if (draftPts.length) { draftPts = []; draftMouse = null; renderFx(); }
        else { clearSelection(); setTool('select'); }
      } else if (e.key.toLowerCase() === 'v') setTool('select');
      else if (e.key.toLowerCase() === 'a') setTool('arrow-add');
      else if (e.key.toLowerCase() === 'h') setTool('hatch-draw');
      else if (e.key === 'Enter' && u.tool === 'hatch-draw') finishDraft();
      else if (e.key.startsWith('Arrow')) {
        const step = e.shiftKey ? 2 : 0.5;
        const d = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[e.key];
        if (d && u.selectedIds.length) { nudgeSelected(d[0], d[1]); e.preventDefault(); }
      }
    };
    keyUpHandler = (e) => { if (e.key === ' ') spaceDown = false; };
    window.addEventListener('keydown', keyDownHandler);
    window.addEventListener('keyup', keyUpHandler);

    ro = new ResizeObserver(() => {
      const w = container.clientWidth, h = container.clientHeight;
      stage.size({ width: w, height: h });
      bgRect.width(w); bgRect.height(h);
      renderAll();
    });
    ro.observe(container);

    unsubs.push(project.subscribe(() => scheduleRender()));
    unsubs.push(ui.subscribe(() => scheduleRender()));
    unsubs.push(view.subscribe(() => { applyView(); stage.batchDraw(); renderFx(); }));

    stage.on('dblclick', () => {
      if (get(ui).tool === 'hatch-draw' && draftPts.length >= 3) finishDraft();
    });

    // 注册命令式 API
    canvasApi.fit = fitView;
    canvasApi.zoomBy = (f) => zoomAt(container.clientWidth / 2, container.clientHeight / 2, f);
    canvasApi.focusMark = focusMark;
    canvasApi.focusSegment = focusSegment;
    canvasApi.finishHatchDraft = finishDraft;
    canvasApi.cancelHatchDraft = () => { draftPts = []; draftMouse = null; setTool('select'); renderFx(); };
    canvasApi.exportPng = exportPng;

    renderAll();
    // 调试/冒烟测试桥接
    if (typeof window !== 'undefined') {
      window.__ramp = {
        stage, canvasApi,
        getProject: () => get(project),
        getUi: () => get(ui),
        getView: () => get(view),
        getCursor: () => get(cursor)
      };
      window.__errs = window.__errs || [];
      window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
    }
    // 初始聚焦默认选中的圆曲线段（缓和/圆曲线接缝对照区）
    setTimeout(() => focusSegment(get(ui).selectedSegmentId || 'seg-circle', 11), 80);
  });

  onDestroy(() => {
    unsubs.forEach((u) => u());
    cancelAnimationFrame(rafView);
    ro?.disconnect();
    container?.removeEventListener('wheel', wheelHandler);
    container?.removeEventListener('contextmenu', ctxMenuHandler);
    window.removeEventListener('keydown', keyDownHandler);
    window.removeEventListener('keyup', keyUpHandler);
    stage?.destroy();
  });
</script>

<div class="canvas-wrap" bind:this={container}>
  <div class="canvas-hint">
    {#if $ui.tool === 'arrow-add'}
      点击画布任意位置插入导向箭头（自动吸附桩号与切线），按 <b>A</b> 切换、<b>Esc</b> 退出
    {:else if $ui.tool === 'hatch-draw'}
      依次点击绘制渠化区边界，<b>双击/回车</b> 完成，点击首点闭合，<b>Esc</b> 取消
    {:else}
      左键空白处框选 · 拖动标线整体平移 · 拖青色端点改起终点 · 拖黄色顶点改渠化边界 · 滚轮缩放 · 右键/中键/空格拖动平移 · <b>Del</b> 删除
    {/if}
  </div>
</div>
