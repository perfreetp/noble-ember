// 厂家网面图案程序化生成：图案配色、斑块尺度、遮光率（网孔开孔）随产品带入。
// 输出 Canvas（浏览器），由 three.js 包成 CanvasTexture；目录卡片也用它生成色卡。
import type { NetProduct } from './types';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 生成一张可平铺的网面图案画布。
 * 画布边长对应 product.moduleM 米（拼幅模数），纹理 Repeat 时拼缝每模数一条。
 */
export function makePatternCanvas(product: NetProduct, size = 512): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = mulberry32(hashSeed(product.id + product.patternKey));
  const M = size;

  // 1) 底色（产品基色）
  ctx.fillStyle = product.baseColor;
  ctx.fillRect(0, 0, M, M);

  // 2) 迷彩斑块：尺度由 patchScaleM 决定（相对模数）
  const scalePx = (product.patchScaleM / product.moduleM) * M;
  const blobCount = Math.round(26 + (1 - product.shadeRate) * 30);
  for (let b = 0; b < blobCount; b++) {
    const color = product.palette[Math.floor(rnd() * product.palette.length)];
    const cx = rnd() * M;
    const cy = rnd() * M;
    const r = scalePx * (0.35 + rnd() * 0.85);
    const pts = 9 + Math.floor(rnd() * 6);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.82 + rnd() * 0.18;
    ctx.beginPath();
    for (let p = 0; p <= pts; p++) {
      const ang = (p / pts) * Math.PI * 2;
      const rr = r * (0.62 + rnd() * 0.5);
      const x = cx + Math.cos(ang) * rr;
      const y = cy + Math.sin(ang) * rr * (0.7 + rnd() * 0.5);
      // 平铺：在四个周期性位置各画一次，保证跨边连续
      for (const [ox, oy] of [[0, 0], [M, 0], [-M, 0], [0, M], [0, -M]]) {
        if (p === 0) ctx.moveTo(x + ox, y + oy);
        else ctx.lineTo(x + ox, y + oy);
      }
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 3) 织物经纬纹理（细线）
  ctx.lineWidth = 1;
  for (let i = 0; i < M; i += 4) {
    ctx.strokeStyle = i % 8 === 0 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.moveTo(0, i + 0.5);
    ctx.lineTo(M, i + 0.5);
    ctx.stroke();
    ctx.strokeStyle = i % 8 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.moveTo(i + 0.5, 0);
    ctx.lineTo(i + 0.5, M);
    ctx.stroke();
  }

  // 4) 拼幅模数拼缝（边缘深色缝线 + 针脚）
  ctx.strokeStyle = 'rgba(20,26,14,0.85)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, M - 4, M - 4);
  ctx.strokeStyle = 'rgba(210,220,180,0.5)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([10, 8]);
  ctx.strokeRect(8, 8, M - 16, M - 16);
  ctx.setLineDash([]);

  // 5) 网孔开孔：按遮光率反推开孔面积，在规则网 lattice 上挖透明孔
  const img = ctx.getImageData(0, 0, M, M);
  const data = img.data;
  const openRatio = Math.max(0.03, Math.min(0.4, (1 - product.shadeRate) * 1.7));
  const pitch = 7;
  const holeR = pitch * Math.sqrt(openRatio / Math.PI);
  for (let y = 0; y < M; y += pitch) {
    for (let x = 0; x < M; x += pitch) {
      const hx = x + pitch / 2 + ((y / pitch) % 2) * (pitch / 2);
      const hy = y + pitch / 2;
      const jitter = 0.85 + rnd() * 0.3;
      const r = holeR * jitter;
      const x0 = Math.max(0, Math.floor(hx - r - 1));
      const x1 = Math.min(M - 1, Math.ceil(hx + r + 1));
      const y0 = Math.max(0, Math.floor(hy - r - 1));
      const y1 = Math.min(M - 1, Math.ceil(hy + r + 1));
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const d = Math.hypot(xx - hx, yy - hy);
          if (d <= r) {
            const a = d > r - 0.8 ? 90 : 0; // 孔边半透明抗锯齿
            const idx = (yy * M + xx) * 4 + 3;
            data[idx] = a;
          }
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  return canvas;
}

/** 目录卡片用的小色卡 dataURL */
export function patternDataUrl(product: NetProduct, size = 160): string {
  return makePatternCanvas(product, size).toDataURL('image/png');
}
