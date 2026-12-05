import {
  Canvas,
  Circle,
  FabricImage,
  FabricObject,
  Line as FLine,
  Polyline as FPolyline,
  Rect,
  Text as FabricText,
} from 'fabric';
import { actions, state } from '../store';
import { getPalette } from '../model/palettes';
import { PXM, SNAP_MM, buildParametricDieline, getFace, pointsToPathD } from '../model/dieline';
import { productDataUrl, PRODUCT_VB } from '../lib/productSvg';
import { elementDocSvg } from '../lib/elementSvg';
import type { DielineModel, FaceId, LayoutElement } from '../model/types';

const S = PXM; // 场景坐标 px / mm

type RhCorner = 'tl' | 'tr' | 'bl' | 'br';

interface ObjMeta {
  role?: 'window' | 'product' | 'element' | 'rhandle' | 'facehit';
  elementId?: string;
  faceId?: FaceId;
  rh?: RhCorner;
}

const metaMap = new WeakMap<FabricObject, ObjMeta>();
function setMeta(o: FabricObject, m: ObjMeta): void {
  metaMap.set(o, m);
}
function metaOf(o: FabricObject | undefined | null): ObjMeta {
  return o ? metaMap.get(o) ?? {} : {};
}

interface ElementEntry {
  obj: FabricImage;
  sig: string;
}

export class UnfoldController {
  readonly canvas: Canvas;
  private wrap: HTMLElement;
  private ro: ResizeObserver;
  model: DielineModel;

  private paper: Rect | null = null;
  private faceHits = new Map<FaceId, Rect>();
  private creaseObjs = new Map<string, FLine>();
  private annotationLayer: FabricObject[] = [];
  private productObj: FabricImage | null = null;
  private productSig = '';
  private elementObjs = new Map<string, ElementEntry>();
  private winObj: Rect | null = null;
  private rHandles: Partial<Record<RhCorner, Circle>> = {};
  private tempGuides: FLine[] = [];
  private rubber: Rect | null = null;

  private drawing = false;
  private drawStartMM: { x: number; y: number } | null = null;
  private panning = false;
  private panLast = { x: 0, y: 0 };
  private panMoved = false;
  private interacting: FabricObject | null = null;
  private rhDragging: RhCorner | null = null;
  private rafQueued = false;
  private keyHandler: (e: KeyboardEvent) => void;
  private destroyed = false;

  constructor(canvasEl: HTMLCanvasElement, wrap: HTMLElement, model: DielineModel) {
    this.wrap = wrap;
    this.model = model;
    this.canvas = new Canvas(canvasEl, {
      selection: false,
      preserveObjectStacking: true,
      backgroundColor: '#e7e9ee',
      enableRetinaScaling: true,
    });
    this.canvas.setDimensions({ width: wrap.clientWidth || 900, height: wrap.clientHeight || 700 });

    this.keyHandler = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keyHandler);

    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(wrap);

