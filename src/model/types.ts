// 全局数据模型：所有尺寸单位均为毫米(mm)，仅在 Fabric 渲染层换算为像素

export type FaceId =
  | 'glue'
  | 'left'
  | 'front'
  | 'right'
  | 'back'
  | 'top'
  | 'bottom';

/** 六个主面（glue 为粘口襟片，不计入六面） */
export const MAIN_FACES: FaceId[] = ['left', 'front', 'right', 'back', 'top', 'bottom'];

export const FACE_NAMES: Record<FaceId, string> = {
  glue: '粘口襟',
  left: '左侧面',
  front: '正面',
  right: '右侧面',
  back: '背面',
  top: '顶面',
  bottom: '底面',
};

export interface BoxDims {
  W: number; // 正面宽
  H: number; // 正面高
  D: number; // 侧面深
  G: number; // 粘口宽
  TT: number; // 插舌长
  DF: number; // 防尘襟高
}

export interface RectMM {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 刀线折线 / 刀切线（折线带 step 折叠顺序） */
export interface LineSeg {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'cut' | 'crease';
  step?: number;
  label?: string;
}

/** 多边形刀线（闭合），points 为 sheet 坐标 mm */
export interface PolyCut {
  id: string;
  points: Array<[number, number]>;
  curves?: boolean; // 是否含圆角/曲线（渲染时用平滑路径）
}

export interface FaceGeom {
  id: FaceId;
  name: string;
  main: boolean;
  /** sheet 坐标系中的矩形区域 */
  rect: RectMM;
  /** 面内局部坐标 = 以 rect 左上角为原点 */
  foldStep: number;
  orderLabel: string;
}

export interface DielineModel {
  dims: BoxDims;
  sheetW: number;
  sheetH: number;
  /** 归一化偏移（原始坐标 -> sheet 坐标） */
  ox: number;
  oy: number;
  cuts: PolyCut[];
  lines: LineSeg[];
  faces: FaceGeom[];
  /** 折叠步骤定义对应的折线 id 组 */
  foldGroups: Array<{ step: number; title: string; desc: string; lineIds: string[] }>;
  imported: boolean;
  sourceName?: string;
}

export interface WindowSpec {
  /** 正面局部坐标 mm */
  x: number;
  y: number;
  w: number;
  h: number;
  r: number; // 圆角半径
}

export type ElementKind = 'logo' | 'text' | 'barcode' | 'mark';

export interface LayoutElement {
  id: string;
  face: FaceId;
  kind: ElementKind;
  lx: number;
  ly: number;
  w: number;
  h: number;
  text: string;
  /** 字号 mm（字高） */
  size: number;
  rotate: number;
  colorRole: 'brand' | 'ink';
}

export type ProductType = 'bottle' | 'can' | 'carton';

export interface ProductSpec {
  type: ProductType;
  /** 正面局部坐标中的摆放框 */
  lx: number;
  ly: number;
  w: number;
  h: number;
  /** 陈列视距 mm（设计辅助参数） */
  viewDistance: number;
  /** 开窗智能跟随产品按键/Logo */
  followKeys: boolean;
}

export interface ProductAnchor {
  id: 'button' | 'logo';
  label: string;
  /** 在产品正视图 viewBox 中的归一化位置 */
  fx: number;
  fy: number;
}

export interface Palette {
  id: string;
  name: string;
  paper: string;
  paperSide: string;
  paperTop: string;
  ink: string;
  brand: string;
  brandSoft: string;
  product: {
    body: string;
    bodyDark: string;
    cap: string;
    label: string;
    accent: string;
    ink: string;
  };
  dim: number;
  dark: boolean;
}

export interface OffsetHint {
  anchorId: 'button' | 'logo';
  anchorLabel: string;
  /** 建议的开窗位移 mm（正=向右/向下） */
  dx: number;
  dy: number;
  direction: string;
  message: string;
}

export type Selection =
  | { kind: 'window' }
  | { kind: 'product' }
  | { kind: 'element'; id: string }
  | { kind: 'face'; face: FaceId }
  | null;

export type ToolMode = 'select' | 'window';
export type PreviewMode = 'front' | 'three';

export interface StudioState {
  dims: BoxDims;
  window: WindowSpec | null;
  product: ProductSpec;
  elements: LayoutElement[];
  paletteId: string;
  customPaper: string | null;
  customBrand: string | null;
  tool: ToolMode;
  selection: Selection;
  showGuides: boolean;
  showAnnotations: boolean;
  snapEnabled: boolean;
  dimOpacity: number;
  previewMode: PreviewMode;
  foldStep: number | null;
  importName: string | null;
  dieline: DielineModel | null; // 导入的刀线模型；null 时使用参数化盒型
  status: string;
}
