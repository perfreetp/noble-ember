// 光度学：朝向向量、配光曲线插值、峰值光强标定、单点照度与眩光项
import type { Lamp, PhotometricCurve } from './types';
import { CURVES } from './catalog';
import { OCCLUDERS, type BoxSpec } from './geometry';

export interface Dir3 {
  x: number;
  y: number;
  z: number;
}

/**
 * 瞄准方向（单位向量）。
 * 约定：az 方位角，0 = +Z，顺时针朝 +X（从上方看）；
 * tilt 俯仰角，0 = 垂直向下(-Y)，90 = 水平。
 * d = (sin(tilt)sin(az), -cos(tilt), sin(tilt)cos(az))
 */
export function aimDirection(lamp: Pick<Lamp, 'aimAz' | 'aimTilt'>): Dir3 {
  const az = (lamp.aimAz * Math.PI) / 180;
  const tilt = (lamp.aimTilt * Math.PI) / 180;
  const st = Math.sin(tilt);
  return {
    x: st * Math.sin(az),
    y: -Math.cos(tilt),
    z: st * Math.cos(az)
  };
}

/** 配光曲线相对光强：thetaRad 为与光轴夹角，beamAngleDeg 为光束全角 */
export function curveRelative(curve: PhotometricCurve, thetaRad: number, beamAngleDeg: number): number {
  const half = Math.max(1, (beamAngleDeg * Math.PI) / 180) / 2;
  const u = Math.max(0, thetaRad) / half;
  const p = curve.profile;
  if (u <= p[0].u) return p[0].rel;
  for (let i = 1; i < p.length; i++) {
    if (u <= p[i].u) {
      const a = p[i - 1];
      const b = p[i];
      const span = b.u - a.u || 1;
      const t = (u - a.u) / span;
      return a.rel + (b.rel - a.rel) * t;
    }
  }
  return 0;
}

const peakCache = new Map<string, number>();

/**
 * 标定峰值光强 I_peak (cd)：使 2π∫ I(θ) sinθ dθ = 光通量 Φ = P·η。
 * I(θ) = I_peak · rel(θ)，曲线表最大 rel = 1。
 */
export function lampPeakCandela(lamp: Lamp): number {
  const key = `${lamp.curveId}|${lamp.beamAngle}|${lamp.powerW}|${lamp.efficacy}`;
  const cached = peakCache.get(key);
  if (cached !== undefined) return cached;
  const curve = CURVES[lamp.curveId];
  const flux = lamp.powerW * lamp.efficacy;
  const N = 180;
  const dTheta = Math.PI / N;
  let J = 0;
  for (let i = 0; i < N; i++) {
    const t0 = i * dTheta;
    const t1 = (i + 1) * dTheta;
    const f0 = curveRelative(curve, t0, lamp.beamAngle);
    const f1 = curveRelative(curve, t1, lamp.beamAngle);
    J += 0.5 * (f0 * Math.sin(t0) + f1 * Math.sin(t1)) * dTheta;
  }
  const iPeak = flux / (2 * Math.PI * Math.max(J, 1e-6));
  if (peakCache.size > 400) peakCache.clear();
  peakCache.set(key, iPeak);
  return iPeak;
}

/** 一盏灯的预计算光学上下文（仿真热循环复用，避免重复三角/标定） */
export interface LampOptics {
  lamp: Lamp;
  d: Dir3;
  iPeak: number;
  curve: PhotometricCurve;
}

export function buildOptics(lamp: Lamp): LampOptics {
  return { lamp, d: aimDirection(lamp), iPeak: lampPeakCandela(lamp), curve: CURVES[lamp.curveId] };
}

/** 灯在某方向（灯 -> 目标点单位向量 u）上的光强 cd */
export function intensityFromOptics(o: LampOptics, u: Dir3): number {
  const d = o.d;
  const cosTheta = Math.max(-1, Math.min(1, d.x * u.x + d.y * u.y + d.z * u.z));
  const theta = Math.acos(cosTheta);
  return o.iPeak * curveRelative(o.curve, theta, o.lamp.beamAngle);
}

