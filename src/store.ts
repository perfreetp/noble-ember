import { createStore } from 'solid-js/store';
import type {
  BoxDims,
  DielineModel,
  ElementKind,
  LayoutElement,
  PreviewMode,
  ProductSpec,
  ProductType,
  Selection,
  StudioState,
  ToolMode,
  WindowSpec,
} from './model/types';
import { DEFAULT_DIMS } from './model/dieline';
import { PRODUCT_ANCHORS, PRODUCT_VB, anchorLocal } from './lib/productSvg';
import { clampWindowToFront } from './lib/hints';

let seq = 0;
const nid = (p: string) => `${p}-${++seq}`;

export function makeDefaultWindow(d: BoxDims): WindowSpec {
  const w = Math.round(d.W * 0.53);
  const h = Math.round(d.H * 0.48);
  const r = Math.round(Math.min(12, d.W * 0.1, w / 4));
  return {
    x: Math.round((d.W - w) / 2),
    y: Math.round(d.H * 0.22),
    w,
    h,
    r,
  };
}

export function makeDefaultProduct(d: BoxDims, win: WindowSpec, type: ProductType = 'bottle'): ProductSpec {
  const ratio = PRODUCT_VB[type].h / PRODUCT_VB[type].w;
  let w = win.w * 1.09;
  let h = w * ratio;
  const maxH = d.H * 0.82;
  if (h > maxH) {
    h = maxH;
    w = h / ratio;
  }
  const cx = win.x + win.w / 2;
  const cy = win.y + win.h / 2;
  return {
    type,
    lx: Math.round((cx - w / 2) * 10) / 10,
    ly: Math.round((cy - h / 2) * 10) / 10,
    w: Math.round(w * 10) / 10,
    h: Math.round(h * 10) / 10,
    viewDistance: 300,
    followKeys: false,
  };
}

function el(partial: Partial<LayoutElement> & Pick<LayoutElement, 'face' | 'kind' | 'lx' | 'ly' | 'w' | 'h' | 'text'>): LayoutElement {
  return { id: nid('el'), size: 4.2, rotate: 0, colorRole: 'ink', ...partial };
}

