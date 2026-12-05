import type { Palette, ProductAnchor, ProductSpec, ProductType } from '../model/types';

export const PRODUCT_VB: Record<ProductType, { w: number; h: number }> = {
  bottle: { w: 200, h: 320 },
  can: { w: 200, h: 280 },
  carton: { w: 200, h: 300 },
};

/** 产品上需要被开窗完整露出的关键部位：按键/泵头/拉环/旋盖 + Logo */
export const PRODUCT_ANCHORS: Record<ProductType, ProductAnchor[]> = {
  bottle: [
    { id: 'button', label: '泵头按键', fx: 0.5, fy: 21 / 320 },
    { id: 'logo', label: '瓶身 Logo', fx: 0.5, fy: 186 / 320 },
  ],
  can: [
    { id: 'button', label: '拉环', fx: 0.5, fy: 30 / 280 },
    { id: 'logo', label: '罐身 Logo', fx: 0.5, fy: 150 / 280 },
  ],
  carton: [
    { id: 'button', label: '旋盖', fx: 0.5, fy: 12 / 300 },
    { id: 'logo', label: '盒面 Logo', fx: 0.5, fy: 168 / 300 },
  ],
};

const FONT = `font-family="Arial,'Helvetica Neue','Microsoft YaHei',sans-serif"`;

function bottleInner(p: Palette): string {
  const c = p.product;
  return `
  <defs>
    <linearGradient id="pgBody" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${c.bodyDark}"/>
      <stop offset="0.18" stop-color="${c.body}"/>
      <stop offset="0.55" stop-color="${c.body}" stop-opacity="0.92"/>
      <stop offset="1" stop-color="${c.bodyDark}"/>
    </linearGradient>
  </defs>
  <rect x="74" y="15" width="52" height="11" rx="3.5" fill="${c.cap}"/>
  <rect x="92" y="26" width="16" height="15" fill="${c.bodyDark}"/>
  <rect x="84" y="39" width="32" height="15" rx="4" fill="${c.cap}"/>
  <rect x="90" y="52" width="20" height="14" fill="${c.bodyDark}"/>
  <rect x="48" y="64" width="104" height="244" rx="28" fill="url(#pgBody)"/>
  <rect x="60" y="82" width="12" height="196" rx="6" fill="#ffffff" opacity="0.28"/>
  <rect x="48" y="278" width="104" height="30" rx="14" fill="${c.bodyDark}" opacity="0.22"/>
  <rect x="60" y="150" width="80" height="118" rx="10" fill="${c.label}" stroke="${c.accent}" stroke-width="1.6"/>
  <circle cx="100" cy="186" r="17" fill="${c.accent}"/>
  <text x="100" y="193.5" text-anchor="middle" ${FONT} font-size="21" font-weight="700" fill="${c.label}">A</text>
  <text x="100" y="224" text-anchor="middle" ${FONT} font-size="13" font-weight="700" letter-spacing="3.5" fill="${c.ink}">AURORA</text>
  <rect x="76" y="237" width="48" height="3.2" rx="1.6" fill="${c.ink}" opacity="0.55"/>
  <rect x="84" y="247" width="32" height="3" rx="1.5" fill="${c.ink}" opacity="0.4"/>
  <text x="100" y="262" text-anchor="middle" ${FONT} font-size="9" letter-spacing="2.5" fill="${c.ink}" opacity="0.72">SERUM · 50ml</text>`;
}