    this.bindEvents();
    this.buildStatic(model);
    this.fit();
  }

  // ---------- 坐标工具 ----------
  private sceneFromNative(e: MouseEvent | PointerEvent | WheelEvent): { x: number; y: number } {
    const el = this.canvas.upperCanvasEl;
    const rect = el.getBoundingClientRect();
    const vx = e.clientX - rect.left;
    const vy = e.clientY - rect.top;
    const vt = this.canvas.viewportTransform;
    return { x: (vx - vt[4]) / vt[0], y: (vy - vt[5]) / vt[3] };
  }

  private mmFromScene(p: { x: number; y: number }) {
    return { x: p.x / S, y: p.y / S };
  }

  private frontRect() {
    return getFace(this.model, 'front').rect;
  }

  // ---------- 静态刀线层 ----------
  private buildStatic(model: DielineModel) {
    this.model = model;
    this.canvas.clear();
    this.faceHits.clear();
    this.creaseObjs.clear();
    this.annotationLayer = [];
    this.elementObjs.clear();
    this.productObj = null;
    this.productSig = '';
    this.winObj = null;
    this.rHandles = {};
    this.tempGuides = [];

    // 纸张底板
    this.paper = new Rect({
      left: 0,
      top: 0,
      width: model.sheetW * S,
      height: model.sheetH * S,
      fill: '#ffffff',
      stroke: '#c9ccd6',
      strokeWidth: 1,
      selectable: false,
      evented: false,
    });
    this.canvas.add(this.paper);

    // 面命中区（用于点选面 / 添加元素目标）
    for (const f of model.faces) {
      const hit = new Rect({
        left: f.rect.x * S,
        top: f.rect.y * S,
        width: f.rect.w * S,
        height: f.rect.h * S,
        fill: 'rgba(255,255,255,0.001)',
        selectable: false,
        evented: true,
        strokeWidth: 0,
      });
      setMeta(hit, { role: 'facehit', faceId: f.id });
      this.faceHits.set(f.id, hit);
      this.canvas.add(hit);
    }

    // 刀线
    for (const c of model.cuts) {
      const pts = c.points.map(([x, y]) => ({ x: x * S, y: y * S }));
      const pl = new FPolyline(pts, {
        stroke: '#d23b2a',
        strokeWidth: 1.3,
        fill: 'rgba(0,0,0,0)',
        selectable: false,
        evented: false,
        strokeLinejoin: 'round',
        strokeLinecap: 'round',
      });
      this.canvas.add(pl);
    }

    // 折线
    for (const l of model.lines) {
      const line = new FLine([l.x1 * S, l.y1 * S, l.x2 * S, l.y2 * S], {
        stroke: '#1f6feb',
        strokeWidth: 1.1,
        strokeDashArray: [7, 4],
        selectable: false,
        evented: false,
      });
      this.creaseObjs.set(l.id, line);
      this.canvas.add(line);
    }

    this.buildAnnotations();
    this.canvas.requestRenderAll();
  }

  private buildAnnotations() {
    const model = this.model;
    if (!state.showAnnotations) return;
    // 面名标签
    for (const f of model.faces) {
      if (!f.main && f.id !== 'glue') continue;
      const t = makeLabel(`${f.name} ${Math.round(f.rect.w)}×${Math.round(f.rect.h)}${f.orderLabel ? `  折${f.orderLabel}` : ''}`, {
        fontSize: 13,
        color: '#374151',
        bg: 'rgba(255,255,255,0.82)',
        bold: true,
      });
      t.set({
        left: f.rect.x * S + 6,
        top: f.rect.y * S + 6,
        selectable: false,
        evented: false,
      });
      this.annotationLayer.push(t);
      this.canvas.add(t);
    }
    // 折叠顺序徽标
    const badged = new Set<string>();
    for (const l of model.lines) {
      if (!l.step || l.id.includes('dust')) continue;
      const key = `${l.step}-${Math.round((l.x1 + l.x2) / 2)}`;
      if (badged.has(key)) continue;
      badged.add(key);
      const cx = ((l.x1 + l.x2) / 2) * S;
      const cy = ((l.y1 + l.y2) / 2) * S;
      const badge = new Circle({
        left: cx - 11,
        top: cy - 11,
        radius: 11,
        fill: '#1f6feb',
        selectable: false,
        evented: false,
        originX: 'left',
        originY: 'top',
      });
      const txt = makeLabel(String(l.step), { fontSize: 15, color: '#ffffff', bold: true, bare: true });
      txt.set({ left: cx - 6, top: cy - 9, selectable: false, evented: false });
      this.annotationLayer.push(badge, txt);
      this.canvas.add(badge);
      this.canvas.add(txt);
    }
    // 正面中心辅助线
    if (state.showGuides) {
      const f = this.frontRect();
      const cx = (f.x + f.w / 2) * S;
      const cy = (f.y + f.h / 2) * S;
      const v = new FLine([cx, f.y * S, cx, (f.y + f.h) * S], {
        stroke: '#9aa4b8', strokeWidth: 0.8, strokeDashArray: [3, 5], selectable: false, evented: false, opacity: 0.7,
      });
      const h = new FLine([f.x * S, cy, (f.x + f.w) * S, cy], {
        stroke: '#9aa4b8', strokeWidth: 0.8, strokeDashArray: [3, 5], selectable: false, evented: false, opacity: 0.7,
      });
      this.annotationLayer.push(v, h);
      this.canvas.add(v, h);
    }
  }

  // ---------- 事件绑定 ----------
  private bindEvents() {
    this.canvas.on('mouse:down', (opt) => this.onMouseDown(opt));
    this.canvas.on('mouse:move', (opt) => this.onMouseMove(opt));
    this.canvas.on('mouse:up', () => this.onMouseUp());
    this.canvas.on('mouse:wheel', (opt) => this.onWheel(opt));
    this.canvas.on('object:moving', (opt) => this.onObjectMoving(opt));
    this.canvas.on('object:scaling', (opt) => this.onObjectScaling(opt));
    this.canvas.on('object:modified', (opt) => this.onObjectModified(opt));
    this.canvas.on('selection:created', () => this.syncSelectionFromCanvas());
    this.canvas.on('selection:updated', () => this.syncSelectionFromCanvas());
    this.canvas.on('selection:cleared', () => {
      if (state.selection) actions.select(null);
    });
  }

  private onWheel(opt: any) {
    const e = opt.e as WheelEvent;
    e.preventDefault?.();
    const p = this.sceneFromNative(e);
    const vt = this.canvas.viewportTransform;
    const z = vt[0];
    const nz = Math.max(0.25, Math.min(6, z * Math.exp(-e.deltaY * 0.0012)));
    // 以光标为锚缩放：光标处场景点不变
    const sx = p.x;
    const sy = p.y;
    const cssX = e.clientX - this.canvas.upperCanvasEl.getBoundingClientRect().left;
    const cssY = e.clientY - this.canvas.upperCanvasEl.getBoundingClientRect().top;
    vt[0] = nz;
    vt[3] = nz;
    vt[4] = cssX - sx * nz;
    vt[5] = cssY - sy * nz;
    this.canvas.setViewportTransform(vt);
    this.canvas.requestRenderAll();
  }

  // ---------- 鼠标交互 ----------
  private onMouseDown(opt: any) {
    const e = opt.e as PointerEvent;
    const scene = this.sceneFromNative(e);
    const mm = this.mmFromScene(scene);
    const target = opt.target as FabricObject | undefined;

    // 中键或空白处 -> 平移
    if (e.button === 1 || (!target && state.tool === 'select')) {
      this.panning = true;
      this.panMoved = false;
      this.panLast = { x: e.clientX, y: e.clientY };
      this.canvas.defaultCursor = 'grabbing';
      return;
    }

    // 开窗工具：在正面拖矩形
    if (state.tool === 'window') {
      const f = this.frontRect();
      if (mm.x < f.x - 5 || mm.x > f.x + f.w + 5 || mm.y < f.y - 5 || mm.y > f.y + f.h + 5) {
        actions.setStatus('请在「正面」区域内拖出开窗矩形');
        return;
      }
      this.drawing = true;
      this.drawStartMM = mm;
      const p0 = { x: mm.x * S, y: mm.y * S };
      this.rubber = new Rect({
        left: p0.x,
        top: p0.y,
        width: 0,
        height: 0,
        fill: 'rgba(124,58,237,0.12)',
        stroke: '#7c3aed',
        strokeWidth: 1.6,
        strokeDashArray: [6, 4],
        selectable: false,
        evented: false,
      });
      this.canvas.add(this.rubber);
      return;
    }

    // 点中面命中区 -> 选中面
    const faceId = metaOf(target).faceId as FaceId | undefined;
    if (faceId) {
      actions.select({ kind: 'face', face: faceId });
    }
  }

  private onMouseMove(opt: any) {
    const e = opt.e as PointerEvent;
    if (this.panning) {
      const dx = e.clientX - this.panLast.x;
      const dy = e.clientY - this.panLast.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.panMoved = true;
      const vt = this.canvas.viewportTransform;
      vt[4] += dx;
      vt[5] += dy;
      this.panLast = { x: e.clientX, y: e.clientY };
      this.canvas.setViewportTransform(vt);
      this.canvas.requestRenderAll();
      return;
    }
    if (this.drawing && this.rubber && this.drawStartMM) {
      const scene = this.sceneFromNative(e);
      const cur = this.mmFromScene(scene);
      const a = this.drawStartMM;
      const x1 = Math.min(a.x, cur.x);
      const y1 = Math.min(a.y, cur.y);
      const x2 = Math.max(a.x, cur.x);
      const y2 = Math.max(a.y, cur.y);
      const snapped = this.snapCreateRect(x1, y1, x2 - x1, y2 - y1);
      this.rubber.set({
        left: snapped.x * S,
        top: snapped.y * S,
        width: Math.max(0, snapped.w * S),
        height: Math.max(0, snapped.h * S),
      });
      this.canvas.requestRenderAll();
    }
  }

  private onMouseUp() {
    if (this.panning) {
      const wasClick = !this.panMoved;
      this.panning = false;
      this.canvas.defaultCursor = state.tool === 'window' ? 'crosshair' : 'default';
      if (wasClick) actions.select(null);
      return;
    }
    if (this.drawing) {
      this.drawing = false;
      const r = this.rubber;
      this.rubber = null;
      this.clearTempGuides();
      if (r) {
        const wMM = r.width / S;
        const hMM = r.height / S;
        const f = this.frontRect();
        let lx = r.left / S - f.x;
        let ly = r.top / S - f.y;
        this.canvas.remove(r);
        if (wMM < 4 || hMM < 4) {
          // 单击：在点击处放默认窗
          const cx = lx + wMM / 2;
          const cy = ly + hMM / 2;
          const dw = Math.min(62, f.w * 0.55);
          const dh = Math.min(78, f.h * 0.46);
          lx = Math.max(2, Math.min(cx - dw / 2, f.w - dw - 2));
          ly = Math.max(2, Math.min(cy - dh / 2, f.h - dh - 2));
          actions.addWindow({ x: Math.round(lx), y: Math.round(ly), w: Math.round(dw), h: Math.round(dh), r: 10 });
        } else {
          actions.addWindow({
            x: Math.round(lx * 10) / 10,
            y: Math.round(ly * 10) / 10,
            w: Math.round(wMM * 10) / 10,
            h: Math.round(hMM * 10) / 10,
            r: Math.min(12, wMM / 4, hMM / 4),
          });
        }
      }
    }
  }

  // ---------- 对象变换 ----------
  private onObjectMoving(opt: any) {
    const obj = opt.target as FabricObject;
    const meta = metaOf(obj);
    const role = meta.role;
    const rh = meta.rh;

    if (rh) {
      this.rhDragging = rh;
      this.updateRadiusFromHandle(rh, obj as Circle);
      return;
    }
    if (role === 'window') {
      this.interacting = obj;
      const f = this.frontRect();
      let lx = obj.left / S - f.x;
      let ly = obj.top / S - f.y;
      const w = (obj.width as number);
      const h = obj.height as number;
      // 移动吸附
      const snapped = this.snapMove(lx, ly, w / S, h / S);
      if (snapped.x !== lx || snapped.y !== ly) {
        obj.set({ left: (f.x + snapped.x) * S, top: (f.y + snapped.y) * S });
      }
      actions.updateWindow({ x: round1(snapped.x), y: round1(snapped.y) });
      this.positionRHandles();
      this.canvas.requestRenderAll();
      return;
    }
    if (role === 'product') {
      this.interacting = obj;
      const f = this.frontRect();
      actions.updateProduct({ lx: round1(obj.left / S - f.x), ly: round1(obj.top / S - f.y) });
      return;
    }
    if (role === 'element') {
      this.interacting = obj;
      const id = meta.elementId as string;
      const e = state.elements.find((x) => x.id === id);
      if (!e) return;
      const face = this.model.faces.find((f) => f.id === e.face)!;
      // center origin
      actions.updateElement(id, {
        lx: round1(obj.left / S - face.rect.x - e.w / 2),
        ly: round1(obj.top / S - face.rect.y - e.h / 2),
      });
    }
  }

  private onObjectScaling(opt: any) {
    const obj = opt.target as FabricObject;
    const role = metaOf(obj).role;
    if (role === 'window' && state.window) {
      this.interacting = obj;
      const f = this.frontRect();
      const w = (obj.width as number) * obj.scaleX / S;
      const h = (obj.height as number) * obj.scaleY / S;
      const x = obj.left / S - f.x;
      const y = obj.top / S - f.y;
      const r = Math.min(state.window.r, w / 2, h / 2);
      actions.updateWindow({ x: round1(x), y: round1(y), w: round1(w), h: round1(h), r: round1(r) });
      this.positionRHandles();
      this.canvas.requestRenderAll();
    } else if (role === 'product') {
      this.interacting = obj;
    } else if (role === 'element') {
      this.interacting = obj;
    }
  }

  private onObjectModified(opt: any) {
    const obj = opt.target as FabricObject;
    const meta = metaOf(obj);
    const role = meta.role;
    this.interacting = null;
    this.rhDragging = null;
    this.clearTempGuides();

    if (role === 'rhandle') {
      actions.select({ kind: 'window' });
      if (this.winObj) this.canvas.setActiveObject(this.winObj);
      return;
    }
    if (role === 'window') {
      const f = this.frontRect();
      const w = ((obj.width as number) * obj.scaleX) / S;
      const h = ((obj.height as number) * obj.scaleY) / S;
      const x = obj.left / S - f.x;
      const y = obj.top / S - f.y;
      const r = Math.min(state.window?.r ?? 10, w / 2, h / 2);
      obj.set({
        left: (f.x + x) * S,
        top: (f.y + y) * S,
        width: w * S,
        height: h * S,
        scaleX: 1,
        scaleY: 1,
        rx: r * S,
        ry: r * S,
      });
      actions.updateWindow({ x: round1(x), y: round1(y), w: round1(w), h: round1(h), r: round1(r) });
      this.positionRHandles();
    } else if (role === 'product') {
      const f = this.frontRect();
      const vb = PRODUCT_VB[state.product.type];
      const nw = (vb.w * obj.scaleX) / S;
      const nh = (vb.h * obj.scaleY) / S;
      const lx = obj.left / S - f.x;
      const ly = obj.top / S - f.y;
      obj.set({ scaleX: 1, scaleY: 1 });
      actions.updateProduct({ w: round1(nw), h: round1(nh), lx: round1(lx), ly: round1(ly) });
    } else if (role === 'element') {
      const id = meta.elementId as string;
      const e = state.elements.find((x) => x.id === id);
      if (e) {
        // 图像基准缩放为 S（1mm = S 场景px），当前 scale 是在 S 之上的倍率
        const nw = (e.w * obj.scaleX) / S;
        const nh = (e.h * obj.scaleY) / S;
        const face = this.model.faces.find((f) => f.id === e.face)!;
        const cx = obj.left / S - face.rect.x;
        const cy = obj.top / S - face.rect.y;
        const rotate = Math.round(obj.angle);
        actions.updateElement(id, {
          w: round1(nw),
          h: round1(nh),
          lx: round1(cx - nw / 2),
          ly: round1(cy - nh / 2),
          rotate,
        });
      }
    }
    this.canvas.requestRenderAll();
  }

  private syncSelectionFromCanvas() {
    const active = this.canvas.getActiveObject();
    if (!active) return;
    const meta = metaOf(active);
    if (meta.role === 'window') actions.select({ kind: 'window' });
    else if (meta.role === 'product') actions.select({ kind: 'product' });
    else if (meta.role === 'element') actions.select({ kind: 'element', id: meta.elementId! });
  }

  // ---------- 圆角手柄 ----------
  private ensureRHandles() {
    const corners: RhCorner[] = ['tl', 'tr', 'bl', 'br'];
    for (const c of corners) {
      if (!this.rHandles[c]) {
        const h = new Circle({
          radius: 8,
          fill: '#7c3aed',
          stroke: '#ffffff',
          strokeWidth: 2,
          selectable: true,
          evented: true,
          hasControls: false,
          originX: 'center',
          originY: 'center',
          hoverCursor: 'pointer',
        });
        setMeta(h, { role: 'rhandle', rh: c });
        this.rHandles[c] = h;
        this.canvas.add(h);
      }
      const h = this.rHandles[c]!;
      const visible = state.selection?.kind === 'window' && !!state.window && state.tool === 'select';
      h.visible = visible;
      h.evented = visible;
      h.selectable = visible;
    }
    this.positionRHandles();
  }

  private positionRHandles() {
    const win = state.window;
    if (!win || !this.winObj) return;
    const f = this.frontRect();
    const x0 = f.x + win.x;
    const y0 = f.y + win.y;
    const r = win.r;
    const pos: Record<RhCorner, { x: number; y: number }> = {
      tl: { x: x0 + r, y: y0 + r },
      tr: { x: x0 + win.w - r, y: y0 + r },
      bl: { x: x0 + r, y: y0 + win.h - r },
      br: { x: x0 + win.w - r, y: y0 + win.h - r },
    };
    (Object.keys(pos) as RhCorner[]).forEach((c) => {
      const h = this.rHandles[c];
      if (h && this.rhDragging !== c) h.set({ left: pos[c].x * S, top: pos[c].y * S });
    });
  }

  private updateRadiusFromHandle(corner: RhCorner, obj: Circle) {
    const win = state.window;
    if (!win) return;
    const f = this.frontRect();
    const hx = obj.left / S;
    const hy = obj.top / S;
    const x0 = f.x + win.x;
    const y0 = f.y + win.y;
    const maxR = Math.min(win.w, win.h) / 2;
    let r = 0;
    if (corner === 'tl') r = ((hx - x0) + (hy - y0)) / 2;
    else if (corner === 'tr') r = ((x0 + win.w - hx) + (hy - y0)) / 2;
    else if (corner === 'bl') r = ((hx - x0) + (y0 + win.h - hy)) / 2;
    else r = ((x0 + win.w - hx) + (y0 + win.h - hy)) / 2;
    r = Math.max(0, Math.min(maxR, r));
    if (this.winObj) this.winObj.set({ rx: r * S, ry: r * S });
    actions.updateWindow({ r: round1(r) });
    // 其余手柄跟随（被拖手柄保持 Fabric 位置）
    this.positionRHandles();
    this.canvas.requestRenderAll();
  }

  // ---------- 吸附 ----------
  private snapTargets() {
    const p = state.product;
    return {
      v: [0, state.dims.W / 2, state.dims.W, p.lx, p.lx + p.w, p.lx + p.w / 2],
      h: [0, state.dims.H / 2, state.dims.H, p.ly, p.ly + p.h, p.ly + p.h / 2],
    };
  }

  /** 移动吸附：返回调整后的本地 x/y（窗口左上角），并绘制参考线 */
  private snapMove(x: number, y: number, w: number, h: number): { x: number; y: number } {
    if (!state.snapEnabled) {
      this.clearTempGuides();
      return { x, y };
    }
    const t = this.snapTargets();
    this.clearTempGuides();
    let nx = x;
    let ny = y;
    // 左边 / 右边 / 中心 分别找最近竖目标
    const trySnapAxis = (edges: number[], targets: number[], axis: 'v' | 'h') => {
      let best: { delta: number; target: number; edge: number } | null = null;
      for (const edge of edges) {
        for (const tg of targets) {
          const delta = tg - edge;
          if (Math.abs(delta) <= SNAP_MM && (!best || Math.abs(delta) < Math.abs(best.delta))) {
            best = { delta, target: tg, edge };
          }
        }
      }
      return best;
    };
    const bv = trySnapAxis([x, x + w, x + w / 2], t.v, 'v');
    if (bv) {
      nx = x + bv.delta;
      this.addGuideLine('v', bv.target);
    }
    const bh = trySnapAxis([y, y + h, y + h / 2], t.h, 'h');
    if (bh) {
      ny = y + bh.delta;
      this.addGuideLine('h', bh.target);
    }
    return { x: nx, y: ny };
  }

  private snapCreateRect(x: number, y: number, w: number, h: number) {
    // 创建时把四边吸附到正面刀线/中线
    if (!state.snapEnabled) return { x, y, w, h };
    const t = this.snapTargets();
    let nx = x;
    let ny = y;
    let nw = w;
    let nh = h;
    this.clearTempGuides();
    const snapEdge = (edge: number, targets: number[]): { delta: number; target: number } | null => {
      let best: { delta: number; target: number } | null = null;
      for (const tg of targets) {
        const d = tg - edge;
        if (Math.abs(d) <= SNAP_MM && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, target: tg };
      }
      return best;
    };
    const left = snapEdge(x, t.v);
    if (left) {
      nx = x + left.delta;
      nw = w - left.delta;
      this.addGuideLine('v', left.target);
    }
    const right = snapEdge(x + w, t.v);
    if (right) {
      nw = (right.target - nx);
      this.addGuideLine('v', right.target);
    }
    const top = snapEdge(y, t.h);
    if (top) {
      ny = y + top.delta;
      nh = h - top.delta;
      this.addGuideLine('h', top.target);
    }
    const bottom = snapEdge(y + h, t.h);
    if (bottom) {
      nh = bottom.target - ny;
      this.addGuideLine('h', bottom.target);
    }
    return { x: nx, y: ny, w: Math.max(2, nw), h: Math.max(2, nh) };
  }

  private addGuideLine(axis: 'v' | 'h', targetLocal: number) {
    const f = this.frontRect();
    let line: FLine;
    if (axis === 'v') {
      const xx = (f.x + targetLocal) * S;
      line = new FLine([xx, f.y * S, xx, (f.y + f.h) * S], {
        stroke: '#f59e0b', strokeWidth: 1.4, strokeDashArray: [6, 4], selectable: false, evented: false,
      });
    } else {
      const yy = (f.y + targetLocal) * S;
      line = new FLine([f.x * S, yy, (f.x + f.w) * S, yy], {
        stroke: '#f59e0b', strokeWidth: 1.4, strokeDashArray: [6, 4], selectable: false, evented: false,
      });
    }
    this.tempGuides.push(line);
    this.canvas.add(line);
  }

  private clearTempGuides() {
    for (const g of this.tempGuides) this.canvas.remove(g);
    this.tempGuides = [];
  }

  // ---------- 状态同步（Solid effect 调用） ----------
  sync(model: DielineModel) {
    if (this.destroyed) return;
    const modelChanged = model !== this.model;
    if (modelChanged) {
      this.buildStatic(model);
      this.fit();
    }
    this.canvas.defaultCursor = state.tool === 'window' ? 'crosshair' : 'default';
    this.syncAnnotationsVisibility();
    this.syncFoldHighlight();
    this.syncProduct();
    this.syncElements();
    this.syncWindow();
    this.ensureRHandles();
    this.syncSelection();
    this.canvas.requestRenderAll();
  }

  private syncAnnotationsVisibility() {
    for (const o of this.annotationLayer) o.visible = state.showAnnotations;
    // 中心辅助线属于 annotationLayer，随开关
  }

  private syncFoldHighlight() {
    const step = state.foldStep;
    const group = step != null ? this.model.foldGroups.find((g) => g.step === step) : null;
    const ids = new Set(group?.lineIds ?? []);
    for (const [id, line] of this.creaseObjs) {
      if (step == null) {
        line.set({ stroke: '#1f6feb', strokeWidth: 1.1, opacity: 1 });
      } else if (ids.has(id)) {
        line.set({ stroke: '#f59e0b', strokeWidth: 2.6, opacity: 1 });
      } else {
        line.set({ stroke: '#1f6feb', strokeWidth: 1.0, opacity: 0.35 });
      }
    }
  }

  private paletteSig() {
    const p = getPalette(state.paletteId, state.customPaper, state.customBrand);
    return JSON.stringify(p);
  }

  private async syncProduct() {
    const p = getPalette(state.paletteId, state.customPaper, state.customBrand);
    const sig = `${state.product.type}|${this.paletteSig()}`;
    const f = this.frontRect();
    if (!this.productObj || this.productSig !== sig) {
      const url = productDataUrl(state.product.type, p);
      const img = await FabricImage.fromURL(url, {});
      img.set({
        left: (f.x + state.product.lx) * S,
        top: (f.y + state.product.ly) * S,
        width: PRODUCT_VB[state.product.type].w,
        height: PRODUCT_VB[state.product.type].h,
        scaleX: (state.product.w * S) / PRODUCT_VB[state.product.type].w,
        scaleY: (state.product.h * S) / PRODUCT_VB[state.product.type].h,
        selectable: state.tool === 'select',
        evented: state.tool === 'select',
        hasControls: true,
        lockRotation: true,
        lockUniScaling: true,
        cornerSize: 11,
        cornerColor: '#ffffff',
        cornerStrokeColor: '#0ea5e9',
        borderColor: '#0ea5e9',
        transparentCorners: false,
      });
      setMeta(img, { role: 'product' });
      if (this.productObj) this.canvas.remove(this.productObj);
      this.productObj = img;
      this.productSig = sig;
      this.canvas.add(img);
      this.restackTop();
      this.canvas.requestRenderAll();
      return;
    }
    if (this.interacting === this.productObj) return;
    const img = this.productObj;
    img.set({
      left: (f.x + state.product.lx) * S,
      top: (f.y + state.product.ly) * S,
      scaleX: (state.product.w * S) / PRODUCT_VB[state.product.type].w,
      scaleY: (state.product.h * S) / PRODUCT_VB[state.product.type].h,
      selectable: state.tool === 'select',
      evented: state.tool === 'select',
    });
  }

  private async syncElements() {
    const p = getPalette(state.paletteId, state.customPaper, state.customBrand);
    const live = new Set<string>();
    for (const e of state.elements) {
      live.add(e.id);
      const face = this.model.faces.find((f) => f.id === e.face);
      if (!face) continue;
      const sig = `${e.kind}|${e.text}|${e.size}|${e.colorRole}|${e.w}|${e.h}|${state.paletteId}|${state.customPaper}|${state.customBrand}`;
      const entry = this.elementObjs.get(e.id);
      if (!entry || entry.sig !== sig) {
        const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(elementDocSvg(e, p))}`;
        const img = await FabricImage.fromURL(url, {}, {
          left: (face.rect.x + e.lx) * S,
          top: (face.rect.y + e.ly) * S,
        });
        img.set({
          scaleX: S,
          scaleY: S,
          angle: e.rotate,
          originX: 'center',
          originY: 'center',
          left: (face.rect.x + e.lx + e.w / 2) * S,
          top: (face.rect.y + e.ly + e.h / 2) * S,
          selectable: state.tool === 'select',
          evented: state.tool === 'select',
          cornerSize: 9,
          cornerColor: '#ffffff',
          cornerStrokeColor: '#7c3aed',
          borderColor: '#7c3aed',
          transparentCorners: false,
        });
        setMeta(img, { role: 'element', elementId: e.id });
        if (entry) {
          this.canvas.remove(entry.obj);
          this.elementObjs.delete(e.id);
        }
        this.elementObjs.set(e.id, { obj: img, sig });
        this.canvas.add(img);
        this.canvas.bringObjectToFront(img);
        this.restackTop();
        this.canvas.requestRenderAll();
        continue;
      }
      if (this.interacting === entry.obj) continue;
      entry.obj.set({
        left: (face.rect.x + e.lx + e.w / 2) * S,
        top: (face.rect.y + e.ly + e.h / 2) * S,
        scaleX: S,
        scaleY: S,
        angle: e.rotate,
        selectable: state.tool === 'select',
        evented: state.tool === 'select',
      });
    }
    for (const [id, entry] of [...this.elementObjs]) {
      if (!live.has(id)) {
        this.canvas.remove(entry.obj);
        this.elementObjs.delete(id);
      }
    }
  }

  private syncWindow() {
    const win = state.window;
    const f = this.frontRect();
    if (!win) {
      if (this.winObj) {
        this.canvas.remove(this.winObj);
        this.winObj = null;
      }
      return;
    }
    if (!this.winObj) {
      this.winObj = new Rect({
        left: (f.x + win.x) * S,
        top: (f.y + win.y) * S,
        width: win.w * S,
        height: win.h * S,
        rx: win.r * S,
        ry: win.r * S,
        fill: 'rgba(210,59,42,0.07)',
        stroke: '#d23b2a',
        strokeWidth: 1.5,
        selectable: true,
        evented: true,
        hasControls: true,
        lockRotation: true,
        cornerSize: 11,
        cornerColor: '#ffffff',
        cornerStrokeColor: '#d23b2a',
        borderColor: '#d23b2a',
        transparentCorners: false,
        padding: 4,
      });
      setMeta(this.winObj, { role: 'window' });
      this.winObj.setControlsVisibility({ mtr: false });
      this.canvas.add(this.winObj);
      this.canvas.bringObjectToFront(this.winObj);
    }
    if (this.interacting === this.winObj) return;
    this.winObj.set({
      left: (f.x + win.x) * S,
      top: (f.y + win.y) * S,
      width: win.w * S,
      height: win.h * S,
      rx: win.r * S,
      ry: win.r * S,
      scaleX: 1,
      scaleY: 1,
      visible: true,
      selectable: state.tool === 'select',
      evented: state.tool === 'select',
    });
    this.winObj.stroke = state.selection?.kind === 'window' ? '#b91c1c' : '#d23b2a';
    this.restackTop();
  }

  private restackTop() {
    if (this.winObj) this.canvas.bringObjectToFront(this.winObj);
    for (const c of ['tl', 'tr', 'bl', 'br'] as RhCorner[]) {
      const h = this.rHandles[c];
      if (h && h.visible) this.canvas.bringObjectToFront(h);
    }
  }

  private syncSelection() {
    // 正在拖圆角手柄时不要把活动对象切回窗口
    const activeNow = this.canvas.getActiveObject();
    if (this.rhDragging || metaOf(activeNow).role === 'rhandle') return;
    const sel = state.selection;
    let target: FabricObject | null = null;
    if (sel?.kind === 'window') target = this.winObj;
    else if (sel?.kind === 'product') target = this.productObj;
    else if (sel?.kind === 'element') target = this.elementObjs.get(sel.id)?.obj ?? null;
    const active = this.canvas.getActiveObject();
    if (target) {
      if (active !== target) this.canvas.setActiveObject(target);
    } else if (active) {
      this.canvas.discardActiveObject();
    }
  }

  // ---------- 视图 ----------
  fit() {
    const cw = this.wrap.clientWidth || 900;
    const ch = this.wrap.clientHeight || 700;
    const pw = this.model.sheetW * S;
    const ph = this.model.sheetH * S;
    const z = Math.min((cw - 56) / pw, (ch - 56) / ph, 1.5);
    const nz = Math.max(0.2, z);
    const tx = (cw - pw * nz) / 2;
    const ty = (ch - ph * nz) / 2;
    this.canvas.setViewportTransform([nz, 0, 0, nz, tx, ty]);
    this.canvas.requestRenderAll();
  }

  zoomBy(f: number) {
    const vt = this.canvas.viewportTransform;
    const nz = Math.max(0.25, Math.min(6, vt[0] * f));
    const cw = this.wrap.clientWidth;
    const ch = this.wrap.clientHeight;
    const cx = cw / 2;
    const cy = ch / 2;
    const sx = (cx - vt[4]) / vt[0];
    const sy = (cy - vt[5]) / vt[3];
    vt[0] = nz;
    vt[3] = nz;
    vt[4] = cx - sx * nz;
    vt[5] = cy - sy * nz;
    this.canvas.setViewportTransform(vt);
    this.canvas.requestRenderAll();
  }

  private onResize() {
    if (this.destroyed) return;
    this.canvas.setDimensions({ width: this.wrap.clientWidth, height: this.wrap.clientHeight });
    this.canvas.requestRenderAll();
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.selection) {
        e.preventDefault();
        actions.deleteSelection();
      }
    } else if (e.key === 'Escape') {
      actions.select(null);
      if (state.tool === 'window') actions.setTool('select');
    }
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('keydown', this.keyHandler);
    this.ro.disconnect();
    this.canvas.dispose();
  }
}

// ---------- 小标签（Fabric Text） ----------
function makeLabel(text: string, opts: { fontSize: number; color: string; bg?: string; bold?: boolean; bare?: boolean }): FabricText {
  const t = new FabricText(text, {
    fontSize: opts.fontSize,
    fill: opts.color,
    fontWeight: opts.bold ? '700' : '400',
    fontFamily: 'Arial, "Microsoft YaHei", sans-serif',
    backgroundColor: opts.bare ? undefined : opts.bg,
    padding: opts.bare ? 0 : 4,
    selectable: false,
    evented: false,
  });
  return t;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
