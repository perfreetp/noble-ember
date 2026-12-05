// 生成现地勘察照片 PNG（无外部素材）：依据 site-data 中各照片的方位/光照与
// 植被清单，用 2D 画家合成器绘制带透视层次的现场照片（天空/山脊/坡面/冠丛/灌丛）。
// 照片元数据（方位、机位高、光照）由 src/core/site-data.ts 单一来源维护，
// 应用内三维相机可切到同一拍摄方位进行对照。
// 运行：npm run gen-assets
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHOTOS, VEGETATION } from '../src/core/site-data';
import type { PhotoRecord, VegFeature } from '../src/core/types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'photos');
const W = 1024;
const H = 640;
const D2R = Math.PI / 180;

// ---------------- PNG 编码 ----------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function encodePNG(rgba: Uint8ClampedArray): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const stride = W * 4;
  const raw = Buffer.alloc(H * (stride + 1));
  for (let y = 0; y < H; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 7 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

// ---------------- 工具 ----------------
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
type RGB = [number, number, number];

class Frame {
  buf = new Uint8ClampedArray(W * H * 4);
  constructor() { for (let i = 0; i < W * H; i++) this.buf[i * 4 + 3] = 255; }
  px(x: number, y: number, r: number, g: number, b: number, a = 255) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const k = (y * W + x) * 4;
    if (a >= 255) { this.buf[k] = r; this.buf[k + 1] = g; this.buf[k + 2] = b; }
    else {
      const ia = a / 255;
      this.buf[k] = this.buf[k] * (1 - ia) + r * ia;
      this.buf[k + 1] = this.buf[k + 1] * (1 - ia) + g * ia;
      this.buf[k + 2] = this.buf[k + 2] * (1 - ia) + b * ia;
    }
    this.buf[k + 3] = 255;
  }
  vGradient(y0: number, y1: number, c0: RGB, c1: RGB) {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
      const t = (y - y0) / (y1 - y0 || 1);
      const r = c0[0] + (c1[0] - c0[0]) * t;
      const g = c0[1] + (c1[1] - c0[1]) * t;
      const b = c0[2] + (c1[2] - c0[2]) * t;
      for (let x = 0; x < W; x++) this.px(x, y, r, g, b);
    }
  }
  poly(pts: { x: number; y: number }[], color: RGB, alpha = 255) {
    if (pts.length < 3) return;
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    if (maxY < 0 || minY >= H) return;
    const yA = Math.max(0, Math.floor(minY));
    const yB = Math.min(H - 1, Math.ceil(maxY));
    for (let y = yA; y <= yB; y++) {
      const yy = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a.y <= yy && b.y > yy) || (b.y <= yy && a.y > yy)) xs.push(a.x + ((yy - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.max(0, Math.ceil(xs[i])); x <= Math.min(W - 1, Math.floor(xs[i + 1])); x++) this.px(x, y, color[0], color[1], color[2], alpha);
      }
    }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, color: RGB, alpha = 255) {
    if (rx < 0.7 || ry < 0.7) return;
    const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(W - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(H - 1, Math.ceil(cy + ry));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
      if (d <= 1) this.px(x, y, color[0], color[1], color[2], alpha);
    }
  }
  circle(cx: number, cy: number, r: number, color: RGB, alpha = 255) { this.ellipse(cx, cy, r, r, color, alpha); }
  line(x0: number, y0: number, x1: number, y1: number, color: RGB, w = 1, alpha = 255) {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.circle(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w / 2 + 0.4, color, alpha);
    }
  }
  finish(rnd: () => number) {
    for (let i = 0; i < W * H; i++) {
      const n = (rnd() - 0.5) * 15;
      const k = i * 4;
      this.buf[k] = clamp(this.buf[k] + n, 0, 255);
      this.buf[k + 1] = clamp(this.buf[k + 1] + n, 0, 255);
      this.buf[k + 2] = clamp(this.buf[k + 2] + n, 0, 255);
    }
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const d = Math.hypot((x - W / 2) / W, (y - H / 2) / H);
      const v = clamp(1 - d * 0.5, 0.74, 1);
      for (let dy = 0; dy < 2 && y + dy < H; dy++) for (let dx = 0; dx < 2 && x + dx < W; dx++) {
        const k = ((y + dy) * W + x + dx) * 4;
        this.buf[k] = clamp(this.buf[k] * v * 1.03 + 3, 0, 255);
        this.buf[k + 1] = clamp(this.buf[k + 1] * v * 1.01 + 2, 0, 255);
        this.buf[k + 2] = clamp(this.buf[k + 2] * v * 0.96, 0, 255);
      }
    }
  }
}