function canInner(p: Palette): string {
  const c = p.product;
  return `
  <defs>
    <linearGradient id="pgBody" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${c.bodyDark}"/>
      <stop offset="0.2" stop-color="${c.body}"/>
      <stop offset="0.6" stop-color="${c.body}"/>
      <stop offset="1" stop-color="${c.bodyDark}"/>
    </linearGradient>
  </defs>
  <rect x="92" y="20" width="16" height="22" rx="6" fill="#e9ebf0" stroke="${c.bodyDark}" stroke-width="1.4"/>
  <ellipse cx="100" cy="30" rx="4.5" ry="6" fill="${c.bodyDark}" opacity="0.55"/>
  <rect x="42" y="34" width="116" height="232" rx="12" fill="url(#pgBody)"/>
  <ellipse cx="100" cy="36" rx="58" ry="11" fill="${c.cap}"/>
  <ellipse cx="100" cy="35" rx="46" ry="7.5" fill="${c.bodyDark}" opacity="0.5"/>
  <ellipse cx="100" cy="262" rx="58" ry="10" fill="${c.bodyDark}" opacity="0.55"/>
  <rect x="54" y="52" width="10" height="196" rx="5" fill="#ffffff" opacity="0.25"/>
  <rect x="42" y="96" width="116" height="128" fill="${c.label}"/>
  <rect x="42" y="96" width="116" height="10" fill="${c.accent}"/>
  <rect x="42" y="214" width="116" height="10" fill="${c.accent}"/>
  <circle cx="100" cy="150" r="20" fill="${c.accent}"/>
  <text x="100" y="157.5" text-anchor="middle" ${FONT} font-size="24" font-weight="700" fill="${c.label}">A</text>
  <text x="100" y="196" text-anchor="middle" ${FONT} font-size="14" font-weight="700" letter-spacing="4" fill="${c.ink}">AURORA</text>
  <rect x="78" y="206" width="44" height="3" rx="1.5" fill="${c.ink}" opacity="0.5"/>
  <text x="100" y="238" text-anchor="middle" ${FONT} font-size="9" letter-spacing="2" fill="${c.ink}" opacity="0.75">SPARKLING · 330ml</text>`;
}

function cartonInner(p: Palette): string {
  const c = p.product;
  return `
  <defs>
    <linearGradient id="pgBody" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${c.bodyDark}"/>
      <stop offset="0.25" stop-color="${c.body}"/>
      <stop offset="0.7" stop-color="${c.body}"/>
      <stop offset="1" stop-color="${c.bodyDark}"/>
    </linearGradient>
  </defs>
  <rect x="92" y="3" width="16" height="17" rx="3.5" fill="${c.cap}"/>
  <polygon points="52,80 100,18 100,80" fill="${c.body}"/>
  <polygon points="100,18 148,80 100,80" fill="${c.bodyDark}"/>
  <line x1="100" y1="18" x2="100" y2="80" stroke="${c.bodyDark}" stroke-width="1.6" opacity="0.7"/>
  <rect x="52" y="80" width="96" height="212" rx="4" fill="url(#pgBody)"/>
  <line x1="52" y1="90" x2="148" y2="90" stroke="${c.bodyDark}" stroke-width="1.4" opacity="0.55"/>
  <rect x="62" y="96" width="8" height="182" rx="4" fill="#ffffff" opacity="0.22"/>
  <rect x="52" y="272" width="96" height="20" fill="${c.bodyDark}" opacity="0.25"/>
  <rect x="64" y="120" width="72" height="118" rx="6" fill="${c.label}" stroke="${c.accent}" stroke-width="1.4"/>
  <circle cx="100" cy="168" r="17" fill="${c.accent}"/>
  <text x="100" y="175.5" text-anchor="middle" ${FONT} font-size="20" font-weight="700" fill="${c.label}">A</text>
  <text x="100" y="207" text-anchor="middle" ${FONT} font-size="12" font-weight="700" letter-spacing="2.5" fill="${c.ink}">AURORA</text>
  <rect x="80" y="219" width="40" height="3" rx="1.5" fill="${c.ink}" opacity="0.5"/>
  <rect x="86" y="228" width="28" height="2.6" rx="1.3" fill="${c.ink}" opacity="0.4"/>
  <text x="100" y="244" text-anchor="middle" ${FONT} font-size="8.5" letter-spacing="1.8" fill="${c.ink}" opacity="0.72">净含量 50ml</text>`;
}

export function productInner(type: ProductType, p: Palette): { inner: string; vbW: number; vbH: number } {
  const vb = PRODUCT_VB[type];
  const inner = type === 'bottle' ? bottleInner(p) : type === 'can' ? canInner(p) : cartonInner(p);
  return { inner, vbW: vb.w, vbH: vb.h };
}

/** 完整 SVG 文档字符串 */
export function productSvgDoc(type: ProductType, p: Palette): string {
  const { inner, vbW, vbH } = productInner(type, p);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="${vbW}" height="${vbH}">${inner}</svg>`;
}

/** 可直接用于 Fabric Image / <img> 的 data URL */
export function productDataUrl(type: ProductType, p: Palette): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(productSvgDoc(type, p))}`;
}

/** 产品关键锚点在正面局部 mm 坐标 */
export function anchorLocal(product: ProductSpec, anchor: ProductAnchor): { x: number; y: number } {
  return { x: product.lx + anchor.fx * product.w, y: product.ly + anchor.fy * product.h };
}
