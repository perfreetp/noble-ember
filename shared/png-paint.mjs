/**
 * 极简零依赖 PNG 绘制器（RGBA 光栅 + zlib + CRC32）。
 * 仅用于生成 PWA 图标和服务端种子数据里的“现场照片”占位图，
 * 业务照片在客户端走 Canvas 压缩为 <200KB JPEG，不经过这里。
 */
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** 将 RGBA Buffer 编码为 PNG Buffer */
export function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export class Canvas {
  constructor(width, height) {
    this.w = width;
    this.h = height;
    this.buf = Buffer.alloc(width * height * 4); // 全透明
  }

  setPixel(x, y, [r, g, b, a = 255]) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    if (a === 255) {
      this.buf[i] = r; this.buf[i + 1] = g; this.buf[i + 2] = b; this.buf[i + 3] = 255;
    } else {
      const sa = a / 255;
      this.buf[i] = Math.round(r * sa + this.buf[i] * (1 - sa));
      this.buf[i + 1] = Math.round(g * sa + this.buf[i + 1] * (1 - sa));
      this.buf[i + 2] = Math.round(b * sa + this.buf[i + 2] * (1 - sa));
      this.buf[i + 3] = Math.max(this.buf[i + 3], a);
    }
  }

  fillRect(x0, y0, x1, y1, color) {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, Math.ceil(y1)); y++)
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.w, Math.ceil(x1)); x++)
        this.setPixel(x, y, color);
  }

  gradientV(x0, y0, x1, y1, top, bottom) {
    const h = Math.max(1, y1 - y0);
    for (let y = y0; y < y1; y++) {
      const t = Math.min(1, Math.max(0, (y - y0) / h));
      const c = [
        Math.round(top[0] + (bottom[0] - top[0]) * t),
        Math.round(top[1] + (bottom[1] - top[1]) * t),
        Math.round(top[2] + (bottom[2] - top[2]) * t),
        255,
      ];
      for (let x = x0; x < x1; x++) this.setPixel(x, y, c);
    }
  }

  fillCircle(cx, cy, r, color) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r) this.setPixel(x, y, color);
        else if (d <= r + 1) this.setPixel(x, y, [...color.slice(0, 3), Math.round(color[3] ?? 255) * (1 - (d - r))]);
      }
  }

  /** 多边形填充（扫描线 + 点内判定，适合图标这种小画布） */
  fillPolygon(points, color) {
    const ys = points.map((p) => p[1]);
    const minY = Math.max(0, Math.floor(Math.min(...ys)));
    const maxY = Math.min(this.h - 1, Math.ceil(Math.max(...ys)));
    for (let y = minY; y <= maxY; y++) {
      const sy = y + 0.5;
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
          xs.push(x1 + ((sy - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.max(0, Math.floor(xs[i])); x <= Math.min(this.w - 1, Math.ceil(xs[i + 1])); x++) {
          this.setPixel(x, y, color);
        }
      }
    }
  }

  /** 粗线段（圆头） */
  thickLine(x0, y0, x1, y1, width, color) {
    const r = width / 2;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - r));
    const maxX = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1) + r));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - r));
    const maxY = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1) + r));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        let t = ((px - x0) * dx + (py - y0) * dy) / len2;
        t = Math.min(1, Math.max(0, t));
        const d = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
        if (d <= r) this.setPixel(x, y, color);
      }
    }
  }

  toPNG() {
    return encodePNG(this.w, this.h, this.buf);
  }
}

/** 绘制应用图标：深蓝底 + 绿色盾牌 + 白色对勾（size 为边长） */
export function renderIcon(size) {
  const c = new Canvas(size, size);
  const s = size / 512;
  c.gradientV(0, 0, size, size, [10, 28, 46], [18, 58, 74]);
  // 盾牌
  const shield = [
    [256 * s, 92 * s],
    [398 * s, 140 * s],
    [398 * s, 268 * s],
    [398 * s, 300 * s],
    [330 * s, 380 * s],
    [256 * s, 424 * s],
    [182 * s, 380 * s],
    [114 * s, 300 * s],
    [114 * s, 268 * s],
    [114 * s, 140 * s],
  ];
  c.fillPolygon(shield, [13, 148, 110, 255]);
  // 盾牌高光边
  c.thickLine(256 * s, 104 * s, 386 * s, 148 * s, 10 * s, [52, 211, 153, 255]);
  // 对勾
  c.thickLine(178 * s, 262 * s, 236 * s, 320 * s, 36 * s, [255, 255, 255, 255]);
  c.thickLine(236 * s, 320 * s, 344 * s, 206 * s, 36 * s, [255, 255, 255, 255]);
  return c.toPNG();
}