// ---------------- 构图配置 ----------------
interface ClusterSpec { id: string; x: number; base: number; scale: number; shade?: number; }
interface Layout { horizon: number; clusters: ClusterSpec[]; bands: number; slopeBand?: boolean; }

const LAYOUTS: Record<string, Layout> = {
  'PH-01': { horizon: 296, bands: 16, clusters: [
    { id: 'T-02', x: 610, base: 545, scale: 96 },
    { id: 'SH-12', x: 235, base: 505, scale: 66 },
    { id: 'GR-02', x: 110, base: 610, scale: 96 },
    { id: 'SH-06', x: 905, base: 600, scale: 105, shade: 0.62 },
  ] },
  'PH-02': { horizon: 282, bands: 14, clusters: [
    { id: 'T-05', x: 505, base: 575, scale: 108 },
    { id: 'SH-05', x: 290, base: 478, scale: 60 },
    { id: 'SH-05', x: 735, base: 482, scale: 56 },
    { id: 'SH-06', x: 105, base: 512, scale: 62 },
    { id: 'T-01', x: 900, base: 470, scale: 52 },
  ] },
  'PH-03': { horizon: 300, bands: 12, clusters: [
    { id: 'T-04', x: 885, base: 438, scale: 48 },
    { id: 'SH-07', x: 566, base: 512, scale: 98 },
    { id: 'SH-04', x: 772, base: 478, scale: 54 },
    { id: 'SH-01', x: 175, base: 528, scale: 72 },
    { id: 'SH-10', x: 80, base: 628, scale: 118, shade: 0.6 },
    { id: 'GR-01', x: 940, base: 620, scale: 110, shade: 0.7 },
  ] },
  'PH-04': { horizon: 294, bands: 15, clusters: [
    { id: 'T-07', x: 370, base: 552, scale: 100 },
    { id: 'SH-04', x: 690, base: 486, scale: 60 },
    { id: 'SH-11', x: 885, base: 528, scale: 68 },
    { id: 'SH-08', x: 150, base: 560, scale: 70 },
  ] },
  'PH-05': { horizon: 268, bands: 22, slopeBand: true, clusters: [
    { id: 'T-03', x: 825, base: 478, scale: 80 },
    { id: 'T-08', x: 118, base: 428, scale: 42 },
    { id: 'SH-08', x: 560, base: 528, scale: 54 },
    { id: 'SH-09', x: 245, base: 548, scale: 52 },
    { id: 'T-09', x: 960, base: 560, scale: 70, shade: 0.8 },
  ] },
  'PH-06': { horizon: 246, bands: 26, clusters: [
    { id: 'T-01', x: 175, base: 478, scale: 62 },
    { id: 'T-05', x: 425, base: 438, scale: 46 },
    { id: 'SH-07', x: 600, base: 478, scale: 42 },
    { id: 'T-03', x: 875, base: 458, scale: 50 },
    { id: 'T-04', x: 955, base: 392, scale: 36 },
    { id: 'SH-05', x: 512, base: 505, scale: 32 },
    { id: 'SH-01', x: 345, base: 522, scale: 36 },
    { id: 'SH-06', x: 70, base: 540, scale: 40 },
  ] },
};

function vegById(id: string): VegFeature {
  return VEGETATION.find((v) => v.id === id)!;
}

