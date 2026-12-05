import type {
  BoxDims,
  DielineModel,
  FaceGeom,
  FaceId,
  LineSeg,
  PolyCut,
  RectMM,
} from './types';

export const DEFAULT_DIMS: BoxDims = { W: 120, H: 180, D: 60, G: 14, TT: 12, DF: 26 };
/** 展开画布基准像素 / mm（对象坐标按此构建，缩放由 viewport 完成） */
export const PXM = 3;
/** 拖拽吸附阈值 mm */
export const SNAP_MM = 3.5;

export interface SheetLayout {
  oy: number;
  sheetW: number;
  sheetH: number;
  x: { g0: number; g1: number; l0: number; l1: number; f0: number; f1: number; r0: number; r1: number; b0: number; b1: number };
  y: { tipTop: number; tongueTop: number; stripTop: number; stripBottom: number; faceBottomOuter: number; sheetBottom: number };
  sh: number;
  tc: number;
  dt: number;
}

export function sheetLayout(d: BoxDims): SheetLayout {
  const sh = 6; // 插肩宽
  const tc = 5; // 插舌圆角
  const dt = 5; // 防尘襟收窄
  const DF = Math.min(d.DF, d.D + d.TT - 6);
  const oy = d.D + d.TT; // 原始坐标 y=0（strip 顶）归一化偏移
  const x = {
    g0: 0,
    g1: d.G,
    l0: d.G,
    l1: d.G + d.D,
    f0: d.G + d.D,
    f1: d.G + d.D + d.W,
    r0: d.G + d.D + d.W,
    r1: d.G + 2 * d.D + d.W,
    b0: d.G + 2 * d.D + d.W,
    b1: d.G + 2 * d.D + 2 * d.W,
  };
  const y = {
    tipTop: 0,
    tongueTop: d.TT, // 顶面/插舌折线
    stripTop: oy,
    stripBottom: oy + d.H,
    faceBottomOuter: oy + d.H + d.D,
    sheetBottom: oy + d.H + d.D + d.TT,
  };
  return { oy, sheetW: x.b1, sheetH: y.sheetBottom, x, y, sh, tc, dt };
}

function quadPoints(
  p0: [number, number],
  c: [number, number],
  p1: [number, number],
  n = 8,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const mt = 1 - t;
    out.push([
      mt * mt * p0[0] + 2 * mt * t * c[0] + t * t * p1[0],
      mt * mt * p0[1] + 2 * mt * t * c[1] + t * t * p1[1],
    ]);
  }
  return out;
}

