// 几何核心：向量、曲线要素采样、桩号/弧长、偏移、斜纹裁剪、接头光顺
// 坐标系：世界单位 = 米；y 轴向下（与 Konva 屏幕坐标一致），
// 角度 atan2(dy, dx) 为顺时针为正，与 Konva rotation 方向一致。

export const TAU = Math.PI * 2;
export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const round = (v, n = 2) => {
  const k = 10 ** n;
  return Math.round(v * k) / k;
};

export const P = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a) => {
  const l = Math.hypot(a.x, a.y) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const angleOf = (p) => Math.atan2(p.y, p.x);
// 方向角 θ 的单位切向量
export const tangentVec = (theta) => ({ x: Math.cos(theta), y: Math.sin(theta) });
// 法向量（θ + 90°，y 向下坐标系中指向顺时针侧）
export const normalVec = (theta) => ({ x: -Math.sin(theta), y: Math.cos(theta) });
export const rotateVec = (p, theta) => {
  const c = Math.cos(theta), s = Math.sin(theta);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
export const pointAlong = (p, theta, d) => add(p, mul(tangentVec(theta), d));

/* ---------------- 曲线要素采样 ---------------- */

// 直线：返回含两端的密集点
export function sampleLine(p0, p1, ds = 1) {
  const L = dist(p0, p1);
  const n = Math.max(1, Math.ceil(L / ds));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push({ x: lerp(p0.x, p1.x, t), y: lerp(p0.y, p1.y, t) });
  }
  return pts;
}

// 圆曲线：起点 p0、起点切线角 theta0、半径 R(>0)、转向 turn(+1 朝 θ 增大方向)、总转角 sweep(弧度,>0)
export function sampleArc(p0, theta0, R, turn, sweep, ds = 1) {
  const kappa = turn / R; // dθ/ds
  const L = Math.abs(sweep) * R;
  const n = Math.max(2, Math.ceil(L / ds));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const s = (L * i) / n;
    const th = theta0 + kappa * s;
    // 常曲率解析积分
    const x = p0.x + (Math.sin(th) - Math.sin(theta0)) / kappa;
    const y = p0.y + (Math.cos(theta0) - Math.cos(th)) / kappa;
    pts.push({ x, y });
  }
  return pts;
}

// 缓和曲线（回旋线）：曲率从 k0 线性变到 k1，长度 L，中点法积分
export function sampleClothoid(p0, theta0, k0, k1, L, ds = 0.5) {
  const thetaAt = (s) => theta0 + k0 * s + ((k1 - k0) * s * s) / (2 * L);
  const n = Math.max(2, Math.ceil(L / ds));
  const step = L / n;
  const pts = [{ ...p0 }];
  let p = { ...p0 };
  for (let i = 1; i <= n; i++) {
    const sMid = (i - 0.5) * step;
    const thMid = thetaAt(sMid);
    p = { x: p.x + Math.cos(thMid) * step, y: p.y + Math.sin(thMid) * step };
    pts.push({ ...p });
  }
  return pts;
}

// Catmull-Rom 样条过控制点（用于导入控制点）
export function catmullRom(ctrl, samplesPerSpan = 12) {
  if (ctrl.length < 2) return ctrl.map((p) => ({ ...p }));
  const pts = ctrl.map((p) => ({ x: p[0] ?? p.x, y: p[1] ?? p.y }));
  const out = [];
  const get = (i) => pts[clamp(i, 0, pts.length - 1)];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    for (let j = 0; j < samplesPerSpan; j++) {
      const t = j / samplesPerSpan;
      const t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
      });
    }
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}

/* ---------------- 线形（带桩号的密集折线） ---------------- */