/**
 * 绘制“现场照片”风格的种子图（黄昏营区：天空、围墙、岗亭、灯光）。
 * kind: 0=东门哨位 1=北围墙 2=弹药库，仅用于服务端冲突演示的对方照片。
 */
export function renderScenePhoto(kind = 0, w = 360, h = 270) {
  const c = new Canvas(w, h);
  const palettes = [
    { skyTop: [28, 42, 74], skyBottom: [96, 118, 158], ground: [26, 34, 44], wall: [74, 86, 102], lamp: [255, 196, 92] },
    { skyTop: [22, 38, 66], skyBottom: [70, 96, 138], ground: [22, 30, 40], wall: [66, 78, 94], lamp: [255, 176, 80] },
    { skyTop: [34, 30, 58], skyBottom: [120, 92, 120], ground: [30, 28, 38], wall: [84, 78, 92], lamp: [255, 210, 120] },
  ];
  const p = palettes[kind % palettes.length];
  c.gradientV(0, 0, w, h * 0.62, p.skyTop, p.skyBottom);
  // 月亮
  c.fillCircle(w * (0.78 - kind * 0.12), h * 0.2, 16, [236, 240, 248, 235]);
  // 远处楼体剪影
  c.fillRect(w * 0.05, h * 0.34, w * 0.22, h * 0.6, [18, 26, 40, 255]);
  c.fillRect(w * 0.82, h * 0.3, w * 0.97, h * 0.6, [18, 26, 40, 255]);
  // 地面
  c.fillRect(0, h * 0.62, w, h, p.ground);
  // 围墙主体 + 垛口
  const wallY = h * 0.52;
  c.fillRect(0, wallY, w, h * 0.72, p.wall);
  for (let x = 0; x < w; x += 26) c.fillRect(x, wallY - 10, x + 14, wallY + 2, p.wall);
  c.fillRect(0, wallY + h * 0.18, w, wallY + h * 0.2, [0, 0, 0, 40]);
  if (kind === 0) {
    // 东门岗亭 + 大门
    c.fillRect(w * 0.4, h * 0.36, w * 0.6, h * 0.72, [52, 62, 78, 255]);
    c.fillRect(w * 0.44, h * 0.42, w * 0.56, h * 0.5, [20, 28, 42, 255]);
    c.fillRect(w * 0.47, h * 0.46, w * 0.53, h * 0.62, [120, 140, 160, 255]);
    for (let x = w * 0.48; x < w * 0.53; x += 8) c.fillRect(x, h * 0.46, x + 2, h * 0.62, [30, 40, 56, 255]);
    c.fillCircle(w * 0.5, h * 0.34, 7, p.lamp);
    c.fillCircle(w * 0.5, h * 0.34, 14, [...p.lamp.slice(0, 3), 60]);
  } else if (kind === 1) {
    // 角楼
    c.fillRect(w * 0.36, h * 0.3, w * 0.64, h * 0.6, [60, 72, 88, 255]);
    c.fillPolygon([[w * 0.33, h * 0.32], [w * 0.5, h * 0.2], [w * 0.67, h * 0.32]], [46, 56, 72, 255]);
    c.fillRect(w * 0.47, h * 0.4, w * 0.53, h * 0.52, [16, 24, 38, 255]);
    c.fillCircle(w * 0.5, h * 0.46, 5, p.lamp);
  } else {
    // 弹药库库房
    c.fillRect(w * 0.28, h * 0.42, w * 0.72, h * 0.7, [70, 66, 80, 255]);
    c.fillPolygon([[w * 0.25, h * 0.44], [w * 0.5, h * 0.32], [w * 0.75, h * 0.44]], [52, 48, 62, 255]);
    c.fillRect(w * 0.44, h * 0.52, w * 0.56, h * 0.7, [30, 28, 40, 255]);
    c.fillCircle(w * 0.34, h * 0.4, 6, p.lamp);
    c.fillCircle(w * 0.66, h * 0.4, 6, p.lamp);
  }
  // 路面透视线
  c.thickLine(w * 0.5, h * 0.72, w * 0.12, h, 3, [90, 100, 116, 120]);
  c.thickLine(w * 0.5, h * 0.72, w * 0.88, h, 3, [90, 100, 116, 120]);
  // 暗角
  for (let i = 0; i < 26; i++) {
    const a = Math.round(70 * (i / 26));
    c.fillRect(0, i, w, i + 1, [0, 0, 0, a]);
    c.fillRect(0, h - 1 - i, w, h - i, [0, 0, 0, a]);
  }
  return c.toPNG();
}