/** 为给定盒型生成一套完整的默认排版（六面品牌/规格/条码/标记） */
export function makeDefaultElements(d: BoxDims): LayoutElement[] {
  const s = Math.max(0.6, Math.min(d.W / 120, d.H / 180, d.D / 60));
  const fs = (mm: number) => Math.round(mm * s * 10) / 10;
  const W = d.W;
  const H = d.H;
  const D = d.D;
  const out: LayoutElement[] = [
    el({ face: 'front', kind: 'logo', lx: W / 2 - 22 * s, ly: 10 * s, w: 44 * s, h: 13 * s, text: 'AURORA', size: fs(8), colorRole: 'brand' }),
    el({ face: 'front', kind: 'text', lx: W / 2 - 30 * s, ly: 25 * s, w: 60 * s, h: 7 * s, text: '焕活精华液 · SKIN SERUM', size: fs(3.6) }),
    el({ face: 'right', kind: 'logo', lx: 8 * s, ly: 18 * s, w: Math.min(44 * s, D - 12), h: 18 * s, text: 'AURORA', size: fs(8.5), colorRole: 'brand' }),
    el({
      face: 'right', kind: 'text', lx: 6 * s, ly: 52 * s, w: Math.min(48 * s, D - 10), h: Math.min(78 * s, H - 120 * s),
      text: '产品名称：焕活精华液\n净含量：50ml\n主要成分：水、甘油、烟酰胺、透明质酸\n使用方法：洁面后取适量轻拍于面部\n贮存条件：置于阴凉干燥处\n生产批号：20261206\n限期使用日期：2029-12',
      size: fs(4.1),
    }),
    el({ face: 'right', kind: 'barcode', lx: 8 * s, ly: H - 34 * s, w: Math.min(44 * s, D - 12), h: 22 * s, text: '6 970000 123456', size: fs(3.4) }),
    el({ face: 'top', kind: 'logo', lx: W / 2 - 22 * s, ly: 12 * s, w: 44 * s, h: 15 * s, text: 'AURORA', size: fs(9.5), colorRole: 'brand' }),
    el({ face: 'top', kind: 'text', lx: W / 2 - 32 * s, ly: 34 * s, w: 64 * s, h: 10 * s, text: '焕活精华 · 50ml', size: fs(5) }),
    el({
      face: 'left', kind: 'text', lx: 7 * s, ly: 28 * s, w: Math.min(46 * s, D - 12), h: Math.min(80 * s, H - 60 * s),
      text: 'AURORA\n以光焕肤\n\n甄选烟酰胺与透明质酸\n层层渗透\n令肌肤透亮柔润\n\nSKIN RITUAL',
      size: fs(4.2),
    }),
    el({
      face: 'back', kind: 'text', lx: 14 * s, ly: 22 * s, w: W - 28 * s, h: 96 * s,
      text: 'AURORA 焕活精华液\n\n【成分】水、甘油、烟酰胺、透明质酸钠、香精、苯氧乙醇…\n【使用】每日早晚洁面后，取 2-3 滴轻拍至吸收。\n【注意】避免入眼；敏感肌先做局部测试。\n【贮存】阴凉干燥处，避免阳光直射。\n\n委托方：极光美妆（上海）有限公司\n地址：上海市浦东新区科创路 88 号',
      size: fs(4.3),
    }),
    el({ face: 'back', kind: 'barcode', lx: W / 2 - 22 * s, ly: H - 30 * s, w: 44 * s, h: 22 * s, text: '6 970000 123456', size: fs(3.4) }),
    el({ face: 'back', kind: 'mark', lx: 14 * s, ly: H - 26 * s, w: 16 * s, h: 16 * s, text: 'PAP 21', size: fs(3.2) }),
    el({ face: 'bottom', kind: 'text', lx: 10 * s, ly: 20 * s, w: W - 20 * s, h: 14 * s, text: 'AURORA 焕活精华液 50ml · 批号/限期见侧面', size: fs(4.4) }),
    el({ face: 'bottom', kind: 'mark', lx: W - 26 * s, ly: D - 20 * s, w: 16 * s, h: 16 * s, text: '♻', size: fs(8) }),
  ];
  return out;
}

export function makeDefaultLayout(d: BoxDims) {
  const window = makeDefaultWindow(d);
  const product = makeDefaultProduct(d, window);
  const elements = makeDefaultElements(d);
  return { window, product, elements };
}

const initialLayout = makeDefaultLayout(DEFAULT_DIMS);

export const [state, setState] = createStore<StudioState>({
  dims: { ...DEFAULT_DIMS },
  window: initialLayout.window,
  product: initialLayout.product,
  elements: initialLayout.elements,
  paletteId: 'aurora-red',
  customPaper: null,
  customBrand: null,
  tool: 'select',
  selection: null,
  showGuides: true,
  showAnnotations: true,
  snapEnabled: true,
  dimOpacity: 0.55,
  previewMode: 'front',
  foldStep: null,
  importName: null,
  dieline: null,
  status: '就绪：在展开图中选择「开窗工具」后，于正面拖出开窗矩形',
});

function patch(p: Partial<StudioState>) {
  setState(p);
}

function clampElementToFace(e: LayoutElement, d: BoxDims): LayoutElement {
  const faceSize: Record<string, { w: number; h: number }> = {
    front: { w: d.W, h: d.H },
    back: { w: d.W, h: d.H },
    left: { w: d.D, h: d.H },
    right: { w: d.D, h: d.H },
    top: { w: d.W, h: d.D },
    bottom: { w: d.W, h: d.D },
    glue: { w: d.G, h: d.H },
  };
  const fs = faceSize[e.face] ?? { w: d.W, h: d.H };
  const w = Math.min(e.w, fs.w - 2);
  const h = Math.min(e.h, fs.h - 2);
  return { ...e, w, h, lx: Math.max(1, Math.min(e.lx, fs.w - w - 1)), ly: Math.max(1, Math.min(e.ly, fs.h - h - 1)) };
}