// segs: [{ id, name, kind, points:[{x,y}...] }]，相邻段共享端点
export function createAlignment(segs) {
  const points = [];
  const cum = [];
  const segments = [];
  let station = 0;
  segs.forEach((seg, si) => {
    const src = seg.points;
    const startIndex = points.length;
    const first = si === 0 ? 0 : 1; // 跳过与上段重复的连接点
    for (let i = first; i < src.length; i++) {
      const p = src[i];
      if (points.length === 0) {
        cum.push(0);
      } else {
        cum.push(cum[cum.length - 1] + dist(points[points.length - 1], p));
      }
      points.push({ x: p.x, y: p.y });
    }
    const endIndex = points.length - 1;
    const s0 = station;
    const s1 = cum[endIndex];
    station = s1;
    segments.push({
      id: seg.id,
      name: seg.name,
      kind: seg.kind || 'segment',
      s0,
      s1,
      i0: startIndex,
      i1: endIndex
    });
  });
  return { points, cum, segments, total: cum[cum.length - 1] };
}

export function segmentAtStation(al, s) {
  return al.segments.find((g) => s >= g.s0 - 1e-6 && s <= g.s1 + 1e-6) || al.segments[al.segments.length - 1];
}

// 桩号 -> 位置 + 切线角（在密集折线上线性插值）
export function pointAtStation(al, s) {
  const ss = clamp(s, 0, al.total);
  const { cum, points } = al;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < ss) lo = mid + 1;
    else hi = mid;
  }
  const i1 = Math.max(1, lo);
  const i0 = i1 - 1;
  const segLen = cum[i1] - cum[i0] || 1;
  const t = clamp((ss - cum[i0]) / segLen, 0, 1);
  const p = { x: lerp(points[i0].x, points[i1].x, t), y: lerp(points[i0].y, points[i1].y, t) };
  const theta = angleOf(sub(points[i1], points[i0]));
  return { ...p, angle: theta };
}

export function tangentAtStation(al, s) {
  return pointAtStation(al, s).angle;
}

// 桩号 + 侧向偏移 -> 世界坐标（off 沿法线方向，正值为 theta+90° 侧）
export function offsetPointAt(al, s, off) {
  const q = pointAtStation(al, s);
  if (!off) return { x: q.x, y: q.y, angle: q.angle };
  const n = normalVec(q.angle);
  return { x: q.x + n.x * off, y: q.y + n.y * off, angle: q.angle };
}

// 等弧长桩号序列（含端点）
export function stationSamples(s0, s1, step = 1) {
  const a = Math.min(s0, s1), b = Math.max(s0, s1);
  const out = [];
  for (let s = a; s < b - 1e-9; s += step) out.push(round(s, 4));
  out.push(round(b, 4));
  return out;
}

// 一段桩号范围内、按偏移贴线的密集点（带 shift 平移）
export function lanePolyline(al, s0, s1, offset, step = 1, shift = { x: 0, y: 0 }) {
  return stationSamples(s0, s1, step).map((s) => {
    const q = offsetPointAt(al, s, offset);
    return { x: q.x + shift.x, y: q.y + shift.y, s, angle: q.angle };
  });
}

// 求世界点到线形的最近桩号（逐弦投影，足够精确）
export function nearestStation(al, p) {
  let best = { s: 0, d: Infinity, x: al.points[0].x, y: al.points[0].y, angle: 0 };
  const { points, cum } = al;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const ab = sub(b, a);
    const L2 = dot(ab, ab) || 1;
    const t = clamp(dot(sub(p, a), ab) / L2, 0, 1);
    const q = { x: a.x + ab.x * t, y: a.y + ab.y * t };
    const d = dist(p, q);
    if (d < best.d) {
      best = {
        d,
        s: cum[i] + (cum[i + 1] - cum[i]) * t,
        x: q.x,
        y: q.y,
        angle: angleOf(ab)
      };
    }
  }
  return best;
}

// 点相对某桩号处法线的有向侧距
export function lateralOffsetAt(al, s, p) {
  const q = pointAtStation(al, s);
  const n = normalVec(q.angle);
  return dot(sub(p, q), n);
}

/* ---------------- 桩号文本 ---------------- */