/** 由参数生成标准管式盒（正面带顶/底面板 + 插舌 + 防尘襟 + 粘口）的完整刀线模型 */
export function buildParametricDieline(dims: BoxDims): DielineModel {
  const d = dims;
  const L = sheetLayout(d);
  const { x, y } = L;
  const cuts: PolyCut[] = [];
  const lines: LineSeg[] = [];

  const addCut = (id: string, points: Array<[number, number]>) => cuts.push({ id, points });
  const addLine = (l: LineSeg) => lines.push(l);

  // ---- 粘口襟外轮廓（斜角），x=G 边为折线 ----
  addCut('cut-glue', [
    [x.g1, y.stripTop],
    [x.g0, y.stripTop + 8],
    [x.g0, y.stripBottom - 8],
    [x.g1, y.stripBottom],
  ]);

  // ---- 背面自由外边 ----
  addCut('cut-back-edge', [
    [x.b1, y.stripTop],
    [x.b1, y.stripBottom],
  ]);

  // ---- 顶面板左右自由边 ----
  addCut('cut-top-panel-left', [
    [x.f0, y.tongueTop],
    [x.f0, y.stripTop],
  ]);
  addCut('cut-top-panel-right', [
    [x.f1, y.tongueTop],
    [x.f1, y.stripTop],
  ]);

  // ---- 顶部插舌轮廓（含肩部与圆角） ----
  {
    const sh = L.sh;
    const tc = L.tc;
    const pts: Array<[number, number]> = [[x.f0, y.tongueTop], [x.f0 + sh, y.tongueTop]];
    pts.push([x.f0 + sh, y.tipTop + tc]);
    pts.push(...quadPoints([x.f0 + sh, y.tipTop + tc], [x.f0 + sh, y.tipTop], [x.f0 + sh + tc, y.tipTop]).slice(1));
    pts.push([x.f1 - sh - tc, y.tipTop]);
    pts.push(...quadPoints([x.f1 - sh - tc, y.tipTop], [x.f1 - sh, y.tipTop], [x.f1 - sh, y.tipTop + tc]).slice(1));
    pts.push([x.f1 - sh, y.tongueTop], [x.f1, y.tongueTop]);
    addCut('cut-top-tongue', pts);
  }

  // ---- 底面板左右自由边 ----
  addCut('cut-bottom-panel-left', [
    [x.f0, y.stripBottom],
    [x.f0, y.faceBottomOuter],
  ]);
  addCut('cut-bottom-panel-right', [
    [x.f1, y.stripBottom],
    [x.f1, y.faceBottomOuter],
  ]);

  // ---- 底部插舌轮廓 ----
  {
    const sh = L.sh;
    const tc = L.tc;
    const yc = y.faceBottomOuter; // 舌根
    const yt = y.sheetBottom; // 舌尖
    const pts: Array<[number, number]> = [[x.f0, yc], [x.f0 + sh, yc]];
    pts.push([x.f0 + sh, yt - tc]);
    pts.push(...quadPoints([x.f0 + sh, yt - tc], [x.f0 + sh, yt], [x.f0 + sh + tc, yt]).slice(1));
    pts.push([x.f1 - sh - tc, yt]);
    pts.push(...quadPoints([x.f1 - sh - tc, yt], [x.f1 - sh, yt], [x.f1 - sh, yt - tc]).slice(1));
    pts.push([x.f1 - sh, yc], [x.f1, yc]);
    addCut('cut-bottom-tongue', pts);
  }

  // ---- 六个防尘襟（顶/底 × 左/右/背）梯形外轮廓 ----
  const dust = (id: string, x0: number, x1: number, top: boolean) => {
    const hingeY = top ? y.stripTop : y.stripBottom;
    const tipY = top ? y.stripTop - Math.min(d.DF, d.D + d.TT - 6) : y.stripBottom + Math.min(d.DF, d.D + d.TT - 6);
    addCut(id, [
      [x0, hingeY],
      [x0 + L.dt, tipY],
      [x1 - L.dt, tipY],
      [x1, hingeY],
    ]);
  };
  dust('cut-dust-top-left', x.l0, x.l1, true);
  dust('cut-dust-top-right', x.r0, x.r1, true);
  dust('cut-dust-top-back', x.b0, x.b1, true);
  dust('cut-dust-bottom-left', x.l0, x.l1, false);
  dust('cut-dust-bottom-right', x.r0, x.r1, false);
  dust('cut-dust-bottom-back', x.b0, x.b1, false);

  // ---- 折线（压痕） ----
  const vLine = (id: string, xx: number, step: number, label: string) =>
    addLine({ id, x1: xx, y1: y.stripTop, x2: xx, y2: y.stripBottom, kind: 'crease', step, label });
  vLine('crease-glue', x.g1, 3, '粘口折线');
  vLine('crease-left-front', x.f0, 1, '左·正折线');
  vLine('crease-front-right', x.f1, 1, '正·右折线');
  vLine('crease-right-back', x.b0, 2, '右·背折线');

  const hLine = (id: string, yy: number, xa: number, xb: number, step: number, label: string) =>
    addLine({ id, x1: xa, y1: yy, x2: xb, y2: yy, kind: 'crease', step, label });
  hLine('crease-top-front', y.stripTop, x.f0, x.f1, 5, '正面顶折线');
  hLine('crease-bottom-front', y.stripBottom, x.f0, x.f1, 5, '正面底折线');
  hLine('crease-top-tongue', y.tongueTop, x.f0 + L.sh, x.f1 - L.sh, 6, '顶插舌线');
  hLine('crease-bottom-tongue', y.faceBottomOuter, x.f0 + L.sh, x.f1 - L.sh, 6, '底插舌线');

  hLine('crease-dust-top-left', y.stripTop, x.l0, x.l1, 4, '左上防尘折线');
  hLine('crease-dust-top-right', y.stripTop, x.r0, x.r1, 4, '右上防尘折线');
  hLine('crease-dust-top-back', y.stripTop, x.b0, x.b1, 4, '顶背防尘折线');
  hLine('crease-dust-bottom-left', y.stripBottom, x.l0, x.l1, 4, '左下防尘折线');
  hLine('crease-dust-bottom-right', y.stripBottom, x.r0, x.r1, 4, '右下防尘折线');
  hLine('crease-dust-bottom-back', y.stripBottom, x.b0, x.b1, 4, '底背防尘折线');

  // ---- 六个面 ----
  const face = (
    id: FaceId,
    name: string,
    main: boolean,
    rect: RectMM,
    foldStep: number,
    orderLabel: string,
  ): FaceGeom => ({ id, name, main, rect, foldStep, orderLabel });

  const faces: FaceGeom[] = [
    face('glue', '粘口襟', false, { x: x.g0, y: y.stripTop, w: d.G, h: d.H }, 3, '③'),
    face('left', '左侧面', true, { x: x.l0, y: y.stripTop, w: d.D, h: d.H }, 1, '①'),
    face('front', '正面', true, { x: x.f0, y: y.stripTop, w: d.W, h: d.H }, 0, '基准'),
    face('right', '右侧面', true, { x: x.r0, y: y.stripTop, w: d.D, h: d.H }, 1, '①'),
    face('back', '背面', true, { x: x.b0, y: y.stripTop, w: d.W, h: d.H }, 2, '②'),
    face('top', '顶面', true, { x: x.f0, y: y.tongueTop, w: d.W, h: d.D }, 5, '⑤'),
    face('bottom', '底面', true, { x: x.f0, y: y.stripBottom, w: d.W, h: d.D }, 5, '⑤'),
  ];

  const foldGroups = [
    {
      step: 1,
      title: '折左右侧面',
      desc: '沿正面两侧竖折线，把左、右侧面折起 90°',
      lineIds: ['crease-left-front', 'crease-front-right'],
    },
    {
      step: 2,
      title: '折背面围筒',
      desc: '沿右·背折线折出背面，四个侧面围成筒状',
      lineIds: ['crease-right-back'],
    },
    {
      step: 3,
      title: '粘合粘口襟',
      desc: '在粘口襟涂胶，与左侧面外缘压合',
      lineIds: ['crease-glue'],
    },
    {
      step: 4,
      title: '折防尘襟',
      desc: '将侧面与背面的上下防尘襟依次向内折',
      lineIds: [
        'crease-dust-top-left',
        'crease-dust-top-right',
        'crease-dust-top-back',
        'crease-dust-bottom-left',
        'crease-dust-bottom-right',
        'crease-dust-bottom-back',
      ],
    },
    {
      step: 5,
      title: '折顶底面',
      desc: '沿正面上下折线，把顶面与底面向内折合',
      lineIds: ['crease-top-front', 'crease-bottom-front'],
    },
    {
      step: 6,
      title: '插舌封口',
      desc: '顶底插舌沿舌线弯折，插入盒身完成封口',
      lineIds: ['crease-top-tongue', 'crease-bottom-tongue'],
    },
  ];

  return { dims: { ...dims }, sheetW: L.sheetW, sheetH: L.sheetH, ox: 0, oy: L.oy, cuts, lines, faces, foldGroups, imported: false };
}

