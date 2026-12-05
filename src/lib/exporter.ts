import JSZip from 'jszip';
import type { DielineModel, Palette, StudioState } from '../model/types';
import { getFace, pointsToPathD, roundRectD } from '../model/dieline';
import { elementToSvg, type FaceMapper } from './elementSvg';
import { productInner } from './productSvg';
import { buildPreviewSvg } from './previewSvg';
import { parseDielineSvg } from '../model/importDieline';
import { FACE_NAMES, MAIN_FACES } from '../model/types';

const CUT_COLOR = '#d23b2a';
const CREASE_COLOR = '#1f6feb';

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadSvg(filename: string, svg: string): void {
  downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
}

export async function readDielineFile(file: File): Promise<DielineModel> {
  const text = await file.text();
  return parseDielineSvg(text, file.name);
}

function svgDoc(body: string, vbW: number, vbH: number, opts: { mm?: boolean; title?: string } = {}): string {
  const unit = opts.mm ? 'mm' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r(vbW)} ${r(vbH)}" width="${r(vbW)}${unit}" height="${r(vbH)}${unit}">
<title>${opts.title ?? 'dieline'}</title>
${body}</svg>`;
}

/** 收集模型中所有轴对齐线段（刀线+折线），用于分面边界判定 */
interface ESeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'cut' | 'crease';
}
function allEdgeSegs(model: DielineModel): ESeg[] {
  const out: ESeg[] = model.lines.map((l) => ({ x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, kind: l.kind }));
  for (const c of model.cuts) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const [x1, y1] = c.points[i];
      const [x2, y2] = c.points[i + 1];
      out.push({ x1, y1, x2, y2, kind: 'cut' });
    }
  }
  return out;
}

function lineSegSvg(s: ESeg, width = 0.35): string {
  const color = s.kind === 'crease' ? CREASE_COLOR : CUT_COLOR;
  const dash = s.kind === 'crease' ? ' stroke-dasharray="2.4 1.4"' : '';
  const w = s.kind === 'crease' ? width : width + 0.05;
  return `<line x1="${r(s.x1)}" y1="${r(s.y1)}" x2="${r(s.x2)}" y2="${r(s.y2)}" stroke="${color}" stroke-width="${w}"${dash} stroke-linecap="round"/>`;
}

/** 正面开窗 + 产品 + 正面元素 的公共片段（sheet mm 坐标） */
function frontContentSvg(state: StudioState, model: DielineModel, p: Palette): string {
  const front = getFace(model, 'front');
  const fx = front.rect.x;
  const fy = front.rect.y;
  const parts: string[] = [];

  if (state.window) {
    const w = state.window;
    const d = roundRectD(fx + w.x, fy + w.y, w.w, w.h, w.r);
    parts.push(`<path d="${d}" fill="${CUT_COLOR}" fill-opacity="0.05"/>`);
    parts.push(`<path d="${d}" fill="none" stroke="${CUT_COLOR}" stroke-width="0.45"/>`);
  }

  const { inner, vbW, vbH } = productInner(state.product.type, p);
  const pr = state.product;
  parts.push(
    `<svg x="${r(fx + pr.lx)}" y="${r(fy + pr.ly)}" width="${r(pr.w)}" height="${r(pr.h)}" viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="none">${inner}</svg>`,
  );

  const mapper: FaceMapper = { pt: (lx, ly) => [fx + lx, fy + ly] };
  for (const e of state.elements.filter((e) => e.face === 'front')) parts.push(elementToSvg(e, p, mapper));
  return parts.join('\n');
}

/** 导出整张展开图（打印稿，mm 单位） */
export function buildFullDielineSvg(state: StudioState, model: DielineModel, p: Palette, annotations: boolean): string {
  const body: string[] = [`<rect x="0" y="0" width="${r(model.sheetW)}" height="${r(model.sheetH)}" fill="#ffffff"/>`];

  // 刀线
  for (const c of model.cuts) {
    body.push(
      `<path d="${pointsToPathD(c.points)}" fill="none" stroke="${CUT_COLOR}" stroke-width="0.4" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  }
  // 折线
  for (const l of model.lines) body.push(lineSegSvg({ x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, kind: 'crease' }, 0.32));

  // 正面内容（窗/产品/正面排版）
  body.push(frontContentSvg(state, model, p));

  // 其余面元素
  for (const face of model.faces) {
    if (face.id === 'front') continue;
    const mapper: FaceMapper = { pt: (lx, ly) => [face.rect.x + lx, face.rect.y + ly] };
    for (const e of state.elements.filter((e) => e.face === face.id)) body.push(elementToSvg(e, p, mapper));
  }

  if (annotations) {
    // 面名标签（白色描边 halo）
    for (const f of model.faces) {
      if (!f.main) continue;
      const tx = f.rect.x + 2.5;
      const ty = f.rect.y + 6;
      body.push(
        `<text x="${r(tx)}" y="${r(ty)}" font-family="Arial,'Microsoft YaHei',sans-serif" font-size="4.2" font-weight="700" fill="#374151" stroke="#ffffff" stroke-width="1.4" paint-order="stroke">${FACE_NAMES[f.id]} ${r(f.rect.w)}×${r(f.rect.h)}${f.orderLabel ? ` · 折${f.orderLabel}` : ''}</text>`,
      );
    }
    // 折叠顺序徽标（仅主折线，避开防尘襟密集线）
    const badged = new Set<string>();
    for (const l of model.lines) {
      const key = `${l.step}-${Math.round((l.x1 + l.x2) / 2)}`;
      if (!l.step || l.id.includes('dust') || badged.has(key)) continue;
      badged.add(key);
      const cx = (l.x1 + l.x2) / 2;
      const cy = (l.y1 + l.y2) / 2;
      body.push(
        `<circle cx="${r(cx)}" cy="${r(cy)}" r="3.4" fill="${CREASE_COLOR}"/>`,
        `<text x="${r(cx)}" y="${r(cy + 1.3)}" text-anchor="middle" font-family="Arial" font-size="4" font-weight="700" fill="#ffffff">${l.step}</text>`,
      );
    }
    // 图例
    body.push(
      `<g transform="translate(${r(model.sheetW - 78)} ${r(model.sheetH - 16)})">
        <line x1="0" y1="0" x2="10" y2="0" stroke="${CUT_COLOR}" stroke-width="0.5"/>
        <text x="13" y="1.6" font-family="Arial,'Microsoft YaHei',sans-serif" font-size="3.6" fill="#374151">刀线 CUT</text>
        <line x1="34" y1="0" x2="46" y2="0" stroke="${CREASE_COLOR}" stroke-width="0.4" stroke-dasharray="2 1.2"/>
        <text x="49" y="1.6" font-family="Arial,'Microsoft YaHei',sans-serif" font-size="3.6" fill="#374151">折线 CREASE</text>
      </g>`,
    );
  }

  return svgDoc(body.join('\n'), model.sheetW, model.sheetH, { mm: true, title: 'box dieline layout' });
}