function drawSky(fr: Frame, ph: PhotoRecord, rnd: () => number) {
  fr.vGradient(0, H * 0.62, [116, 158, 205], [223, 228, 206]);
  // 太阳（按相对拍摄方位映射到画面）
  const rel = ((ph.sunAzDeg - ph.azDeg + 540) % 360) - 180;
  const sunX = W / 2 + Math.sin(rel * D2R) * W * 0.44;
  const sunY = 86 + (42 - ph.sunElDeg) * 1.4;
  for (let r = 130; r > 12; r -= 10) fr.circle(sunX, sunY, r, [255, 246, 220], Math.round(8 + (130 - r) * 0.22));
  fr.circle(sunX, sunY, 15, [255, 252, 240], 255);
  // 云
  for (let c = 0; c < 6; c++) {
    const cx = rnd() * W;
    const cy = 50 + rnd() * 150;
    const n = 4 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      fr.ellipse(cx + (rnd() - 0.5) * 150, cy + (rnd() - 0.5) * 26, 34 + rnd() * 60, 12 + rnd() * 16, [255, 255, 252], 34 + Math.round(rnd() * 30));
    }
  }
}

function drawRidges(fr: Frame, horizon: number, seed: number) {
  const rnd = mulberry(seed);
  const layers: [number, number, RGB, number][] = [
    [horizon - 26, 40, [176, 188, 178], 0.9],
    [horizon - 6, 34, [150, 166, 146], 1.0],
    [horizon + 16, 26, [122, 142, 112], 1.0],
  ];
  layers.forEach(([base, amp, color], li) => {
    const pts: { x: number; y: number }[] = [{ x: -30, y: H + 30 }];
    for (let x = -30; x <= W + 30; x += 30) {
      pts.push({ x, y: base - rnd() * amp - Math.sin(x * 0.008 + li * 2 + seed) * amp * 0.5 });
    }
    pts.push({ x: W + 30, y: H + 30 });
    fr.poly(pts, color);
  });
}

function drawGround(fr: Frame, horizon: number, rnd: () => number, slopeBand: boolean) {
  // 坡面底色渐变
  fr.vGradient(horizon - 10, H, [139, 156, 96], [86, 102, 58]);
  if (slopeBand) {
    fr.poly([{ x: -40, y: horizon + 40 }, { x: W + 40, y: horizon - 10 }, { x: W + 40, y: horizon + 60 }, { x: -40, y: horizon + 150 }], [168, 158, 110], 60);
    fr.poly([{ x: -40, y: horizon + 150 }, { x: W + 40, y: horizon + 70 }, { x: W + 40, y: horizon + 150 }, { x: -40, y: horizon + 260 }], [110, 128, 74], 70);
  }
  // 透视地表碎屑 / 草点
  for (let i = 0; i < 5200; i++) {
    const t = rnd();
    const y = horizon + t * (H - horizon);
    const x = rnd() * W;
    const depth = 0.4 + t * 1.8;
    const pick = rnd();
    const c: RGB = pick > 0.66 ? [96 + rnd() * 30, 116 + rnd() * 26, 60 + rnd() * 20]
      : pick > 0.33 ? [128 + rnd() * 26, 120 + rnd() * 22, 78 + rnd() * 18]
        : [70 + rnd() * 20, 88 + rnd() * 18, 48 + rnd() * 14];
    fr.circle(x, y, depth * (0.7 + rnd()), c, 150);
  }
  // 短草竖线
  for (let i = 0; i < 900; i++) {
    const t = rnd();
    const y = horizon + 20 + t * (H - horizon - 20);
    const x = rnd() * W;
    const h = 3 + t * 9;
    const c: RGB = rnd() > 0.5 ? [84, 108, 52] : [120, 132, 70];
    fr.line(x, y, x + (rnd() - 0.5) * 4, y - h, c, 1, 170);
  }
}