export const actions = {
  setStatus(msg: string) {
    patch({ status: msg });
  },
  setTool(tool: ToolMode) {
    patch({ tool, selection: tool === 'window' ? { kind: 'window' } : state.selection });
    if (tool === 'window') patch({ status: '开窗工具：在正面区域按住拖出矩形，松开即生成开窗；拖拽边角可改圆角' });
  },
  select(sel: Selection) {
    patch({ selection: sel });
  },
  setPreviewMode(m: PreviewMode) {
    patch({ previewMode: m });
  },
  toggleGuides() {
    patch({ showGuides: !state.showGuides });
  },
  toggleAnnotations() {
    patch({ showAnnotations: !state.showAnnotations });
  },
  toggleSnap() {
    patch({ snapEnabled: !state.snapEnabled });
  },
  setDimOpacity(v: number) {
    patch({ dimOpacity: v });
  },
  setPalette(id: string) {
    patch({ paletteId: id, customPaper: null, customBrand: null });
  },
  setCustomPaper(v: string | null) {
    patch({ customPaper: v });
  },
  setCustomBrand(v: string | null) {
    patch({ customBrand: v });
  },
  setFoldStep(step: number | null) {
    patch({ foldStep: state.foldStep === step ? null : step });
  },

  updateDims(p: Partial<BoxDims>) {
    const d = { ...state.dims, ...p };
    d.W = Math.max(60, Math.min(400, d.W));
    d.H = Math.max(60, Math.min(420, d.H));
    d.D = Math.max(25, Math.min(200, d.D));
    d.G = Math.max(8, Math.min(30, d.G));
    d.TT = Math.max(6, Math.min(24, d.TT));
    d.DF = Math.max(10, Math.min(60, d.DF));
    const win = state.window ? clampWindowToFront(state.window, d.W, d.H) : null;
    const product = { ...state.product };
    const ratio = PRODUCT_VB[product.type].h / PRODUCT_VB[product.type].w;
    product.w = Math.min(product.w, d.W * 0.9);
    product.h = product.w * ratio;
    if (product.h > d.H * 0.9) {
      product.h = d.H * 0.9;
      product.w = product.h / ratio;
    }
    product.lx = Math.max(2, Math.min(product.lx, d.W - product.w - 2));
    product.ly = Math.max(2, Math.min(product.ly, d.H - product.h - 2));
    const elements = state.elements.map((e) => clampElementToFace(e, d));
    patch({ dims: d, window: win, product, elements });
    this.setStatus(`盒型尺寸已更新：${d.W} × ${d.H} × ${d.D} mm，排版已按新面幅约束`);
  },

  /** 载入导入的刀线模型：以识别出的正面尺寸重置整套排版 */
  loadImportedModel(model: DielineModel, fileName: string) {
    const d = { ...model.dims };
    const layout = makeDefaultLayout(d);
    patch({
      dieline: model,
      importName: fileName,
      dims: d,
      window: layout.window,
      product: layout.product,
      elements: layout.elements,
      selection: null,
      foldStep: null,
      tool: 'select',
      status: `已导入「${fileName}」：按折线识别出 ${model.faces.filter((f) => f.main).length} 个主面，折叠顺序已标注`,
    });
  },

  clearImport() {
    const d = { ...DEFAULT_DIMS };
    const layout = makeDefaultLayout(d);
    patch({
      dieline: null,
      importName: null,
      dims: d,
      window: layout.window,
      product: layout.product,
      elements: layout.elements,
      selection: null,
      foldStep: null,
      status: '已切换回参数化标准盒型',
    });
  },

  addWindow(win: WindowSpec) {
    const clamped = clampWindowToFront(win, state.dims.W, state.dims.H);
    patch({ window: clamped, selection: { kind: 'window' }, tool: 'select' });
    this.setStatus('开窗已创建：可拖动移动、拖四角缩放、拖紫色圆点改圆角；边缘会吸附刀线');
  },
  updateWindow(p: Partial<WindowSpec>) {
    if (!state.window) return;
    const merged = { ...state.window, ...p };
    patch({ window: clampWindowToFront(merged, state.dims.W, state.dims.H) });
  },
  removeWindow() {
    patch({ window: null, selection: null });
    this.setStatus('开窗已删除，可用开窗工具重新拖出');
  },

  updateProduct(p: Partial<ProductSpec>) {
    const merged = { ...state.product, ...p };
    const d = state.dims;
    // 产品层约束在正面幅面内（边缘即折线/刀线，自动避让）
    merged.w = Math.max(20, Math.min(merged.w, d.W - 4));
    merged.h = Math.max(20, Math.min(merged.h, d.H - 4));
    merged.lx = Math.max(1, Math.min(merged.lx, d.W - merged.w - 1));
    merged.ly = Math.max(1, Math.min(merged.ly, d.H - merged.h - 1));
    patch({ product: merged });
  },
  setProductType(type: ProductType) {
    const ratio = PRODUCT_VB[type].h / PRODUCT_VB[type].w;
    const p = state.product;
    let w = p.w;
    let h = w * ratio;
    const maxH = state.dims.H * 0.85;
    if (h > maxH) {
      h = maxH;
      w = h / ratio;
    }
    patch({ product: { ...p, type, w: round1(w), h: round1(h) }, selection: { kind: 'product' } });
    this.setStatus(`产品视图已切换为${type === 'bottle' ? '精华瓶' : type === 'can' ? '罐体' : '纸盒'}，配色随方案联动`);
  },
  /** 按陈列视距把产品缩放并对齐到开窗中心 */
  alignProductToWindow() {
    const win = state.window;
    if (!win) {
      this.setStatus('请先创建开窗，再执行视距对齐');
      return;
    }
    const d = state.dims;
    const vd = state.product.viewDistance;
    const k = Math.max(0.8, Math.min(1.5, vd / 300));
    const ratio = PRODUCT_VB[state.product.type].h / PRODUCT_VB[state.product.type].w;
    let w = win.w * 1.08 * k;
    let h = w * ratio;
    if (w > d.W * 0.88) w = d.W * 0.88;
    if (h > d.H * 0.82) {
      h = d.H * 0.82;
      w = h / ratio;
    }
    const cx = win.x + win.w / 2;
    const cy = win.y + win.h / 2;
    const lx = Math.max(2, Math.min(cx - w / 2, d.W - w - 2));
    const ly = Math.max(2, Math.min(cy - h / 2, d.H - h - 2));
    patch({ product: { ...state.product, w: round1(w), h: round1(h), lx: round1(lx), ly: round1(ly) }, selection: { kind: 'product' } });
    this.setStatus(`已按 ${vd}mm 陈列视距缩放产品并对齐开窗中心（缩放系数 ${k.toFixed(2)}）`);
  },
  /** 智能跟随：窗口中心移到产品按键+Logo 锚点簇中心，保持窗口尺寸；幂等避免 effect 循环 */
  followWindowToKeys() {
    const win = state.window;
    if (!win) return;
    const anchors = PRODUCT_ANCHORS[state.product.type].map((a) => anchorLocal(state.product, a));
    const cx = anchors.reduce((s, p) => s + p.x, 0) / anchors.length;
    const cy = anchors.reduce((s, p) => s + p.y, 0) / anchors.length;
    const next = clampWindowToFront({ ...win, x: cx - win.w / 2, y: cy - win.h / 2 }, state.dims.W, state.dims.H);
    if (
      Math.abs(next.x - win.x) < 0.05 &&
      Math.abs(next.y - win.y) < 0.05 &&
      next.w === win.w &&
      next.h === win.h &&
      next.r === win.r
    ) {
      return;
    }
    patch({ window: next });
  },
  toggleFollowKeys() {
    const on = !state.product.followKeys;
    patch({ product: { ...state.product, followKeys: on } });
    if (on) this.followWindowToKeys();
    this.setStatus(on ? '智能跟随已开启：开窗将跟随产品按键与 Logo 位置' : '智能跟随已关闭');
  },
  applyHintShift(dx: number, dy: number) {
    if (!state.window) return;
    const next = clampWindowToFront({ ...state.window, x: state.window.x + dx, y: state.window.y + dy }, state.dims.W, state.dims.H);
    patch({ window: next });
    this.setStatus(`已按提示偏移开窗（${Math.round(dx)} / ${Math.round(dy)} mm），关键部位应完整露出`);
  },

  addElement(kind: ElementKind, face?: string) {
    const faceId = (face ?? (state.selection?.kind === 'face' ? state.selection.face : 'front')) as LayoutElement['face'];
    const d = state.dims;
    const fs = faceSizeMM(faceId, d);
    const presets: Record<ElementKind, Partial<LayoutElement>> = {
      logo: { w: Math.min(44, fs.w - 8), h: 14, text: 'BRAND', size: 8, colorRole: 'brand' },
      text: { w: Math.min(60, fs.w - 8), h: 24, text: '规格文字：\n净含量：50ml\n批号：20261206', size: 4.2, colorRole: 'ink' },
      barcode: { w: 44, h: 22, text: '6 970000 123456', size: 3.4, colorRole: 'ink' },
      mark: { w: 16, h: 16, text: 'PAP 21', size: 3.2, colorRole: 'ink' },
    };
    const p = presets[kind];
    const w = Math.min(p.w!, fs.w - 2);
    const h = Math.min(p.h!, fs.h - 2);
    const e: LayoutElement = {
      id: nid('el'),
      face: faceId,
      kind,
      lx: Math.round((fs.w - w) / 2),
      ly: Math.round((fs.h - h) / 2),
      w,
      h,
      text: p.text!,
      size: p.size ?? 4.2,
      rotate: 0,
      colorRole: p.colorRole ?? 'ink',
    };
    setState({ elements: [...state.elements, e], selection: { kind: 'element', id: e.id } });
    this.setStatus(`已在「${faceName(faceId)}」添加${kindName(kind)}，可拖动、在右侧改文字与字号`);
  },
  updateElement(id: string, p: Partial<LayoutElement>) {
    // 任何几何变更都约束在所属面内，沿折线/刀边自动避让
    setState({
      elements: state.elements.map((e) => (e.id === id ? clampElementToFace({ ...e, ...p }, state.dims) : e)),
    });
  },
  removeElement(id: string) {
    setState({ elements: state.elements.filter((e) => e.id !== id), selection: null });
    this.setStatus('排版元素已删除');
  },
  deleteSelection() {
    const sel = state.selection;
    if (sel?.kind === 'element') this.removeElement(sel.id);
    else if (sel?.kind === 'window') this.removeWindow();
    else if (sel?.kind === 'product') {
      this.setStatus('产品视图为必排层，可在右侧调整或切换类型');
    }
  },
};

function faceSizeMM(face: LayoutElement['face'], d: BoxDims): { w: number; h: number } {
  switch (face) {
    case 'left':
    case 'right':
      return { w: d.D, h: d.H };
    case 'top':
    case 'bottom':
      return { w: d.W, h: d.D };
    case 'glue':
      return { w: d.G, h: d.H };
    default:
      return { w: d.W, h: d.H };
  }
}

export function faceName(f: string): string {
  return { glue: '粘口襟', left: '左侧面', front: '正面', right: '右侧面', back: '背面', top: '顶面', bottom: '底面' }[f] ?? f;
}

export function kindName(k: ElementKind): string {
  return { logo: '品牌标识', text: '规格文字', barcode: '条码', mark: '回收/认证标记' }[k];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
