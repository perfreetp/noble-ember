import type { OffsetHint, Palette, StudioState, WindowSpec } from '../model/types';
import { PRODUCT_ANCHORS, anchorLocal } from './productSvg';
import { pointInRoundRect } from '../model/dieline';

/**
 * 分析产品按键/Logo 相对开窗的露出情况，给出开窗应移动的方向与毫米偏移。
 * 偏移按“让关键锚点进入窗口安全内框（避开圆角）”的最小位移计算。
 */
export function computeHints(state: StudioState): OffsetHint[] {
  const win = state.window;
  if (!win) return [];
  const anchors = PRODUCT_ANCHORS[state.product.type];
  const safe = Math.max(0, Math.min(win.r * 0.55, 7));
  const sx = win.x + safe;
  const sy = win.y + safe;
  const sw = win.w - safe * 2;
  const sh = win.h - safe * 2;
  const hints: OffsetHint[] = [];

  for (const a of anchors) {
    const p = anchorLocal(state.product, a);
    const inside = pointInRoundRect(p.x, p.y, win.x, win.y, win.w, win.h, win.r);
    if (inside && pointInRoundRect(p.x, p.y, sx, sy, sw, sh, Math.max(0, win.r - safe))) continue;

    let dx = 0;
    let dy = 0;
    if (p.x < sx) dx = p.x - sx; // 锚点在左外 -> 窗口左移（dx 负）
    else if (p.x > sx + sw) dx = p.x - (sx + sw); // 锚点在右外 -> 窗口右移

    if (p.y < sy) dy = p.y - sy;
    else if (p.y > sy + sh) dy = p.y - (sy + sh);

    const dirs: string[] = [];
    if (dy < -0.5) dirs.push('上');
    if (dy > 0.5) dirs.push('下');
    if (dx < -0.5) dirs.push('左');
    if (dx > 0.5) dirs.push('右');
    const direction = dirs.length ? `向${dirs.join('')}` : '微调';

    const parts: string[] = [];
    if (Math.abs(dy) > 0.5) parts.push(`上下偏移 ${Math.abs(Math.round(dy))}mm`);
    if (Math.abs(dx) > 0.5) parts.push(`左右偏移 ${Math.abs(Math.round(dx))}mm`);
    hints.push({
      anchorId: a.id,
      anchorLabel: a.label,
      dx: round1(dx),
      dy: round1(dy),
      direction,
      message: `${a.label}未完整落入开窗，建议窗口${direction}移动（${parts.join('、') || '微调'}）`,
    });
  }
  return hints;
}

/** 一键修正：取所有提示中各轴最大位移，使全部锚点进入安全框 */
export function combinedShift(hints: OffsetHint[]): { dx: number; dy: number } {
  let dx = 0;
  let dy = 0;
  for (const h of hints) {
    // 同方向取最大绝对值；异方向时累加冲突（罕见），这里逐轴取极值
    if (Math.abs(h.dx) > Math.abs(dx)) dx = h.dx;
    if (Math.abs(h.dy) > Math.abs(dy)) dy = h.dy;
  }
  return { dx: round1(dx), dy: round1(dy) };
}

/** 窗口在正面内的合法范围（含边距） */
export function clampWindowToFront(win: WindowSpec, W: number, H: number): WindowSpec {
  const w = Math.min(win.w, W - 4);
  const h = Math.min(win.h, H - 4);
  const r = Math.min(win.r, w / 2, h / 2);
  return {
    ...win,
    w,
    h,
    r,
    x: Math.max(2, Math.min(win.x, W - w - 2)),
    y: Math.max(2, Math.min(win.y, H - h - 2)),
  };
}

/** 按陈列视距计算产品相对开窗的推荐缩放：视距越远，产品在画面中占比越小 */
export function viewDistanceScale(viewDistance: number): number {
  // 以 300mm 为标准陈列视距，距离每变化 100mm 缩放约 8%
  return Math.round((300 / viewDistance) * 1000) / 1000;
}

export function paletteOf(state: StudioState, palettes: Palette[]): Palette {
  return palettes.find((p) => p.id === state.paletteId) ?? palettes[0];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