export function fmtStation(s) {
  const v = Math.max(0, s);
  const km = Math.floor(v / 1000);
  const m = v - km * 1000;
  return `K${km}+${m.toFixed(2).padStart(6, '0')}`;
}
export function fmtStationShort(s) {
  const v = Math.max(0, s);
  const km = Math.floor(v / 1000);
  const m = Math.round(v - km * 1000);
  return `K${km}+${String(m).padStart(3, '0')}`;
}
export function fmtRange(s0, s1) {
  return `${fmtStationShort(Math.min(s0, s1))} ~ ${fmtStationShort(Math.max(s0, s1))}`;
}
// 解析 "K1+234.5" 或纯数字（米）
export function parseStation(txt, fallback = 0) {
  if (typeof txt === 'number') return txt;
  const m = String(txt).replace(/[，,\s]/g, '').match(/K?(\d+)\+(\d+(?:\.\d+)?)/i);
  if (m) return Number(m[1]) * 1000 + Number(m[2]);
  const n = parseFloat(String(txt).replace(/[Kk]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

/* ---------------- 多边形 / 斜纹 ---------------- */

export function polygonBounds(poly) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) {
    const x = p.x ?? p[0], y = p.y ?? p[1];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    const ax = a.x ?? a[0], ay = a.y ?? a[1];
    const bx = b.x ?? b[0], by = b.y ?? b[1];
    const hit = (ay > p.y) !== (by > p.y) && p.x < ((bx - ax) * (p.y - ay)) / (by - ay || 1e-12) + ax;
    if (hit) inside = !inside;
  }
  return inside;
}

function segIntersectT(p1, p2, q1, q2) {
  const r = sub(p2, p1), s = sub(q2, q1);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const qp = sub(q1, p1);
  const t = cross(qp, s) / den;
  const u = cross(qp, r) / den;
  if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) return clamp(t, 0, 1);
  return null;
}

// 按角度 angleDeg（斜纹方向相对 +x）与间距 spacing（法线方向，米）生成裁剪到多边形内的斜线段
export function hatchSegments(poly, angleDeg, spacing) {
  const pts = poly.map((p) => ({ x: p.x ?? p[0], y: p.y ?? p[1] }));
  if (pts.length < 3 || !(spacing > 0)) return [];
  const a = angleDeg * D2R;
  const u = tangentVec(a);           // 斜纹方向
  const n = normalVec(a);            // 间距方向
  const proj = pts.map((p) => dot(p, n));
  const dMin = Math.min(...proj), dMax = Math.max(...proj);
  const segs = [];
  const startK = Math.floor(dMin / spacing) - 1;
  const endK = Math.ceil(dMax / spacing) + 1;
  for (let k = startK; k <= endK; k++) {
    const d = k * spacing;
    const base = mul(n, d); // 直线上一点（n 方向坐标 d）
    const ts = [];
    for (let i = 0; i < pts.length; i++) {
      const t = segIntersectT(
        add(base, mul(u, -1e5)), add(base, mul(u, 1e5)),
        pts[i], pts[(i + 1) % pts.length]
      );
      if (t !== null) {
        // 交点参数换算到 u 方向坐标
        const hit = add(add(base, mul(u, -1e5)), mul(sub(add(base, mul(u, 1e5)), add(base, mul(u, -1e5))), t));
        ts.push(dot(sub(hit, base), u));
      }
    }
    ts.sort((x, y) => x - y);
    // 去重（过顶点时可能产生重复交点）
    const uniq = [];
    for (const t of ts) {
      if (!uniq.some((v) => Math.abs(v - t) < 1e-6)) uniq.push(t);
    }
    for (let i = 0; i + 1 < uniq.length; i += 2) {
      const t1 = uniq[i], t2 = uniq[i + 1];
      if (t2 - t1 < 0.05) continue;
      segs.push({
        x1: base.x + u.x * t1, y1: base.y + u.y * t1,
        x2: base.x + u.x * t2, y2: base.y + u.y * t2
      });
    }
  }
  return segs;
}