/** 导出单个面的排版稿（按面裁切，含该面边界刀线/折线） */
export function buildFaceSvg(state: StudioState, model: DielineModel, p: Palette, faceId: (typeof MAIN_FACES)[number]): string {
  const face = getFace(model, faceId);
  const pad = 8;
  const vx = face.rect.x - pad;
  const vy = face.rect.y - pad;
  const vw = face.rect.w + pad * 2;
  const vh = face.rect.h + pad * 2;
  const body: string[] = [`<rect x="${r(vx)}" y="${r(vy)}" width="${r(vw)}" height="${r(vh)}" fill="#ffffff"/>`];

  // 该面四条边附近的刀线/折线片段
  const segs = allEdgeSegs(model);
  const edges: Array<{ axis: 'h' | 'v'; at: number; a: number; b: number }> = [
    { axis: 'h', at: face.rect.y, a: face.rect.x, b: face.rect.x + face.rect.w },
    { axis: 'h', at: face.rect.y + face.rect.h, a: face.rect.x, b: face.rect.x + face.rect.w },
    { axis: 'v', at: face.rect.x, a: face.rect.y, b: face.rect.y + face.rect.h },
    { axis: 'v', at: face.rect.x + face.rect.w, a: face.rect.y, b: face.rect.y + face.rect.h },
  ];
  for (const e of edges) {
    for (const s of segs) {
      if (e.axis === 'h') {
        if (Math.abs(s.y1 - s.y2) > 0.8) continue;
        const sy = (s.y1 + s.y2) / 2;
        if (Math.abs(sy - e.at) > 1.2) continue;
        const sa = Math.min(s.x1, s.x2);
        const sb = Math.max(s.x1, s.x2);
        const oa = Math.max(sa, e.a);
        const ob = Math.min(sb, e.b);
        if (ob - oa < 0.5) continue;
        body.push(lineSegSvg({ ...s, x1: oa, x2: ob, y1: e.at, y2: e.at }, 0.4));
      } else {
        if (Math.abs(s.x1 - s.x2) > 0.8) continue;
        const sx = (s.x1 + s.x2) / 2;
        if (Math.abs(sx - e.at) > 1.2) continue;
        const sa = Math.min(s.y1, s.y2);
        const sb = Math.max(s.y1, s.y2);
        const oa = Math.max(sa, e.a);
        const ob = Math.min(sb, e.b);
        if (ob - oa < 0.5) continue;
        body.push(lineSegSvg({ ...s, x1: e.at, x2: e.at, y1: oa, y2: ob }, 0.4));
      }
    }
  }

  if (faceId === 'front') body.push(frontContentSvg(state, model, p));
  const mapper: FaceMapper = { pt: (lx, ly) => [face.rect.x + lx, face.rect.y + ly] };
  for (const e of state.elements.filter((e) => e.face === faceId)) body.push(elementToSvg(e, p, mapper));

  // 面稿标题
  body.push(
    `<text x="${r(face.rect.x)}" y="${r(face.rect.y - pad + 5)}" font-family="Arial,'Microsoft YaHei',sans-serif" font-size="5" font-weight="800" fill="#111827">${FACE_NAMES[faceId]} ${faceId.toUpperCase()} · ${r(face.rect.w)} × ${r(face.rect.h)} mm</text>`,
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r(vx)} ${r(vy)} ${r(vw)} ${r(vh)}" width="${r(vw)}mm" height="${r(vh)}mm"><rect x="${r(vx)}" y="${r(vy)}" width="${r(vw)}" height="${r(vh)}" fill="#ffffff"/>${body.slice(1).join('\n')}</svg>`;
}