export function getFace(model: DielineModel, id: FaceId): FaceGeom {
  const f = model.faces.find((f) => f.id === id);
  if (!f) throw new Error(`face not found: ${id}`);
  return f;
}

/** 正面局部 mm -> 展开 sheet mm */
export function frontLocalToSheet(model: DielineModel, lx: number, ly: number): { x: number; y: number } {
  const f = getFace(model, 'front');
  return { x: f.rect.x + lx, y: f.rect.y + ly };
}

/** 任意面局部 -> sheet */
export function faceLocalToSheet(face: FaceGeom, lx: number, ly: number): { x: number; y: number } {
  return { x: face.rect.x + lx, y: face.rect.y + ly };
}

/** 把点集转成 SVG path d（M/L），供 Fabric Path 与导出共用 */
export function pointsToPathD(points: Array<[number, number]>, closed = false): string {
  if (points.length === 0) return '';
  const [p0, ...rest] = points;
  let d = `M ${r(p0[0])} ${r(p0[1])}`;
  for (const p of rest) d += ` L ${r(p[0])} ${r(p[1])}`;
  if (closed) d += ' Z';
  return d;
}

function r(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 圆角矩形路径 d（mm 坐标） */
export function roundRectD(x: number, y: number, w: number, h: number, rad: number): string {
  const rr = Math.max(0, Math.min(rad, w / 2, h / 2));
  return [
    `M ${r(x + rr)} ${r(y)}`,
    `L ${r(x + w - rr)} ${r(y)}`,
    `Q ${r(x + w)} ${r(y)} ${r(x + w)} ${r(y + rr)}`,
    `L ${r(x + w)} ${r(y + h - rr)}`,
    `Q ${r(x + w)} ${r(y + h)} ${r(x + w - rr)} ${r(y + h)}`,
    `L ${r(x + rr)} ${r(y + h)}`,
    `Q ${r(x)} ${r(y + h)} ${r(x)} ${r(y + h - rr)}`,
    `L ${r(x)} ${r(y + rr)}`,
    `Q ${r(x)} ${r(y)} ${r(x + rr)} ${r(y)}`,
    'Z',
  ].join(' ');
}

/** 点是否在圆角矩形内（用于开窗露出判定，含圆角） */
export function pointInRoundRect(px: number, py: number, x: number, y: number, w: number, h: number, rad: number): boolean {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const rr = Math.max(0, Math.min(rad, w / 2, h / 2));
  if (rr <= 0.01) return true;
  const cx = Math.max(x + rr, Math.min(px, x + w - rr));
  const cy = Math.max(y + rr, Math.min(py, y + h - rr));
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= rr * rr;
}
