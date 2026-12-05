import type { OffsetHint, Palette, PreviewMode, StudioState } from '../model/types';
import { productInner, PRODUCT_ANCHORS, anchorLocal } from './productSvg';
import { elementToSvg, type FaceMapper } from './elementSvg';
import { computeHints, combinedShift } from './hints';
import { roundRectD } from '../model/dieline';

interface PreviewGeom {
  vbW: number;
  vbH: number;
  K: number;
  FX: number;
  FY: number;
  fw: number;
  fh: number;
  evx: number; // 深度方向每 mm 的屏幕 x 分量
  evy: number; // 深度方向每 mm 的屏幕 y 分量
  mode: PreviewMode;
}

function frontGeom(state: StudioState, mode: PreviewMode): PreviewGeom {
  const W = state.dims.W;
  const H = state.dims.H;
  const D = state.dims.D;
  if (mode === 'front') {
    const vbW = 720;
    const vbH = 780;
    const K = Math.min(430 / W, 560 / H, 3.4);
    const fw = W * K;
    const fh = H * K;
    return { vbW, vbH, K, FX: (vbW - fw) / 2, FY: 88, fw, fh, evx: 0, evy: 0, mode };
  }
  const vbW = 920;
  const vbH = 820;
  const K = Math.min(3.05, 640 / (H + D * 0.44), 620 / (W + D * 0.74));
  const fw = W * K;
  const fh = H * K;
  return {
    vbW,
    vbH,
    K,
    FX: 228,
    FY: 150,
    fw,
    fh,
    evx: K * 0.74,
    evy: -K * 0.44,
    mode,
  };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hintOverlay(g: PreviewGeom, state: StudioState, hints: OffsetHint[]): string {
  const win = state.window;
  if (!win || hints.length === 0) return '';
  const { K, FX, FY, vbW } = g;
  const out: string[] = [];

  // 关键锚点标记（脉冲）
  for (const a of PRODUCT_ANCHORS[state.product.type]) {
    const p = anchorLocal(state.product, a);
    const [ax, ay] = [FX + p.x * K, FY + p.y * K];
    const bad = hints.some((h) => h.anchorId === a.id);
    if (bad) {
      out.push(`<circle cx="${r(ax)}" cy="${r(ay)}" r="10" fill="none" stroke="#f59e0b" stroke-width="2.5">
        <animate attributeName="r" values="8;16;8" dur="1.4s" repeatCount="indefinite"/>
        <animate attributeName="stroke-opacity" values="1;0.25;1" dur="1.4s" repeatCount="indefinite"/>
      </circle>`);
      out.push(`<circle cx="${r(ax)}" cy="${r(ay)}" r="4" fill="#f59e0b"/>`);
    }
  }

  // 建议偏移幽灵窗（绿色虚线）
  const shift = combinedShift(hints);
  if (Math.abs(shift.dx) > 0.5 || Math.abs(shift.dy) > 0.5) {
    const gx = FX + (win.x + shift.dx) * K;
    const gy = FY + (win.y + shift.dy) * K;
    out.push(
      `<rect x="${r(gx)}" y="${r(gy)}" width="${r(win.w * K)}" height="${r(win.h * K)}" rx="${r(win.r * K)}"
        fill="rgba(34,197,94,0.10)" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="9 6"/>`,
    );
  }

  // 每条提示一个方向箭头（从窗口对应边中点沿建议位移方向）
  hints.forEach((h, i) => {
    const dx = h.dx * K;
    const dy = h.dy * K;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    let sx = FX + (win.x + win.w / 2) * K;
    let sy = FY + (win.y + win.h / 2) * K;
    if (h.dy < -0.5) {
      sy = FY + win.y * K;
      sx = FX + (win.x + win.w / 2) * K;
    } else if (h.dy > 0.5) {
      sy = FY + (win.y + win.h) * K;
    }
    if (h.dx < -0.5) sx = FX + win.x * K;
    else if (h.dx > 0.5) sx = FX + (win.x + win.w) * K;
    const arrowLen = 52;
    const ex = sx + ux * arrowLen;
    const ey = sy + uy * arrowLen;
    out.push(`
      <defs><marker id="ah${i}" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
        <path d="M0,0 L10,5 L0,10 Z" fill="#f59e0b"/>
      </marker></defs>
      <line x1="${r(sx)}" y1="${r(sy)}" x2="${r(ex)}" y2="${r(ey)}" stroke="#f59e0b" stroke-width="3.5"
        stroke-linecap="round" marker-end="url(#ah${i})"/>`);
  });

  // 左上角提示胶囊（固定安全区，不遮挡盒面品牌）
  const arrowGlyph = (h: OffsetHint) =>
    h.dy < -0.5 ? '↑' : h.dy > 0.5 ? '↓' : h.dx < -0.5 ? '←' : '→';
  hints.forEach((h, i) => {
    const chipW = 268;
    const chipH = 30;
    const cx = 18;
    const cy = 16 + i * 36;
    const mmText = [Math.abs(Math.round(h.dx)) > 0 ? `左右 ${Math.abs(Math.round(h.dx))}mm` : '', Math.abs(Math.round(h.dy)) > 0 ? `上下 ${Math.abs(Math.round(h.dy))}mm` : ''].filter(Boolean).join(' · ');
    const text = `${arrowGlyph(h)} ${h.anchorLabel}：窗口${h.direction}偏移（${mmText}）`;
    out.push(`
      <g>
        <rect x="${cx}" y="${cy}" width="${chipW}" height="${chipH}" rx="15" fill="#1f2937" opacity="0.92"/>
        <circle cx="${cx + 17}" cy="${cy + chipH / 2}" r="4" fill="#f59e0b"/>
        <text x="${cx + 29}" y="${cy + 20}" font-family="Arial,'Microsoft YaHei',sans-serif" font-size="13.5" font-weight="700" fill="#fbbf24">${esc(text)}</text>
      </g>`);
  });
  void vbW;
  return out.join('\n');
}

/** 生成入盒陈列预览完整 SVG */
export function buildPreviewSvg(state: StudioState, p: Palette, mode: PreviewMode): string {
  const g = frontGeom(state, mode);
  const { vbW, vbH, K, FX, FY, fw, fh, evx, evy } = g;
  const W = state.dims.W;
  const H = state.dims.H;
  const D = state.dims.D;
  const hints = computeHints(state);

  const frontMapper: FaceMapper = { pt: (lx, ly) => [FX + lx * K, FY + ly * K] };
  const rightMapper: FaceMapper = {
    pt: (lx, ly) => [FX + fw + lx * evx + ly * 0, FY + lx * evy + ly * K],
  };
  const topMapper: FaceMapper = {
    // 顶面局部 ly=0 位于插舌/外缘（折叠后为远边），ly=D 位于正面铰链（近边），需反向映射深度轴
    pt: (lx, ly) => [FX + lx * K + (D - ly) * evx, FY + (D - ly) * evy],
  };

  const frontEls = state.elements.filter((e) => e.face === 'front').map((e) => elementToSvg(e, p, frontMapper)).join('\n');
  const rightEls = mode === 'three' ? state.elements.filter((e) => e.face === 'right').map((e) => elementToSvg(e, p, rightMapper)).join('\n') : '';
  const topEls = mode === 'three' ? state.elements.filter((e) => e.face === 'top').map((e) => elementToSvg(e, p, topMapper)).join('\n') : '';

  // 产品嵌入
  const { inner: prodInner, vbW: pvW, vbH: pvH } = productInner(state.product.type, p);
  const prodX = FX + state.product.lx * K;
  const prodY = FY + state.product.ly * K;
  const prodW = state.product.w * K;
  const prodH = state.product.h * K;
  const productEmbed = `<svg x="${r(prodX)}" y="${r(prodY)}" width="${r(prodW)}" height="${r(prodH)}" viewBox="0 0 ${pvW} ${pvH}" preserveAspectRatio="none">${prodInner}</svg>`;

  // 开窗洞 + 压暗遮罩（evenodd：仅压暗正面盒面内、窗口外的区域，突出陈列层次）
  let composite = '';
  const win = state.window;
  if (win) {
    const wx = FX + win.x * K;
    const wy = FY + win.y * K;
    const ww = win.w * K;
    const wh = win.h * K;
    const wr = win.r * K;
    const holeD = roundRectD(wx, wy, ww, wh, wr);
    const outerD = `M ${r(FX)} ${r(FY)} L ${r(FX + fw)} ${r(FY)} L ${r(FX + fw)} ${r(FY + fh)} L ${r(FX)} ${r(FY + fh)} Z`;
    composite = `
      <path d="${outerD} ${holeD}" fill="rgba(8,10,18,${p.dim})" fill-rule="evenodd"/>
      <path d="${holeD}" fill="none" stroke="rgba(0,0,0,0.42)" stroke-width="2.5"/>
      <path d="${roundRectD(wx + 1.5, wy + 1.5, ww - 3, wh - 3, Math.max(0, wr - 1.5))}" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="1.2"/>
      <path d="${roundRectD(wx, wy, ww, wh, wr)}" fill="url(#glassSheen)" opacity="0.5"/>`;
  } else {
    composite = `<rect x="${FX}" y="${FY}" width="${fw}" height="${fh}" fill="rgba(8,10,18,${p.dim * 0.5})"/>`;
  }

  const boxShadow = `filter="url(#boxShadow)"`;
  const threeFaces =
    mode === 'three'
      ? `
    <polygon points="${r(FX)},${r(FY)} ${r(FX + fw)},${r(FY)} ${r(FX + fw + D * evx)},${r(FY + D * evy)} ${r(FX + D * evx)},${r(FY + D * evy)}"
      fill="${p.paperTop}" stroke="rgba(0,0,0,0.14)" stroke-width="1.2"/>
    ${topEls}
    <polygon points="${r(FX + fw)},${r(FY)} ${r(FX + fw + D * evx)},${r(FY + D * evy)} ${r(FX + fw + D * evx)},${r(FY + fh + D * evy)} ${r(FX + fw)},${r(FY + fh)}"
      fill="${p.paperSide}" stroke="rgba(0,0,0,0.16)" stroke-width="1.2"/>
    ${rightEls}
    <ellipse cx="${r(FX + fw / 2 + D * evx * 0.4)}" cy="${r(FY + fh + 26)}" rx="${r(fw * 0.62)}" ry="20" fill="rgba(20,24,34,0.22)"/>`
      : `<ellipse cx="${r(FX + fw / 2)}" cy="${r(FY + fh + 30)}" rx="${r(fw * 0.58)}" ry="22" fill="rgba(20,24,34,0.20)"/>`;

  const caption = mode === 'front' ? '入盒陈列预览 · 正视（遮罩合成）' : '入盒陈列预览 · 3/4 立体（侧面/顶面联动）';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="${vbW}" height="${vbH}">
  <defs>
    <linearGradient id="backdrop" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f7f8fa"/>
      <stop offset="1" stop-color="#e6e9ef"/>
    </linearGradient>
    <linearGradient id="paperGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${p.paper}"/>
      <stop offset="1" stop-color="${p.paperSide}"/>
    </linearGradient>
    <linearGradient id="glassSheen" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.34"/>
      <stop offset="0.45" stop-color="#ffffff" stop-opacity="0.05"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.16"/>
    </linearGradient>
    <filter id="boxShadow" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#141822" flood-opacity="0.28"/>
    </filter>
  </defs>
  <rect width="${vbW}" height="${vbH}" fill="url(#backdrop)"/>
  ${threeFaces}
  <g ${boxShadow}>
    <rect x="${r(FX)}" y="${r(FY)}" width="${r(fw)}" height="${r(fh)}" fill="url(#paperGrad)" stroke="rgba(0,0,0,0.14)" stroke-width="1.4"/>
  </g>
  ${productEmbed}
  ${composite}
  ${frontEls}
  ${hintOverlay(g, state, hints)}
  <text x="28" y="${vbH - 24}" font-family="Arial,'Microsoft YaHei',sans-serif" font-size="15" font-weight="600" fill="#6b7280">${esc(caption)} · ${esc(p.name)}</text>
  <text x="${vbW - 28}" y="${vbH - 24}" text-anchor="end" font-family="Arial,'Microsoft YaHei',sans-serif" font-size="13" fill="#9aa1ad">${state.dims.W}×${state.dims.H}×${state.dims.D} mm · 视距 ${state.product.viewDistance}mm</text>
</svg>`;
}

export function previewSvgDataUrl(state: StudioState, p: Palette, mode: PreviewMode): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildPreviewSvg(state, p, mode))}`;
}

function r(n: number): number {
  return Math.round(n * 100) / 100;
}