function drawCluster(fr: Frame, spec: ClusterSpec, ph: PhotoRecord) {
  const v = vegById(spec.id);
  const rnd = mulberry(hashStr(v.id + ':' + spec.x + ':' + spec.base + ':' + ph.id));
  const [br, bg, bb] = hexRgb(v.color);
  const shadeMul = spec.shade ?? 1;
  const lightSide = ((ph.sunAzDeg - ph.azDeg + 540) % 360) - 180 >= 0 ? 1 : -1;
  const px = spec.scale;

  if (v.kind === 'canopy-conifer') {
    // 针叶树：层叠三角 + 深绿团
    const trunkH = v.canopyBase * px * 0.9;
    fr.poly([{ x: spec.x - 5, y: spec.base }, { x: spec.x + 5, y: spec.base }, { x: spec.x + 3, y: spec.base - trunkH }, { x: spec.x - 3, y: spec.base - trunkH }], [86, 68, 44]);
    const topY = spec.base - v.height * px;
    const layersN = 7;
    for (let l = 0; l < layersN; l++) {
      const t = l / (layersN - 1);
      const cy = topY + t * (v.height - v.canopyBase) * px * 0.92 + v.canopyBase * px * 0.2;
      const halfW = v.rx * px * (0.35 + t * 0.85);
      const hh = (v.height - v.canopyBase) * px / layersN * 1.5;
      const lit = 0.7 + 0.35 * (lightSide * 0.5 + 0.5) + (rnd() - 0.5) * 0.12;
      const c: RGB = [clamp(br * lit * shadeMul, 0, 255), clamp(bg * lit * shadeMul, 0, 255), clamp(bb * lit * shadeMul, 0, 255)];
      fr.poly([{ x: spec.x, y: cy - hh }, { x: spec.x + halfW, y: cy + hh * 0.7 }, { x: spec.x - halfW, y: cy + hh * 0.7 }], c);
      for (let i = 0; i < 18; i++) {
        const bx = spec.x + (rnd() - 0.5) * halfW * 1.5;
        const by = cy + (rnd() - 0.35) * hh;
        fr.circle(bx, by, 3 + rnd() * 6, c, 220);
      }
    }
    return;
  }

  if (v.kind.startsWith('canopy')) {
    // 阔叶乔木：树干 + 椭圆冠内密集叶团
    const trunkTop = spec.base - (v.canopyBase + 0.3) * px;
    const tw = Math.max(4, 0.22 * px);
    fr.poly([{ x: spec.x - tw / 2, y: spec.base }, { x: spec.x + tw / 2, y: spec.base }, { x: spec.x + tw * 0.32, y: trunkTop }, { x: spec.x - tw * 0.32, y: trunkTop }], [92, 74, 48]);
    const crx = v.rx * px;
    const cry = (v.height - v.canopyBase) * 0.52 * px;
    const ccy = spec.base - (v.canopyBase + (v.height - v.canopyBase) * 0.52) * px;
    fr.ellipse(spec.x, ccy, crx, cry, [br * 0.55 * shadeMul, bg * 0.55 * shadeMul, bb * 0.55 * shadeMul], 255);
    const n = 170;
    for (let i = 0; i < n; i++) {
      const ang = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd());
      const bx = spec.x + Math.cos(ang) * rr * crx;
      const by = ccy + Math.sin(ang) * rr * cry;
      const sideLit = 0.5 + 0.5 * ((bx - spec.x) / crx * lightSide);
      const lit = clamp((0.62 + 0.5 * sideLit + (rnd() - 0.5) * 0.22) * shadeMul, 0.35, 1.35);
      const c: RGB = [clamp(br * lit + (rnd() - 0.5) * 16, 0, 255), clamp(bg * lit + (rnd() - 0.5) * 16, 0, 255), clamp(bb * lit + (rnd() - 0.5) * 12, 0, 255)];
      const rad = (0.16 + rnd() * 0.34) * Math.max(crx, cry) * 0.5;
      fr.circle(bx, by, rad, c, 235);
    }
    // 冠面高光碎点（偏向受光侧）
    for (let i = 0; i < 60; i++) {
      const ang = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * 0.8;
      let bx = spec.x + Math.cos(ang) * rr * crx;
      if (lightSide > 0) bx = spec.x + Math.abs(bx - spec.x) * (0.4 + rnd() * 0.6);
      else bx = spec.x - Math.abs(bx - spec.x) * (0.4 + rnd() * 0.6);
      const by = ccy + Math.sin(ang) * rr * cry - cry * 0.15;
      fr.circle(bx, by, 2 + rnd() * 5, [clamp(br * 1.25, 0, 255), clamp(bg * 1.22, 0, 255), clamp(bb * 1.1, 0, 255)], 120);
    }
    return;
  }

  // 灌木 / 高草：贴地椭圆冠丛
  const crx = v.rx * px;
  const cry = v.height * 0.62 * px;
  const ccy = spec.base - v.height * 0.42 * px;
  fr.ellipse(spec.x, ccy + cry * 0.25, crx * 1.05, cry * 0.9, [br * 0.5 * shadeMul, bg * 0.5 * shadeMul, bb * 0.5 * shadeMul], 255);
  const n = v.kind === 'grass' ? 70 : 130;
  for (let i = 0; i < n; i++) {
    const ang = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd());
    const bx = spec.x + Math.cos(ang) * rr * crx;
    const by = ccy + Math.sin(ang) * rr * cry;
    const sideLit = 0.5 + 0.5 * ((bx - spec.x) / crx * lightSide);
    const lit = clamp((0.6 + 0.55 * sideLit + (rnd() - 0.5) * 0.26) * shadeMul, 0.35, 1.4);
    const c: RGB = [clamp(br * lit + (rnd() - 0.5) * 18, 0, 255), clamp(bg * lit + (rnd() - 0.5) * 18, 0, 255), clamp(bb * lit + (rnd() - 0.5) * 14, 0, 255)];
    const rad = v.kind === 'grass'
      ? 1.6 + rnd() * 3.2
      : (0.1 + rnd() * 0.22) * Math.max(crx, cry) * 0.55 + 2;
    fr.circle(bx, by, rad, c, v.kind === 'grass' ? 200 : 238);
  }
  // 灌丛顶部受光轮廓点
  for (let i = 0; i < 40; i++) {
    const bx = spec.x + (rnd() - 0.5) * crx * 1.6;
    const by = ccy - cry * (0.5 + rnd() * 0.5);
    fr.circle(bx, by, 1.5 + rnd() * 3.5, [clamp(br * 1.3, 0, 255), clamp(bg * 1.28, 0, 255), clamp(bb * 1.15, 0, 255)], 150);
  }
}