/** SVG 字符串 -> PNG Blob */
export async function svgToPngBlob(svg: string, scale = 2): Promise<Blob> {
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('SVG 光栅化失败'));
    img.src = url;
  });
  const w = img.naturalWidth || 800;
  const h = img.naturalHeight || 600;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png'));
}

export async function exportPreviewPng(state: StudioState, p: Palette, mode: 'front' | 'three'): Promise<void> {
  const svg = buildPreviewSvg(state, p, mode);
  const blob = await svgToPngBlob(svg, 2);
  downloadBlob(blob, `preview-${mode}.png`);
}

/** 构建打样 ZIP（不触发下载），返回 blob 与条目清单 */
export async function buildProofZip(state: StudioState, model: DielineModel, p: Palette): Promise<{ blob: Blob; entries: string[] }> {
  const zip = new JSZip();
  const root = zip.folder('box-dieline-proof')!;
  root.file('00-dieline-full-clean.svg', buildFullDielineSvg(state, model, p, false));
  root.file('00-dieline-full-annotated.svg', buildFullDielineSvg(state, model, p, true));

  const facesDir = root.folder('faces')!;
  const order: Array<(typeof MAIN_FACES)[number]> = ['front', 'left', 'right', 'back', 'top', 'bottom'];
  order.forEach((id, i) => {
    facesDir.file(`0${i + 1}-${id}.svg`, buildFaceSvg(state, model, p, id));
  });

  const prevDir = root.folder('preview')!;
  prevDir.file('preview-front.svg', buildPreviewSvg(state, p, 'front'));
  prevDir.file('preview-three.svg', buildPreviewSvg(state, p, 'three'));
  try {
    const png = await svgToPngBlob(buildPreviewSvg(state, p, 'front'), 2);
    prevDir.file('preview-front@2x.png', png);
    const png3 = await svgToPngBlob(buildPreviewSvg(state, p, 'three'), 2);
    prevDir.file('preview-three@2x.png', png3);
  } catch {
    /* PNG 可选 */
  }

  const manifest = {
    project: '包装盒型展开与产品入盒陈列排版稿',
    exportedAt: new Date().toISOString(),
    units: 'mm',
    box: state.dims,
    palette: { id: p.id, name: p.name, paper: p.paper, brand: p.brand },
    window: state.window,
    product: state.product,
    elements: state.elements.map((e) => ({ face: e.face, kind: e.kind, text: e.text, x: e.lx, y: e.ly, w: e.w, h: e.h, sizeMM: e.size, rotate: e.rotate })),
    dieline: { imported: model.imported, source: model.sourceName ?? 'parametric-standard-tuck', sheetW: model.sheetW, sheetH: model.sheetH },
    foldOrder: model.foldGroups.map((g) => ({ step: g.step, title: g.title, desc: g.desc })),
    notes: '红色实线为刀线(CUT)，蓝色虚线为折线(CREASE)；各面 SVG 可直接导入 Illustrator/CorelDRAW 打样。',
  };
  root.file('layout-manifest.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const entries = Object.keys(zip.files).filter((k) => !zip.files[k].dir);
  return { blob, entries };
}

/** 导出完整打样 ZIP：总图 SVG（干净+标注）、六面分稿 SVG、双视图预览 SVG/PNG、清单 JSON */
export async function exportProofZip(state: StudioState, model: DielineModel, p: Palette): Promise<void> {
  const { blob } = await buildProofZip(state, model, p);
  downloadBlob(blob, 'box-dieline-proof.zip');
}

function r(n: number): number {
  return Math.round(n * 100) / 100;
}