/* ---------------- 矩形框选 / 几何相交 ---------------- */

export function rectFromPoints(a, b) {
  return {
    minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
    minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y)
  };
}
export function pointInRect(p, r) {
  return p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;
}
function segmentsIntersect(a, b, c, d) {
  const t1 = segIntersectT(a, b, c, d);
  return t1 !== null;
}
export function polylineHitsRect(pts, r) {
  const ps = pts.map((p) => ({ x: p.x ?? p[0], y: p.y ?? p[1] }));
  if (ps.some((p) => pointInRect(p, r))) return true;
  const corners = [
    { x: r.minX, y: r.minY }, { x: r.maxX, y: r.minY },
    { x: r.maxX, y: r.maxY }, { x: r.minX, y: r.maxY }
  ];
  for (let i = 0; i < ps.length - 1; i++) {
    for (let e = 0; e < 4; e++) {
      if (segmentsIntersect(ps[i], ps[i + 1], corners[e], corners[(e + 1) % 4])) return true;
    }
  }
  return false;
}
export function polygonHitsRect(poly, r) {
  const ps = poly.map((p) => ({ x: p.x ?? p[0], y: p.y ?? p[1] }));
  if (ps.some((p) => pointInRect(p, r))) return true;
  if (pointInPolygon({ x: r.minX, y: r.minY }, ps)) return true;
  const corners = [
    { x: r.minX, y: r.minY }, { x: r.maxX, y: r.minY },
    { x: r.maxX, y: r.maxY }, { x: r.minX, y: r.maxY }
  ];
  for (let i = 0; i < ps.length; i++) {
    for (let e = 0; e < 4; e++) {
      if (segmentsIntersect(ps[i], ps[(i + 1) % ps.length], corners[e], corners[(e + 1) % 4])) return true;
    }
  }
  return false;
}

/* ---------------- 接头光顺（贝塞尔过渡带） ---------------- */

// 给定相邻两段标线的端点、端切向与各自线宽，生成等宽/变宽过渡 Ribbon 多边形点
export function jointRibbon(pA, dirA, wA, pB, dirB, wB, samples = 14) {
  const gap = dist(pA, pB);
  const handle = clamp(gap * 0.45, 0.6, 8);
  const dA = norm(dirA), dB = norm(dirB);
  // A 端切向指向接头外（沿 A 行进方向），B 端切向也沿其行进方向；
  // 接头处 B 的行进方向是从 B 首点指向 B 内部，故 C2 沿 -dirB
  const c1 = add(pA, mul(dA, handle));
  const c2 = sub(pB, mul(dB, handle));
  const center = [];
  const widths = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const mt = 1 - t;
    const x = mt ** 3 * pA.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t ** 3 * pB.x;
    const y = mt ** 3 * pA.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t ** 3 * pB.y;
    // 贝塞尔导数求切向
    const dx = 3 * mt * mt * (c1.x - pA.x) + 6 * mt * t * (c2.x - c1.x) + 3 * t * t * (pB.x - c2.x);
    const dy = 3 * mt * mt * (c1.y - pA.y) + 6 * mt * t * (c2.y - c1.y) + 3 * t * t * (pB.y - c2.y);
    center.push({ x, y, ang: Math.atan2(dy, dx) });
    widths.push(lerp(wA, wB, t));
  }
  const left = [], right = [];
  center.forEach((c, i) => {
    const n = normalVec(c.ang);
    const hw = widths[i] / 2;
    left.push({ x: c.x + n.x * hw, y: c.y + n.y * hw });
    right.push({ x: c.x - n.x * hw, y: c.y - n.y * hw });
  });
  return [...left, ...right.reverse()];
}

// 普通二次/折线平滑（用于快照等）
export function smoothPathPoints(pts, samples = 8) {
  if (pts.length < 3) return pts;
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let j = 0; j < samples; j++) {
      const t = j / samples, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
      });
    }
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}