function renderPhoto(ph: PhotoRecord): Buffer {
  const layout = LAYOUTS[ph.id];
  const rnd = mulberry(hashStr(ph.id + '-photo'));
  const fr = new Frame();

  drawSky(fr, ph, rnd);
  drawRidges(fr, layout.horizon, hashStr(ph.id));
  drawGround(fr, layout.horizon, rnd, layout.slopeBand);

  // 远景植被带（小尺度团簇）
  const bandRnd = mulberry(hashStr(ph.id + '-bands'));
  const bandIds = VEGETATION.filter((v) => !v.key).map((v) => v.id);
  for (let i = 0; i < layout.bands; i++) {
    const id = bandIds[Math.floor(bandRnd() * bandIds.length)];
    const x = bandRnd() * W;
    const base = layout.horizon + 34 + bandRnd() * 90;
    const scale = 12 + bandRnd() * 22;
    if (process.env.LOG_CLUSTERS) console.log(`BAND#${i} ${id} x=${x.toFixed(1)} base=${base.toFixed(1)} scale=${scale.toFixed(1)}`);
    drawCluster(fr, { id, x, base, scale, shade: 0.85 + bandRnd() * 0.2 }, ph);
  }

  // 主构图簇（按 base 深度排序：base 小（远）先画）
  const clusters = [...layout.clusters].sort((a, b) => a.base - b.base);
  for (const c of clusters) drawCluster(fr, c, ph);

  // 前景暗边压角（增加照片纵深感）
  fr.ellipse(-60, H + 40, 260, 150, [46, 58, 32], 200);
  fr.ellipse(W + 70, H + 60, 240, 140, [52, 64, 36], 190);

  fr.finish(rnd);
  return encodePNG(fr.buf);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const only = process.env.ONLY_PHOTO;
const onlyCluster = process.env.ONLY_CLUSTER;
const onlyBands = process.env.ONLY_BANDS;
for (const ph of PHOTOS) {
  if (only && ph.id !== only) continue;
  if (onlyCluster) {
    const orig = LAYOUTS[ph.id];
    LAYOUTS[ph.id] = { ...orig, bands: 0, clusters: orig.clusters.filter((c) => c.id === onlyCluster) };
  }
  if (onlyBands) {
    const orig = LAYOUTS[ph.id];
    LAYOUTS[ph.id] = { ...orig, clusters: [] };
  }
  const png = renderPhoto(ph);
  const file = path.join(OUT_DIR, path.basename(ph.file));
  fs.writeFileSync(file, png);
  console.log(`[photo] ${ph.id} az=${ph.azDeg}° -> ${path.relative(process.cwd(), file)} (${(png.length / 1024).toFixed(0)} KB)`);
}
console.log('photos generated ->', OUT_DIR);
