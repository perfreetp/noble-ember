/** Paper.js 画布控制器:渲染帧画面、轮廓、空白区、标注文字块、引线、音位列,处理交互 */

import paper from 'paper';
import { store, type Store } from '../model/store';
import type { Annotation, Shot, Vec } from '../model/types';
import { worldToScreen, screenToWorld } from '../geom/camera';
import { centerToRect } from '../geom/placement';
import { pointInRect } from '../geom/geometry';

const COLOR_LEADER = '#e8a33d';
const COLOR_BLOCK = '#1f6feb';
const COLOR_DISPLACE = '#d64545';

export class CanvasController {
  private scope: paper.PaperScope;
  private view: HTMLCanvasElement;
  private layers!: {
    frame: paper.Layer; whitespace: paper.Layer; outline: paper.Layer;
    leader: paper.Layer; text: paper.Layer; overlay: paper.Layer;
  };
  private raster: paper.Raster | null = null;
  private dragging: { annId: string } | null = null;
  private panning: { startX: number; startY: number } | null = null;

  constructor(canvas: HTMLCanvasElement, private model: Store = store) {
    this.view = canvas;
    this.scope = new paper.PaperScope();
    this.scope.setup(canvas);
    this.makeLayers();
    this.bindPointer();
    model.onChange(() => this.redraw());
    this.scope.view.onResize = () => this.redraw();
  }

  private makeLayers(): void {
    const p = this.scope;
    this.layers = {
      frame: new p.Layer(), whitespace: new p.Layer(), outline: new p.Layer(),
      leader: new p.Layer(), text: new p.Layer(), overlay: new p.Layer(),
    };
  }

  get viewSize(): { w: number; h: number } {
    return { w: this.scope.view.viewSize.width, h: this.scope.view.viewSize.height };
  }

  private toScreen(shot: Shot, p: Vec): Vec {
    const { w, h } = this.viewSize;
    return worldToScreen(p, this.model.currentCamera(shot), w, h);
  }
  private toWorld(shot: Shot, p: Vec): Vec {
    const { w, h } = this.viewSize;
    return screenToWorld(p, this.model.currentCamera(shot), w, h);
  }

  // ---------- 渲染 ----------

  redraw(): void {
    const shot = this.model.activeShot;
    for (const l of Object.values(this.layers)) l.removeChildren();
    if (!shot) { this.scope.view.update(); return; }

    this.drawFrame(shot);
    if (this.model.showWhitespace) this.drawWhitespace(shot);
    this.drawOutlines(shot);
    this.drawLeaders(shot);
    this.drawTextBlocks(shot);
    this.drawPitchNotes(shot);
    this.drawOverlay(shot);
    this.scope.view.update();
  }

  private drawFrame(shot: Shot): void {
    this.layers.frame.activate();
    const p = this.scope;
    const tl = this.toScreen(shot, { x: 0, y: 0 });
    const br = this.toScreen(shot, { x: shot.frameWidth, y: shot.frameHeight });
    const rect = new p.Path.Rectangle({
      from: new p.Point(tl.x, tl.y), to: new p.Point(br.x, br.y),
      fillColor: new p.Color('#14171c'), strokeColor: new p.Color('#3a4150'), strokeWidth: 1,
    });
    rect.sendToBack();
    if (shot.frameImage) {
      this.raster?.remove();
      this.raster = new p.Raster(shot.frameImage);
      this.raster.onLoad = () => {
        if (!this.raster) return;
        this.raster.position = new p.Point((tl.x + br.x) / 2, (tl.y + br.y) / 2);
        this.raster.width = br.x - tl.x;
        this.raster.height = br.y - tl.y;
        this.scope.view.update();
      };
    }
  }

  private drawWhitespace(shot: Shot): void {
    this.layers.whitespace.activate();
    const p = this.scope;
    for (const reg of this.model.whitespace(shot)) {
      const tl = this.toScreen(shot, { x: reg.rect.x, y: reg.rect.y });
      const br = this.toScreen(shot, { x: reg.rect.x + reg.rect.w, y: reg.rect.y + reg.rect.h });
      new p.Path.Rectangle({
        from: new p.Point(tl.x, tl.y), to: new p.Point(br.x, br.y),
        fillColor: new p.Color(0.2, 0.8, 0.5, 0.10),
        strokeColor: new p.Color(0.2, 0.8, 0.5, 0.35),
        strokeWidth: 1, dashArray: [4, 4],
      });
    }
  }

