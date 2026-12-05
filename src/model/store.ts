/** 中央状态仓库:部件注册表、镜头、布局重算、事件分发 */

import type {
  Annotation, CameraKeyframe, PartDef, PitchNote, Shot, ShotPart, ToolMode, Vec,
} from './types';
import { buildOccupancy, findWhitespace, type OccupancyGrid, type WhitespaceRegion } from '../geom/whitespace';
import { centerToRect, occupyPlaced, placeBlock } from '../geom/placement';
import { routeLeader } from '../geom/router';
import { cameraAt, type CameraState } from '../geom/camera';
import { polygonBounds, type Rect } from '../geom/geometry';

export interface BlockSize { w: number; h: number }

const FRAME_W = 1280;
const FRAME_H = 720;

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

type Listener = () => void;

export class Store {
  parts = new Map<string, PartDef>();          // 全局部件注册表(功能7)
  shots: Shot[] = [];
  activeShotId: string | null = null;
  tool: ToolMode = 'select';
  cameraT = 0;                                  // 当前镜头时间 0..1
  showWhitespace = true;
  pitchFontBase = 14;                           // 音位基准字号(缩放联动,功能4)

  // UI 状态
  selectedPartDefId: string | null = null;      // 部件面板当前选中的部件
  pendingOutline: Vec[] = [];                   // 勾勒中的轮廓点
  selectedAnchor: { shotPartId: string; anchorId: string } | null = null;

  /** 文字块尺寸估算(世界坐标,按 1x 缩放) */
  blockSize: BlockSize = { w: 150, h: 44 };

  private listeners = new Set<Listener>();
  private gridCache = new Map<string, OccupancyGrid>();

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(): void { this.listeners.forEach(f => f()); }

  // ---------- 部件注册表 ----------

  addPartDef(name: string, dims: string, color: string): PartDef {
    const def: PartDef = { id: uid(), name, dims, color };
    this.parts.set(def.id, def);
    this.emit();
    return def;
  }

  /** 改一处名称,所有镜头同步(功能7):名称只存在 PartDef 上,标注渲染时实时读取 */
  renamePart(partId: string, name: string, dims?: string): void {
    const def = this.parts.get(partId);
    if (!def) return;
    def.name = name;
    if (dims !== undefined) def.dims = dims;
    this.emit();
  }

  // ---------- 镜头 ----------

  createShot(name: string): Shot {
    const shot: Shot = {
      id: uid(), name,
      frameImage: null,
      frameWidth: FRAME_W, frameHeight: FRAME_H,
      parts: [], annotations: [], pitchNotes: [],
      camera: [
        { t: 0, zoom: 1, center: { x: FRAME_W / 2, y: FRAME_H / 2 } },
        { t: 1, zoom: 1, center: { x: FRAME_W / 2, y: FRAME_H / 2 } },
      ],
    };
    this.shots.push(shot);
    this.activeShotId = shot.id;
    this.emit();
    return shot;
  }

  get activeShot(): Shot | null {
    return this.shots.find(s => s.id === this.activeShotId) ?? null;
  }

  setFrameImage(shot: Shot, dataUrl: string, w: number, h: number): void {
    shot.frameImage = dataUrl;
    shot.frameWidth = w;
    shot.frameHeight = h;
    shot.camera = [
      { t: 0, zoom: 1, center: { x: w / 2, y: h / 2 } },
      { t: 1, zoom: 1, center: { x: w / 2, y: h / 2 } },
    ];
    this.gridCache.delete(shot.id);
    this.emit();
  }

  // ---------- 轮廓 / 锚点 ----------

  addShotPart(shot: Shot, partId: string, outline: Vec[]): ShotPart {
    const sp: ShotPart = { id: uid(), partId, outline, anchors: [] };
    shot.parts.push(sp);
    // 默认锚点:轮廓重心
    const b = polygonBounds(outline);
    sp.anchors.push({ id: uid(), pos: { x: b.x + b.w / 2, y: b.y + b.h / 2 } });
    this.gridCache.delete(shot.id);
    this.emit();
    return sp;
  }

  addAnchor(sp: ShotPart, pos: Vec): void {
    sp.anchors.push({ id: uid(), pos });
    this.emit();
  }

  // ---------- 标注(功能2/3/6) ----------

  annotationText(ann: Annotation): { title: string; sub: string } {
    const def = this.parts.get(ann.partId);
    return { title: def?.name ?? '?', sub: def?.dims ?? '' };
  }

  /** 放置一条标注:自动找最近空白位,必要时让位,并生成引线 */
  addAnnotation(shot: Shot, partId: string, anchorId: string): Annotation | null {
    const sp = shot.parts.find(p => p.partId === partId);
    const anchor = sp?.anchors.find(a => a.id === anchorId);
    if (!sp || !anchor) return null;

    const ann: Annotation = {
      id: uid(), shotId: shot.id, partId, anchorId,
      kind: 'part', pos: { ...anchor.pos }, manual: false,
      displacedFrom: null, leader: [],
    };
    shot.annotations.push(ann);
    this.relayout(shot);
    this.emit();
    return ann;
  }

  removeAnnotation(shot: Shot, annId: string): void {
    shot.annotations = shot.annotations.filter(a => a.id !== annId);
    this.relayout(shot);
    this.emit();
  }

  // ---------- 音位说明(功能4) ----------

  addPitchNote(shot: Shot, stringIndex: number, degree: string, text: string): void {
    const colX = shot.frameWidth - 120;
    shot.pitchNotes.push({
      id: uid(), stringIndex, degree, text,
      pos: { x: colX, y: 80 + shot.pitchNotes.length * 40 },
    });
    this.layoutPitchColumn(shot);
    this.emit();
  }

