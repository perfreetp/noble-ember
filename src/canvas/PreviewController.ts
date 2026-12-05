import { Canvas, FabricImage } from 'fabric';
import { state } from '../store';
import { getPalette } from '../model/palettes';
import { previewSvgDataUrl } from '../lib/previewSvg';
import type { PreviewMode } from '../model/types';

/** 入盒预览画布：以 Fabric 承载参数化合成 SVG（遮罩/透视/提示均在 SVG 内），支持缩放平移 */
export class PreviewController {
  readonly canvas: Canvas;
  private wrap: HTMLElement;
  private ro: ResizeObserver;
  private img: FabricImage | null = null;
  private urlSig = '';
  private queued = false;
  private destroyed = false;
  private panning = false;
  private panLast = { x: 0, y: 0 };
  private panMoved = false;

  constructor(canvasEl: HTMLCanvasElement, wrap: HTMLElement) {
    this.wrap = wrap;
    this.canvas = new Canvas(canvasEl, {
      selection: false,
      backgroundColor: '#eef0f4',
      enableRetinaScaling: true,
    });
    this.canvas.setDimensions({ width: wrap.clientWidth || 700, height: wrap.clientHeight || 600 });
    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(wrap);
    this.canvas.on('mouse:down', (opt) => this.onDown(opt));
    this.canvas.on('mouse:move', (opt) => this.onMove(opt));
    this.canvas.on('mouse:up', () => this.onUp());
    this.canvas.on('mouse:wheel', (opt) => this.onWheel(opt));
    this.render();
  }

  private currentUrl(): { url: string; sig: string; mode: PreviewMode } {
    const p = getPalette(state.paletteId, state.customPaper, state.customBrand);
    const sig = JSON.stringify([
      state.previewMode,
      state.dims,
      state.window,
      state.product,
      state.elements.map((e) => [e.id, e.face, e.kind, e.text, e.size, e.rotate, e.colorRole, e.lx, e.ly, e.w, e.h]),
      p,
      state.dimOpacity,
    ]);
    return { url: previewSvgDataUrl(state, p, state.previewMode), sig, mode: state.previewMode };
  }

  /** 状态变化时由 Solid effect 调用，rAF 合并高频更新（拖拽窗口时） */
  sync() {
    if (this.destroyed || this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.render();
    });
  }

  private async render() {
    if (this.destroyed) return;
    const { url, sig } = this.currentUrl();
    if (sig === this.urlSig && this.img) return;
    this.urlSig = sig;
    try {
      const img = await FabricImage.fromURL(url, {});
      if (this.destroyed) return;
      img.set({ selectable: false, evented: false });
      const old = this.img;
      this.img = img;
      this.canvas.add(img);
      if (old) this.canvas.remove(old);
      this.fit();
      this.canvas.requestRenderAll();
    } catch (err) {
      console.error('preview render failed', err);
    }
  }

  fit() {
    if (!this.img) return;
    const cw = this.wrap.clientWidth || 700;
    const ch = this.wrap.clientHeight || 600;
    const iw = this.img.width ?? 760;
    const ih = this.img.height ?? 860;
    const z = Math.min((cw - 24) / iw, (ch - 24) / ih, 1.4);
    const nz = Math.max(0.1, z);
    this.img.set({ scaleX: nz, scaleY: nz, left: (cw - iw * nz) / 2, top: (ch - ih * nz) / 2 });
    // 图像用自身定位，viewport 保持单位变换（不使用 viewport 缩放，避免与图像 scale 叠加）
    this.canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
    this.canvas.requestRenderAll();
  }

  zoomBy(f: number) {
    this.zoomAt(this.wrap.clientWidth / 2, this.wrap.clientHeight / 2, f);
  }

  /** 以画布内 (x,y) CSS 像素为锚缩放预览图 */
  zoomAt(x: number, y: number, f: number) {
    if (!this.img) return;
    const cur = this.img.scaleX || 1;
    const nz = Math.max(0.2, Math.min(4, cur * f));
    const iw = this.img.width ?? 760;
    const ih = this.img.height ?? 860;
    const ux = (x - this.img.left) / cur;
    const uy = (y - this.img.top) / cur;
    this.img.set({
      scaleX: nz,
      scaleY: nz,
      left: x - ux * nz,
      top: y - uy * nz,
    });
    void iw;
    void ih;
    this.canvas.requestRenderAll();
  }

  private onDown(opt: any) {
    const e = opt.e as PointerEvent;
    if (e.button === 1 || !opt.target) {
      this.panning = true;
      this.panMoved = false;
      this.panLast = { x: e.clientX, y: e.clientY };
      this.canvas.defaultCursor = 'grabbing';
    }
  }

  private onMove(opt: any) {
    if (!this.panning) return;
    const e = opt.e as PointerEvent;
    const dx = e.clientX - this.panLast.x;
    const dy = e.clientY - this.panLast.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) this.panMoved = true;
    if (this.img) {
      this.img.set({ left: this.img.left + dx, top: this.img.top + dy });
      this.canvas.requestRenderAll();
    }
    this.panLast = { x: e.clientX, y: e.clientY };
  }

  private onUp() {
    this.panning = false;
    this.canvas.defaultCursor = 'default';
  }

  private onWheel(opt: any) {
    const e = opt.e as WheelEvent;
    e.preventDefault?.();
    const rect = this.canvas.upperCanvasEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.zoomAt(x, y, e.deltaY < 0 ? 1.12 : 1 / 1.12);
  }

  private onResize() {
    if (this.destroyed) return;
    this.canvas.setDimensions({ width: this.wrap.clientWidth, height: this.wrap.clientHeight });
    this.canvas.requestRenderAll();
  }

  destroy() {
    this.destroyed = true;
    this.ro.disconnect();
    this.canvas.dispose();
  }
}