  private drawOutlines(shot: Shot): void {
    this.layers.outline.activate();
    const p = this.scope;
    for (const sp of shot.parts) {
      const def = this.model.parts.get(sp.partId);
      const path = new p.Path({
        segments: sp.outline.map(v => {
          const s = this.toScreen(shot, v);
          return new p.Point(s.x, s.y);
        }),
        closed: true,
        strokeColor: new p.Color(def?.color ?? '#888'),
        strokeWidth: 2,
        fillColor: new p.Color(def?.color ?? '#888'),
      });
      path.fillColor!.alpha = 0.08;
      // 锚点
      for (const a of sp.anchors) {
        const s = this.toScreen(shot, a.pos);
        new p.Path.Circle({
          center: new p.Point(s.x, s.y), radius: 5,
          fillColor: new p.Color('#ffd166'),
          strokeColor: new p.Color('#222'), strokeWidth: 1,
        });
      }
    }
    // 勾勒中的轮廓
    const pending = this.model.pendingOutline;
    if (pending.length) {
      const pts = pending.map(v => {
        const s = this.toScreen(shot, v);
        return new p.Point(s.x, s.y);
      });
      new p.Path({ segments: pts, strokeColor: new p.Color('#4ecdc4'), strokeWidth: 2, dashArray: [6, 4] });
      for (const q of pts) {
        new p.Path.Circle({ center: q, radius: 3, fillColor: new p.Color('#4ecdc4') });
      }
    }
  }

  private drawLeaders(shot: Shot): void {
    this.layers.leader.activate();
    const p = this.scope;
    for (const ann of shot.annotations) {
      if (ann.leader.length < 2) continue;
      const pts = ann.leader.map(v => {
        const s = this.toScreen(shot, v);
        return new p.Point(s.x, s.y);
      });
      new p.Path({
        segments: pts, strokeColor: new p.Color(COLOR_LEADER), strokeWidth: 1.5,
        strokeJoin: 'round', strokeCap: 'round',
      });
      // 锚点端小圆点
      new p.Path.Circle({ center: pts[pts.length - 1], radius: 3, fillColor: new p.Color(COLOR_LEADER) });
    }
  }

  private drawTextBlocks(shot: Shot): void {
    this.layers.text.activate();
    const p = this.scope;
    const { w, h } = this.model.blockSize;
    for (const ann of shot.annotations) {
      const c = this.toScreen(shot, ann.pos);
      const { title, sub } = this.model.annotationText(ann);
      const rect = new p.Path.Rectangle({
        from: new p.Point(c.x - w / 2, c.y - h / 2),
        to: new p.Point(c.x + w / 2, c.y + h / 2),
        radius: 6,
        fillColor: new p.Color('#10141b'),
        strokeColor: new p.Color(COLOR_BLOCK), strokeWidth: 1.5,
      });
      rect.shadowColor = new p.Color(0, 0, 0, 0.5);
      rect.shadowBlur = 8;
      new p.PointText({
        point: new p.Point(c.x, c.y - (sub ? 2 : -5)),
        content: title, fillColor: new p.Color('#e8ecf3'),
        fontSize: 15, fontWeight: 'bold', justification: 'center',
      });
      if (sub) {
        new p.PointText({
          point: new p.Point(c.x, c.y + 15),
          content: sub, fillColor: new p.Color('#9aa7bd'),
          fontSize: 11, justification: 'center',
        });
      }
      // 功能6:让位方向虚线提示
      if (ann.displacedFrom) {
        const from = this.toScreen(shot, ann.displacedFrom);
        const hint = new p.Path({
          segments: [new p.Point(from.x, from.y), new p.Point(c.x, c.y)],
          strokeColor: new p.Color(COLOR_DISPLACE), strokeWidth: 1.5, dashArray: [5, 5],
        });
        // 箭头头部
        const dir = new p.Point(c.x - from.x, c.y - from.y).normalize(10);
        const head = new p.Path({
          segments: [
            new p.Point(c.x, c.y).subtract(dir).add(dir.rotate(140, new p.Point(0, 0)).multiply(0.8)),
            new p.Point(c.x, c.y),
            new p.Point(c.x, c.y).subtract(dir).add(dir.rotate(-140, new p.Point(0, 0)).multiply(0.8)),
          ],
          strokeColor: new p.Color(COLOR_DISPLACE), strokeWidth: 1.5,
        });
        hint.sendToBack(); head.sendToBack();
      }
    }
  }

  private drawPitchNotes(shot: Shot): void {
    this.layers.text.activate();
    const p = this.scope;
    const cam = this.model.currentCamera(shot);
    const fontSize = this.model.pitchFontBase * cam.zoom; // 字号随缩放联动(功能4)
    for (const n of shot.pitchNotes) {
      const s = this.toScreen(shot, n.pos);
      new p.PointText({
        point: new p.Point(s.x, s.y),
        content: `${n.stringIndex}弦 ${n.degree}  ${n.text}`,
        fillColor: new p.Color('#8fd3ff'),
        fontSize, justification: 'left',
      });
    }
  }