  /** 音位按弦位排成一列;密集处(与部件轮廓冲突)自动换行避让 */
  layoutPitchColumn(shot: Shot): void {
    const notes = [...shot.pitchNotes].sort((a, b) => a.stringIndex - b.stringIndex);
    const cam = this.currentCamera(shot);
    const fontWorld = this.pitchFontBase / cam.zoom; // 字号随缩放联动
    const lineH = fontWorld * 1.9;
    const colX = notes.length ? notes[0].pos.x : shot.frameWidth - 120;
    const outlines = shot.parts.map(p => p.outline);

    let y = notes.length ? Math.min(...notes.map(n => n.pos.y)) : 80;
    for (const n of notes) {
      // 若该位置压住部件(琴弦等),向下换行直到不压
      let guard = 40;
      while (guard-- > 0 && this.pointHitsAnyOutline({ x: colX, y }, outlines, fontWorld)) {
        y += lineH * 0.6;
      }
      n.pos = { x: colX, y };
      y += lineH;
    }
  }

  private pointHitsAnyOutline(p: Vec, outlines: Vec[][], r: number): boolean {
    // 以文字行为近似小矩形采样三点
    for (const poly of outlines) {
      for (const dx of [-40, 0, 40]) {
        const q = { x: p.x + dx, y: p.y };
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[i], b = poly[j];
          if ((a.y > q.y) !== (b.y > q.y) &&
              q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
        }
        if (inside) return true;
      }
    }
    return false;
  }

  // ---------- 相机(功能5) ----------

  currentCamera(shot: Shot): CameraState {
    return cameraAt(shot.camera, this.cameraT);
  }

  setCameraT(shot: Shot, t: number): void {
    this.cameraT = Math.max(0, Math.min(1, t));
    // 镜头动 → 文字块与引线实时重排
    this.relayout(shot, true);
    this.emit();
  }

  addCameraKeyframe(shot: Shot, kf: CameraKeyframe): void {
    shot.camera = shot.camera.filter(k => Math.abs(k.t - kf.t) > 0.01);
    shot.camera.push(kf);
    shot.camera.sort((a, b) => a.t - b.t);
    this.emit();
  }

  // ---------- 布局引擎 ----------

  occupancy(shot: Shot): OccupancyGrid {
    let g = this.gridCache.get(shot.id);
    if (!g) {
      g = buildOccupancy(
        shot.parts.map(p => p.outline),
        { x: 0, y: 0, w: shot.frameWidth, h: shot.frameHeight },
        12,
      );
      this.gridCache.set(shot.id, g);
    }
    return g;
  }

  whitespace(shot: Shot): WhitespaceRegion[] {
    return findWhitespace(this.occupancy(shot), this.blockSize.w * this.blockSize.h * 0.5);
  }

  /**
   * 全量重排:空白区 → 逐块摆放(后放让先放)→ 引线绕障路由。
   * cameraOnly=true 时保留手动拖动的文字块位置,只重算引线。
   */
  relayout(shot: Shot, cameraOnly = false): void {
    const frame: Rect = { x: 0, y: 0, w: shot.frameWidth, h: shot.frameHeight };
    const grid = this.occupancy(shot);
    const regions = findWhitespace(grid, this.blockSize.w * this.blockSize.h * 0.4);

    const placed: Rect[] = [];
    for (const ann of shot.annotations) {
      const sp = shot.parts.find(p => p.partId === ann.partId);
      const anchor = sp?.anchors.find(a => a.id === ann.anchorId);
      if (!anchor) continue;
      if (!cameraOnly && !ann.manual) {
        const res = placeBlock(anchor.pos, this.blockSize, regions, placed, frame);
        ann.pos = res.pos;
        ann.displacedFrom = res.displacedFrom;
      }
      placed.push(centerToRect(ann.pos, this.blockSize));
    }

    // 引线栅格:部件轮廓 + 所有文字块都作为障碍
    const routeGrid: OccupancyGrid = {
      ...grid, occupied: new Uint8Array(grid.occupied),
    };
    occupyPlaced(routeGrid, placed, 4);

    for (const ann of shot.annotations) {
      const sp = shot.parts.find(p => p.partId === ann.partId);
      const anchor = sp?.anchors.find(a => a.id === ann.anchorId);
      if (!anchor) continue;
      // 引线起点:文字块朝向锚点一边的中点
      const half = { w: this.blockSize.w / 2, h: this.blockSize.h / 2 };
      const dx = anchor.pos.x - ann.pos.x, dy = anchor.pos.y - ann.pos.y;
      const start: Vec = Math.abs(dx) / half.w > Math.abs(dy) / half.h
        ? { x: ann.pos.x + Math.sign(dx) * half.w, y: ann.pos.y }
        : { x: ann.pos.x, y: ann.pos.y + Math.sign(dy) * half.h };
      ann.leader = routeLeader(routeGrid, start, anchor.pos);
    }
  }

  /** 拖动文字块:实时重路由引线(功能3) */
  moveAnnotation(shot: Shot, annId: string, pos: Vec): void {
    const ann = shot.annotations.find(a => a.id === annId);
    if (!ann) return;
    ann.pos = pos;
    ann.manual = true;
    ann.displacedFrom = null;
    this.relayout(shot, true);
    this.emit();
  }

  /** 复位全部自动排版 */
  autoLayout(shot: Shot): void {
    for (const a of shot.annotations) a.manual = false;
    this.relayout(shot);
    this.layoutPitchColumn(shot);
    this.emit();
  }
}

export const store = new Store();
