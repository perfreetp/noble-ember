// 弹道抛物线、射程/峰高计算、水柱间干涉距离计算（纯函数，可被 Node 脚本复用）
import type { ConflictPair, Nozzle, NozzleModel, PoolDef, Vec3 } from '../types';

export const GRAVITY = 9.81;
/** 干涉判定阈值（米） */
export const DEFAULT_CONFLICT_DISTANCE = 0.5;
/** 仰角可调范围 */
export const ELEVATION_MIN = 8;
export const ELEVATION_MAX = 86;

export const DEG = Math.PI / 180;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** 由水池剖面插值得到某 x 处的池底标高（水面为 y=0，池底向下为负） */
export function floorYAt(pool: PoolDef, x: number): number {
  const p = pool.profile;
  if (p.length === 0) return 0;
  if (x <= p[0].x) return -p[0].depth;
  const last = p[p.length - 1];
  if (x >= last.x) return -last.depth;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i];
    const b = p[i + 1];
    if (x >= a.x && x <= b.x) {
      const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
      return -(a.depth + (b.depth - a.depth) * t);
    }
  }
  return -last.depth;
}

/** 某 x 处的水深 */
export function depthAt(pool: PoolDef, x: number): number {
  return -floorYAt(pool, x);
}

/** 喷头出口（炮口）世界坐标：底座落在池底，总成高约 0.34m */
export function outletOrigin(n: Nozzle, pool: PoolDef): Vec3 {
  return { x: n.x, y: floorYAt(pool, n.x) + 0.34, z: n.z };
}

/**
 * 由目录额定射程与标定仰角反推炮口初速：
 * 同高度落地射程 R = v²·sin(2α)/g
 */
export function muzzleSpeed(model: NozzleModel): number {
  const a = model.defaultElevation * DEG;
  const sin2 = Math.sin(2 * a);
  if (sin2 <= 0.05) return Math.sqrt((model.range * GRAVITY) / 0.8);
  return Math.sqrt((model.range * GRAVITY) / sin2);
}

export interface ArcResult {
  points: Vec3[]; // 采样折线（世界坐标）
  origin: Vec3;
  velocity: number;
  actualRange: number; // 当前仰角下的水平射程 m
  peakHeight: number; // 相对出口的最大高度 m
  peakY: number; // 顶点世界 y
  flightTime: number;
  elevation: number;
  heading: number;
}

/** 计算一支喷头当前朝向/仰角下的水柱抛物线 */
export function buildArc(
  n: Nozzle,
  model: NozzleModel,
  pool: PoolDef,
  samples = 56,
): ArcResult {
  const o = outletOrigin(n, pool);
  const alpha = clamp(n.elevation, ELEVATION_MIN, ELEVATION_MAX) * DEG;
  const yaw = n.heading * DEG;
  const v = muzzleSpeed(model);
  const hx = Math.cos(yaw);
  const hz = Math.sin(yaw);
  const vh = v * Math.cos(alpha); // 水平速度
  const vy = v * Math.sin(alpha); // 垂直速度
  const flightTime = (2 * vy) / GRAVITY;
  const actualRange = vh * flightTime;
  const peakHeight = (vy * vy) / (2 * GRAVITY);
  const points: Vec3[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = (flightTime * i) / samples;
    const s = vh * t;
    points.push({
      x: o.x + hx * s,
      y: o.y + vy * t - 0.5 * GRAVITY * t * t,
      z: o.z + hz * s,
    });
  }
  return {
    points,
    origin: o,
    velocity: v,
    actualRange,
    peakHeight,
    peakY: o.y + peakHeight,
    flightTime,
    elevation: n.elevation,
    heading: n.heading,
  };
}

// ---------- 线段间最近距离（Ericson, Real-Time Collision Detection） ----------

interface SegClose {
  distance: number;
  a: Vec3;
  b: Vec3;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function dist(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function segmentSegmentClosest(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): SegClose {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  const EPS = 1e-9;
  let s = 0;
  let t = 0;
  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    t = clamp(f / e, 0, 1);
  } else {
    const c = dot(d1, r);
    if (e <= EPS) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      if (denom !== 0) s = clamp((b * f - c * e) / denom, 0, 1);
      else s = 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }
  const ca = add(p1, scale(d1, s));
  const cb = add(p2, scale(d2, t));
  return { distance: dist(ca, cb), a: ca, b: cb };
}

/** 两条折线（水柱采样线）之间的最小距离及最近点 */
export function polylineDistance(a: Vec3[], b: Vec3[]): SegClose {
  let best: SegClose = { distance: Infinity, a: a[0], b: b[0] };
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      const r = segmentSegmentClosest(a[i], a[i + 1], b[j], b[j + 1]);
      if (r.distance < best.distance) best = r;
    }
  }
  return best;
}

function samplePointMinDistance(a: Vec3[], b: Vec3[]): number {
  let m = Infinity;
  for (const p of a) {
    for (const q of b) {
      const d = dist(p, q);
      if (d < m) m = d;
    }
  }
  return m;
}

export interface ArcBundle {
  nozzle: Nozzle;
  arc: ArcResult;
}

/**
 * 干涉检查：两两计算相邻水柱空中距离，小于阈值的对返回 ConflictPair（按距离升序）。
 * 先用底座距离 + 采样点粗筛，再做精确线段距离。
 */
export function findConflicts(
  nozzles: Nozzle[],
  models: NozzleModel[],
  pool: PoolDef,
  threshold: number = DEFAULT_CONFLICT_DISTANCE,
): ConflictPair[] {
  const modelMap = new Map(models.map((m) => [m.id, m]));
  const bundles: ArcBundle[] = [];
  for (const n of nozzles) {
    const m = modelMap.get(n.modelId);
    if (!m) continue;
    bundles.push({ nozzle: n, arc: buildArc(n, m, pool) });
  }

  const conflicts: ConflictPair[] = [];
  for (let i = 0; i < bundles.length; i++) {
    for (let j = i + 1; j < bundles.length; j++) {
      const A = bundles[i];
      const B = bundles[j];
      const baseDist = Math.hypot(A.nozzle.x - B.nozzle.x, A.nozzle.z - B.nozzle.z);
      const reach = A.arc.actualRange + B.arc.actualRange + 1.5;
      if (baseDist > reach) continue;

      const coarse = samplePointMinDistance(A.arc.points, B.arc.points);
      // 采样间距约 0.2~0.4m，留 0.8m 粗筛余量
      if (coarse > threshold + 0.8) continue;

      const close = polylineDistance(A.arc.points, B.arc.points);
      if (close.distance < threshold) {
        conflicts.push({
          aId: A.nozzle.id,
          bId: B.nozzle.id,
          minDistance: close.distance,
          pointA: close.a,
          pointB: close.b,
        });
      }
    }
  }
  conflicts.sort((p, q) => p.minDistance - q.minDistance);
  return conflicts;
}

/** 判断 XZ 点是否在分区矩形内 */
export function pointInZone(zone: { rect: { minX: number; maxX: number; minZ: number; maxZ: number } }, x: number, z: number): boolean {
  const r = zone.rect;
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

/** 找到包含该点的分区（按 zones 顺序），找不到返回 null */
export function zoneAt(pool: PoolDef, x: number, z: number): string | null {
  for (const zn of pool.zones) {
    if (pointInZone(zn, x, z)) return zn.id;
  }
  return null;
}