  private drawOverlay(shot: Shot): void {
    this.layers.overlay.activate();
    const p = this.scope;
    // 工具提示
    const hints: Record<string, string> = {
      outline: '勾勒模式:单击加点,双击闭合轮廓',
      anchor: '锚点模式:点击部件轮廓内放置锚点',
      annotate: '标注模式:点击锚点放置部件标注',
      select: '选择模式:拖动文字块调整位置',
      pan: '平移模式:拖动调整取景中心',
    };
    new p.PointText({
      point: new p.Point(12, 22),
      content: `${shot.name}  |  ${hints[this.model.tool] ?? ''}  |  t=${this.model.cameraT.toFixed(2)}`,
      fillColor: new p.Color('#7f8aa0'), fontSize: 12,
    });
  }

  // ---------- 交互 ----------

  private bindPointer(): void {
    const el = this.view;
    el.addEventListener('pointerdown', e => this.onDown(e));
    el.addEventListener('pointermove', e => this.onMove(e));
    el.addEventListener('pointerup', e => this.onUp(e));
    el.addEventListener('dblclick', e => this.onDbl(e));
  }

  private eventPoint(e: PointerEvent | MouseEvent): Vec {
    const r = this.view.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private hitAnnotation(shot: Shot, screen: Vec): Annotation | null {
    const { w, h } = this.model.blockSize;
    for (let i = shot.annotations.length - 1; i >= 0; i--) {
      const ann = shot.annotations[i];
      const c = this.toScreen(shot, ann.pos);
      if (pointInRect(screen, { x: c.x - w / 2, y: c.y - h / 2, w, h })) return ann;
    }
    return null;
  }

  private onDown(e: PointerEvent): void {
    const shot = this.model.activeShot;
    if (!shot) return;
    const sp = this.eventPoint(e);
    const wp = this.toWorld(shot, sp);

    switch (this.model.tool) {
      case 'select': {
        const ann = this.hitAnnotation(shot, sp);
        if (ann) { this.dragging = { annId: ann.id }; this.view.setPointerCapture(e.pointerId); }
        break;
      }
      case 'pan':
        this.panning = { startX: e.clientX, startY: e.clientY };
        this.view.setPointerCapture(e.pointerId);
        break;
      case 'outline':
        this.model.pendingOutline.push(wp);
        this.model.emit();
        break;
      case 'anchor': {
        // 点击落在哪个部件轮廓内,就给谁加锚点
        for (const part of shot.parts) {
          if (pointInPolygonLocal(wp, part.outline)) {
            this.model.addAnchor(part, wp);
            return;
          }
        }
        break;
      }
      case 'annotate': {
        // 点击最近锚点 → 给该部件放标注
        let best: { partId: string; anchorId: string; d: number } | null = null;
        for (const part of shot.parts) {
          for (const a of part.anchors) {
            const s = this.toScreen(shot, a.pos);
            const d = Math.hypot(s.x - sp.x, s.y - sp.y);
            if (d < 24 && (!best || d < best.d)) best = { partId: part.partId, anchorId: a.id, d };
          }
        }
        if (best) this.model.addAnnotation(shot, best.partId, best.anchorId);
        break;
      }
    }
  }

  private onMove(e: PointerEvent): void {
    const shot = this.model.activeShot;
    if (!shot) return;
    if (this.dragging) {
      const wp = this.toWorld(shot, this.eventPoint(e));
      this.model.moveAnnotation(shot, this.dragging.annId, wp); // 拖动时引线实时重路由
    } else if (this.panning) {
      const cam = this.model.currentCamera(shot);
      const dx = (e.clientX - this.panning.startX) / cam.zoom;
      const dy = (e.clientY - this.panning.startY) / cam.zoom;
      this.panning = { startX: e.clientX, startY: e.clientY };
      // 平移即调整当前时间关键点的取景中心
      const kf = nearestKeyframe(shot, this.model.cameraT);
      kf.center = { x: kf.center.x - dx, y: kf.center.y - dy };
      this.model.emit();
    }
  }

  private onUp(_e: PointerEvent): void {
    this.dragging = null;
    this.panning = null;
  }

  private onDbl(_e: MouseEvent): void {
    const shot = this.model.activeShot;
    if (!shot || this.model.tool !== 'outline') return;
    const pts = this.model.pendingOutline;
    if (pts.length >= 3 && this.model.selectedPartDefId) {
      this.model.addShotPart(shot, this.model.selectedPartDefId, pts.slice(0, -1));
    }
    this.model.pendingOutline = [];
    this.model.emit();
  }

  /** 取消勾勒 */
  cancelPending(): void {
    this.model.pendingOutline = [];
    this.model.emit();
  }
}

function pointInPolygonLocal(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function nearestKeyframe(shot: Shot, t: number) {
  let best = shot.camera[0];
  for (const k of shot.camera) {
    if (Math.abs(k.t - t) < Math.abs(best.t - t)) best = k;
  }
  return best;
}
