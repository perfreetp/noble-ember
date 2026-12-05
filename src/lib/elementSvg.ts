import type { LayoutElement, Palette } from '../model/types';

/** 面内局部 mm 坐标 -> SVG 用户坐标 的映射器 */
export interface FaceMapper {
  pt: (lx: number, ly: number) => [number, number];
}

export const IDENTITY_MAPPER: FaceMapper = { pt: (x, y) => [x, y] };

const FONT = `font-family="Arial,'Helvetica Neue','Microsoft YaHei','PingFang SC',sans-serif"`;

/** 估算文本在指定字号(mm)下的宽度(mm)：CJK 约 1em，拉丁约 0.56em */
export function textWidthMM(text: string, sizeMM: number): number {
  let w = 0;
  for (const ch of text) {
    if (/[⺀-鿿豈-﫿＀-￯]/.test(ch)) w += sizeMM * 1.02;
    else if (ch === ' ') w += sizeMM * 0.32;
    else w += sizeMM * 0.56;
  }
  return w;
}

/** 按最大宽度(mm)对含显式换行的文本做自动折行 */
export function wrapLines(text: string, maxWMM: number, sizeMM: number): string[] {
  const out: string[] = [];
  for (const raw of text.split('\n')) {
    if (raw.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (const ch of raw) {
      const candidate = line + ch;
      if (line && textWidthMM(candidate, sizeMM) > maxWMM) {
        out.push(line);
        line = ch === ' ' ? '' : ch;
      } else {
        line = candidate;
      }
    }
    out.push(line);
  }
  return out;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 条码条纹（由文本确定性生成） */
function barcodeBars(e: LayoutElement, color: string): string {
  const seed = e.text.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const bars: string[] = [];
  let x = 1.2;
  let i = 0;
  const top = 1.0;
  const bh = e.h * 0.66;
  while (x < e.w - 1.2) {
    const w = 0.35 + ((seed + i * 7) % 5) * 0.28;
    const gap = 0.3 + ((seed + i * 3) % 4) * 0.22;
    bars.push(`<rect x="${r(x)}" y="${r(top)}" width="${r(w)}" height="${r(bh)}" fill="${color}"/>`);
    x += w + gap;
    i++;
  }
  const digits = e.text.replace(/[^0-9 ]/g, '');
  bars.push(
    `<text x="${r(e.w / 2)}" y="${r(e.h - 1.2)}" text-anchor="middle" ${FONT} font-size="${r(e.size)}" fill="${color}" letter-spacing="0.6">${esc(digits || '6 970000 123456')}</text>`,
  );
  return bars.join('');
}

function markContent(e: LayoutElement, color: string): string {
  const pad = 0.8;
  const label = e.text || 'PAP 21';
  const isRecycle = label.includes('♻') || label.includes('回收');
  if (isRecycle) {
    return `
      <circle cx="${r(e.w / 2)}" cy="${r(e.h / 2)}" r="${r(Math.min(e.w, e.h) / 2 - 0.6)}" fill="none" stroke="${color}" stroke-width="0.5"/>
      <text x="${r(e.w / 2)}" y="${r(e.h / 2 + e.size * 0.36)}" text-anchor="middle" ${FONT} font-size="${r(e.size * 1.5)}" fill="${color}">♻</text>`;
  }
  return `
    <rect x="${r(pad)}" y="${r(pad)}" width="${r(e.w - pad * 2)}" height="${r(e.h - pad * 2)}" rx="1.2" fill="none" stroke="${color}" stroke-width="0.45"/>
    <text x="${r(e.w / 2)}" y="${r(e.h / 2 + e.size * 0.36)}" text-anchor="middle" ${FONT} font-size="${r(e.size)}" font-weight="700" fill="${color}">${esc(label)}</text>`;
}

/** 元素自身盒坐标（mm）内的内容（含旋转），供独立 SVG / Fabric 图像使用 */
export function elementInner(e: LayoutElement, p: Palette): string {
  const color = e.colorRole === 'brand' ? p.brand : p.ink;
  let content = '';
  if (e.kind === 'logo') {
    const fs = e.size;
    content = `<text x="${r(e.w / 2)}" y="${r(e.h / 2 + fs * 0.36)}" text-anchor="middle" ${FONT} font-size="${r(fs)}" font-weight="800" letter-spacing="${r(fs * 0.14)}" fill="${color}">${esc(e.text || 'BRAND')}</text>`;
    const mx = e.w / 2 - textWidthMM(e.text || 'BRAND', fs) / 2 - fs * 0.9;
    if (mx > 1) {
      content = `<path d="M ${r(mx)} ${r(e.h / 2 - fs * 0.42)} L ${r(mx + fs * 0.42)} ${r(e.h / 2)} L ${r(mx)} ${r(e.h / 2 + fs * 0.42)} L ${r(mx - fs * 0.42)} ${r(e.h / 2)} Z" fill="${color}"/>` + content;
    }
  } else if (e.kind === 'text') {
    const fs = e.size;
    const lh = fs * 1.42;
    const lines = wrapLines(e.text, e.w, fs);
    const blockH = lines.length * lh;
    const y0 = (e.h - blockH) / 2 + fs * 0.92;
    content = lines
      .map((ln, i) => {
        const yy = y0 + i * lh;
        return `<text x="${r(e.w / 2)}" y="${r(yy)}" text-anchor="middle" ${FONT} font-size="${r(fs)}" fill="${color}">${esc(ln)}</text>`;
      })
      .join('');
  } else if (e.kind === 'barcode') {
    content = barcodeBars(e, color);
  } else {
    content = markContent(e, color);
  }
  const rot = e.rotate
    ? ` transform="translate(${r(e.w / 2)} ${r(e.h / 2)}) rotate(${e.rotate}) translate(${r(-e.w / 2)} ${r(-e.h / 2)})"`
    : '';
  return `<g${rot}>${content}</g>`;
}

/** 单个元素的独立 SVG 文档（viewBox 即元素盒 mm），用于 Fabric 图像 */
export function elementDocSvg(e: LayoutElement, p: Palette): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r(e.w)} ${r(e.h)}" width="${r(e.w)}" height="${r(e.h)}">${elementInner(e, p)}</svg>`;
}

/**
 * 渲染单个排版元素为 SVG 片段。
 * 内容坐标单位为 mm（元素自身盒），通过 mapper 的仿射基向量映射到目标坐标系；
 * 元素旋转在其自身平面内绕中心进行。
 */
export function elementToSvg(e: LayoutElement, p: Palette, mapper: FaceMapper): string {
  const [ox, oy] = mapper.pt(e.lx, e.ly);
  const [ax, ay] = mapper.pt(e.lx + 1, e.ly);
  const [bx, by] = mapper.pt(e.lx, e.ly + 1);
  const A = ax - ox;
  const B = ay - oy;
  const C = bx - ox;
  const D = by - oy;
  const matrix = `matrix(${r(A)} ${r(B)} ${r(C)} ${r(D)} ${r(ox)} ${r(oy)})`;
  return `<g transform="${matrix}">${elementInner(e, p)}</g>`;
}

function r(n: number): number {
  return Math.round(n * 100) / 100;
}