/** 线段与 AABB 相交（标量 slab，无分配），t∈[0,1] */
export function segmentHitsBox(
  ox: number, oy: number, oz: number,
  ex: number, ey: number, ez: number,
  b: BoxSpec
): boolean {
  const dx = ex - ox, dy = ey - oy, dz = ez - oz;
  let tmin = 0;
  let tmax = 1;

  // X
  if (Math.abs(dx) < 1e-10) {
    if (ox < b.cx - b.hx || ox > b.cx + b.hx) return false;
  } else {
    let t1 = (b.cx - b.hx - ox) / dx;
    let t2 = (b.cx + b.hx - ox) / dx;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  // Y
  if (Math.abs(dy) < 1e-10) {
    if (oy < b.cy - b.hy || oy > b.cy + b.hy) return false;
  } else {
    let t1 = (b.cy - b.hy - oy) / dy;
    let t2 = (b.cy + b.hy - oy) / dy;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  // Z
  if (Math.abs(dz) < 1e-10) {
    if (oz < b.cz - b.hz || oz > b.cz + b.hz) return false;
  } else {
    let t1 = (b.cz - b.hz - oz) / dz;
    let t2 = (b.cz + b.hz - oz) / dz;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  return tmax >= 0 && tmin <= 1;
}

function pointInsideBox(x: number, y: number, z: number, b: BoxSpec, eps = 0.02): boolean {
  return (
    x >= b.cx - b.hx - eps && x <= b.cx + b.hx + eps &&
    y >= b.cy - b.hy - eps && y <= b.cy + b.hy + eps &&
    z >= b.cz - b.hz - eps && z <= b.cz + b.hz + eps
  );
}

/** 灯具 -> 地面点 的光路是否被桥墩/桥体遮挡（忽略包含灯具起点的盒体） */
export function opticsBlocked(o: LampOptics, px: number, pz: number): boolean {
  const l = o.lamp;
  for (let k = 0; k < OCCLUDERS.length; k++) {
    const b = OCCLUDERS[k];
    if (pointInsideBox(l.x, l.y, l.z, b)) continue;
    if (segmentHitsBox(l.x, l.y, l.z, px, 0, pz, b)) return true;
  }
  return false;
}

/** 地面点 P 处来自某灯的水平照度 lux（配光 + 距离平方 + 入射角 + 遮挡） */
export function illuminanceFromOptics(o: LampOptics, px: number, pz: number, withOcclusion = true): number {
  const l = o.lamp;
  const dx = px - l.x;
  const dy = -l.y;
  const dz = pz - l.z;
  const r2 = dx * dx + dy * dy + dz * dz;
  if (r2 < 1e-4) return 0;
  const r = Math.sqrt(r2);
  const u: Dir3 = { x: dx / r, y: dy / r, z: dz / r };
  const I = intensityFromOptics(o, u);
  if (I <= 0) return 0;
  if (withOcclusion && opticsBlocked(o, px, pz)) return 0;
  const cosInc = l.y / r;
  return (I * cosInc) / r2;
}

/** 观察者眼睛点 E 到灯具的视线是否被遮挡（忽略包含灯端点的盒） */
export function sightBlocked(o: LampOptics, eye: Dir3): boolean {
  const l = o.lamp;
  for (let k = 0; k < OCCLUDERS.length; k++) {
    const b = OCCLUDERS[k];
    if (pointInsideBox(l.x, l.y, l.z, b)) continue;
    if (segmentHitsBox(eye.x, eye.y, eye.z, l.x, l.y, l.z, b)) return true;
  }
  return false;
}

/**
 * 简化眩光原始项（UGR/GR 思路的实时近似）：
 * 观察者处看到的灯源强度密度 I/r²，叠加光源朝向因子。
 */
export function glareTermFromOptics(o: LampOptics, eye: Dir3): number {
  const l = o.lamp;
  const dx = l.x - eye.x;
  const dy = l.y - eye.y;
  const dz = l.z - eye.z;
  const r2 = dx * dx + dy * dy + dz * dz;
  if (r2 < 0.25) return 0;
  const r = Math.sqrt(r2);
  // 灯 -> 眼 方向
  const fromLamp: Dir3 = { x: -dx / r, y: -dy / r, z: -dz / r };
  const I = intensityFromOptics(o, fromLamp);
  if (I <= 0) return 0;
  if (sightBlocked(o, eye)) return 0;
  const d = o.d;
  const cosEps = Math.max(0, d.x * fromLamp.x + d.y * fromLamp.y + d.z * fromLamp.z);
  return (I * (0.35 + 0.65 * cosEps)) / r2;
}

// ---- 兼容旧调用的薄封装 ----
export function isLightPathBlocked(lamp: Lamp, px: number, pz: number): boolean {
  return opticsBlocked(buildOptics(lamp), px, pz);
}

export function lampIlluminanceAt(lamp: Lamp, px: number, pz: number, withOcclusion = true): number {
  return illuminanceFromOptics(buildOptics(lamp), px, pz, withOcclusion);
}

export function lampGlareTermAt(lamp: Lamp, eye: Dir3): number {
  return glareTermFromOptics(buildOptics(lamp), eye);
}
