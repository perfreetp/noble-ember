// 网面架设几何核心（纯 TS，不依赖 three，可在 Node 校验脚本中运行）。
// 支撑点为权威锚固点：杆顶绝对高程 = 当地地面高程 + 架设高度(杆长) + 倾斜分配 + 单点修正。
// 网面 = 四角双线性曲面 + 垂度；植被顶托产生“鼓包 + 一道褶脊”的局部变形。

import { terrainHeight, azToDir } from './terrain';
import type {
  FoldEvent, LayerState, RigState, SupportPoint, VegFeature, Vec3,
} from './types';

export const D2R = Math.PI / 180;

/** 角点顺序：[Z1 NW(u0,v0), Z2 NE(u1,v0), Z3 SE(u1,v1), Z4 SW(u0,v1)] */
export function orderedSupports(state: RigState): SupportPoint[] {
  const byRole: Record<string, SupportPoint> = {};
  for (const s of state.supports) byRole[s.role] = s;
  return [byRole['NW'], byRole['NE'], byRole['SE'], byRole['SW']];
}

export function tiltRamp(v: number, depthM: number, tiltDeg: number): number {
  // 倾斜角为正：北缘(v=0)抬高、南缘(v=1)降低
  return Math.tan(tiltDeg * D2R) * (0.5 - v) * depthM;
}

/** 支撑点杆顶（网面锚固点）绝对坐标 */
export function anchorPoint(state: RigState, s: SupportPoint): Vec3 {
  const ground = terrainHeight(s.x, s.z);
  const y = ground + state.heightM + tiltRamp(s.v, state.depthM, state.tiltDeg) + s.heightOffset;
  return { x: s.x, y, z: s.z };
}

export interface BasePatchPoint extends Vec3 {}

/** 基础网面（主网参数域 u,v ∈ [0,1]）双线性映射 + 垂度 */
export function mapBaseUV(state: RigState, u: number, v: number): BasePatchPoint {
  const [A, B, C, D] = orderedSupports(state);
  const a = anchorPoint(state, A);
  const b = anchorPoint(state, B);
  const c = anchorPoint(state, C);
  const d = anchorPoint(state, D);
  const w00 = (1 - u) * (1 - v);
  const w10 = u * (1 - v);
  const w11 = u * v;
  const w01 = (1 - u) * v;
  const x = w00 * a.x + w10 * b.x + w11 * c.x + w01 * d.x;
  const z = w00 * a.z + w10 * b.z + w11 * c.z + w01 * d.z;
  const yBase = w00 * a.y + w10 * b.y + w11 * c.y + w01 * d.y;
  // 垂度只在参数域内生效，域外外推时不产生负正弦
  const uc = Math.max(0, Math.min(1, u));
  const vc = Math.max(0, Math.min(1, v));
  const y = yBase - state.drapeM * Math.sin(Math.PI * uc) * Math.sin(Math.PI * vc);
  return { x, y, z };
}

/** 平面坐标反解双线性参数 (u,v)（牛顿迭代） */
export function invertUV(state: RigState, x: number, z: number): { u: number; v: number } {
  let u = 0.5;
  let v = 0.5;
  for (let i = 0; i < 40; i++) {
    const p = mapBaseUV(state, u, v);
    const fx = p.x - x;
    const fz = p.z - z;
    if (Math.abs(fx) < 1e-10 && Math.abs(fz) < 1e-10) break;
    const e = 1e-4;
    const pu = mapBaseUV(state, u + e, v);
    const pv = mapBaseUV(state, u, v + e);
    const j11 = (pu.x - p.x) / e;
    const j21 = (pu.z - p.z) / e;
    const j12 = (pv.x - p.x) / e;
    const j22 = (pv.z - p.z) / e;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-12) break;
    const du = (j22 * fx - j12 * fz) / det;
    const dv = (-j21 * fx + j11 * fz) / det;
    u -= du;
    v -= dv;
  }
  return { u, v };
}

export interface RestQuery {
  u: number;
  v: number;
  inside: boolean;
  y: number;
}

/** 查询某平面位置处“未变形设计网面”的高度；不在网片覆盖内返回 inside=false */
export function restQuery(state: RigState, x: number, z: number): RestQuery {
  const { u, v } = invertUV(state, x, z);
  const inside = u >= -0.002 && u <= 1.002 && v >= -0.002 && v <= 1.002;
  const p = mapBaseUV(state, Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v)));
  return { u, v, inside, y: p.y };
}

/** 植被椭球参数（与 three 场景中的半透明块、manifold 布尔体一致） */
export function vegEllipsoid(veg: VegFeature): {
  cx: number; cy: number; cz: number; rx: number; ry: number; rz: number;
  groundY: number; topY: number;
} {
  const groundY = terrainHeight(veg.x, veg.z);
  const canopyH = Math.max(0.1, veg.height - veg.canopyBase);
  const ry = canopyH / 2;
  const cy = groundY + veg.canopyBase + ry;
  return { cx: veg.x, cy, cz: veg.z, rx: veg.rx, ry, rz: veg.rz, groundY, topY: groundY + veg.height };
}

/** 植被冠层上包面在平面点 (x,z) 处的高程；不在冠幅内返回 null */
export function vegEnvelopeTop(veg: VegFeature, x: number, z: number): number | null {
  const e = vegEllipsoid(veg);
  const q = 1 - ((x - e.cx) / e.rx) ** 2 - ((z - e.cz) / e.rz) ** 2;
  if (q <= 0) return null;
  return e.cy + e.ry * Math.sqrt(q);
}

/**
 * 评估全部植被与设计网面的顶托/遮挡关系。
 * 判定以冠顶中心（椭球顶点）为准：
 *  - covered 且中心侵入 > 0.12m → fold（顶起褶，生成褶脊）
 *  - covered 且侵入 0.02~0.12m     → contact（正常贴合压实）
 *  - 其余                          → clear（避让/离缝）
 */
export function computeFoldEvents(state: RigState, vegs: VegFeature[]): FoldEvent[] {
  const events: FoldEvent[] = [];
  for (const veg of vegs) {
    const e = vegEllipsoid(veg);
    const qc = restQuery(state, veg.x, veg.z);
    const centerPen = qc.inside ? e.topY - qc.y : -Infinity;

    // 冠幅内细密扫描，找最大侵入点（用于褶脊定位与指标）
    let maxPen = centerPen;
    let bx = veg.x;
    let bz = veg.z;
    for (let sx = -1; sx <= 1.0001; sx += 0.25) {
      for (let sz = -1; sz <= 1.0001; sz += 0.25) {
        if (sx * sx + sz * sz > 1) continue;
        const px = veg.x + sx * veg.rx;
        const pz = veg.z + sz * veg.rz;
        const q = restQuery(state, px, pz);
        if (!q.inside) continue;
        const env = vegEnvelopeTop(veg, px, pz);
        if (env == null) continue;
        const pen = env - q.y;
        if (pen > maxPen) {
          maxPen = pen;
          bx = px;
          bz = pz;
        }
      }
    }

    let status: FoldEvent['status'] = 'clear';
    let ridgeAmpM = 0;
    let ridgeDir = azToDir(state.yawDeg);
    if (qc.inside && centerPen > 0.12) {
      status = 'fold';
      ridgeAmpM = Math.max(0.12, Math.min(0.42, centerPen * 1.15));
      // 褶脊沿网面 U 向（张拉方向）；在接触点用数值切向微调
      const qp = restQuery(state, bx + 0.1, bz);
      const qm = restQuery(state, bx - 0.1, bz);
      if (qp.inside && qm.inside) {
        const pP = mapBaseUV(state, qp.u, qp.v);
        const pM = mapBaseUV(state, qm.u, qm.v);
        const dx = pP.x - pM.x;
        const dz = pP.z - pM.z;
        const len = Math.hypot(dx, dz) || 1;
        ridgeDir = { x: dx / len, z: dz / len };
      }
    } else if (qc.inside && centerPen > 0.02) {
      status = 'contact';
    }

    events.push({
      vegId: veg.id,
      vegName: veg.name,
      x: bx,
      z: bz,
      penetrationM: qc.inside ? Math.max(0, centerPen) : 0,
      ridgeAmpM,
      ridgeDir,
      covered: qc.inside,
      status,
    });
  }
  return events;
}

/** 层自身网格参数 (u,v) → 基础网参数 (bu,bv)：含叠搭偏移与层间旋转 */
export function layerToBaseUV(layer: LayerState, state: RigState, u: number, v: number) {
  const a = (u - 0.5) * state.widthM;
  const b = (v - 0.5) * state.depthM;
  const r = layer.rotDeg * D2R;
  const cr = Math.cos(r);
  const sr = Math.sin(r);
  const ar = a * cr - b * sr;
  const br = a * sr + b * cr;
  return {
    bu: 0.5 + (ar + layer.offsetU) / state.widthM,
    bv: 0.5 + (br + layer.offsetV) / state.depthM,
  };
}

export interface NetGrid {
  nu: number;
  nv: number;
  /** 顶点数 = (nu+1)*(nv+1)，每顶点 xyz */
  positions: Float32Array;
  /** 三角形索引（朝上绕序） */
  indices: Uint32Array;
  /** 每个顶点对应的基础参数（调试/热力用） */
  baseUV: Float32Array;
  folds: FoldEvent[];
}

const RIDGE_WIDTH = 0.16;
const RIDGE_LENGTH = 1.7;
const BUMP_RADIUS_FACTOR = 1.25;

/**
 * 构建某一层的变形网面网格。所有层共享同一套植被顶托变形（布面随层叠合），
 * 层间仅加 3cm 竖向叠层间距。
 */
export function buildNetGrid(
  state: RigState,
  layer: LayerState,
  vegs: VegFeature[],
  nu = 72,
  nv = 52,
  folds?: FoldEvent[],
): NetGrid {
  const foldEvents = folds ?? computeFoldEvents(state, vegs);
  const foldByVeg = new Map(foldEvents.filter((f) => f.status === 'fold').map((f) => [f.vegId, f]));
  const contactByVeg = new Map(foldEvents.filter((f) => f.status === 'contact').map((f) => [f.vegId, f]));

  const vCount = (nu + 1) * (nv + 1);
  const positions = new Float32Array(vCount * 3);
  const baseUV = new Float32Array(vCount * 2);

  // 每顶点先求未变形位置与植被顶托变形
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const k = j * (nu + 1) + i;
      const { bu, bv } = layerToBaseUV(layer, state, u, v);
      const p = mapBaseUV(state, bu, bv);
      baseUV[k * 2] = bu;
      baseUV[k * 2 + 1] = bv;

      let dy = (layer.order - 1) * 0.03; // 层间叠距

      // 褶皱事件：宽鼓包 + 尖锐褶脊 + 背侧浅槽
      for (const f of foldEvents) {
        if (f.status !== 'fold') continue;
        const veg = vegs.find((vv) => vv.id === f.vegId);
        const bumpR = veg ? Math.max(veg.rx, veg.rz) * BUMP_RADIUS_FACTOR : 1.4;
        const dx = p.x - f.x;
        const dz = p.z - f.z;
        const dist2 = dx * dx + dz * dz;
        const bumpAmp = Math.max(0.08, Math.min(0.26, f.penetrationM * 0.55));
        dy += bumpAmp * Math.exp(-dist2 / (bumpR * bumpR));
        const along = dx * f.ridgeDir.x + dz * f.ridgeDir.z;
        const px = dx - along * f.ridgeDir.x;
        const pz = dz - along * f.ridgeDir.z;
        const perp = Math.hypot(px, pz);
        const ridge =
          f.ridgeAmpM *
          Math.exp(-(perp * perp) / (RIDGE_WIDTH * RIDGE_WIDTH)) *
          Math.exp(-(along * along) / (RIDGE_LENGTH * RIDGE_LENGTH));
        const trough =
          -0.22 * f.ridgeAmpM *
          Math.exp(-((perp - 0.3) ** 2) / (0.12 * 0.12)) *
          Math.exp(-(along * along) / (RIDGE_LENGTH * RIDGE_LENGTH));
        dy += ridge + trough;
        void foldByVeg;
      }
      // 正常贴合接触：轻微鼓包
      for (const f of contactByVeg.values()) {
        const veg = vegs.find((vv) => vv.id === f.vegId);
        const r = veg ? Math.max(veg.rx, veg.rz) * 1.1 : 1.0;
        const dx = p.x - f.x;
        const dz = p.z - f.z;
        dy += 0.06 * Math.exp(-(dx * dx + dz * dz) / (r * r));
      }
      void foldByVeg;

      positions[k * 3] = p.x;
      positions[k * 3 + 1] = p.y + dy;
      positions[k * 3 + 2] = p.z;
    }
  }

  // 三角形索引（朝上）：cell (i,j) 的 a=(i,j) b=(i+1,j) c=(i+1,j+1) d=(i,j+1)
  const indices = new Uint32Array(nu * nv * 6);
  let t = 0;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + 1;
      const d = a + (nu + 1);
      const c = d + 1;
      indices[t++] = a; indices[t++] = d; indices[t++] = c;
      indices[t++] = a; indices[t++] = c; indices[t++] = b;
    }
  }

  return { nu, nv, positions, indices, baseUV, folds: foldEvents };
}

/** 把高度场网格加厚为闭合薄实体（用于 manifold 布尔），返回 Mesh 构造参数。
 *  所有三角形按“法线指向外侧”自动校正绕序，保证 Manifold 可构造的定向流形。 */
export function gridToThickMesh(
  grid: NetGrid,
  thickness = 0.02,
): { numVert: number; numTri: number; vertProperties: Float32Array; triVerts: Uint32Array } {
  const { nu, nv, positions, indices } = grid;
  const stride = nu + 1;
  const n = (nu + 1) * (nv + 1);
  const vertProperties = new Float32Array(n * 2 * 3);
  for (let k = 0; k < n; k++) {
    vertProperties[k * 3] = positions[k * 3];
    vertProperties[k * 3 + 1] = positions[k * 3 + 1] + thickness / 2;
    vertProperties[k * 3 + 2] = positions[k * 3 + 2];
    const b = n + k;
    vertProperties[b * 3] = positions[k * 3];
    vertProperties[b * 3 + 1] = positions[k * 3 + 1] - thickness / 2;
    vertProperties[b * 3 + 2] = positions[k * 3 + 2];
  }

  const tris: number[] = [];
  const posOf = (idx: number) => ({
    x: vertProperties[idx * 3],
    y: vertProperties[idx * 3 + 1],
    z: vertProperties[idx * 3 + 2],
  });
  /** 按几何法线与外侧提示方向校正绕序后压入三角形 */
  const addTri = (a: number, b: number, c: number, hint: { x: number; y: number; z: number }) => {
    const pa = posOf(a);
    const pb = posOf(b);
    const pc = posOf(c);
    const nx = (pb.y - pa.y) * (pc.z - pa.z) - (pb.z - pa.z) * (pc.y - pa.y);
    const ny = (pb.z - pa.z) * (pc.x - pa.x) - (pb.x - pa.x) * (pc.z - pa.z);
    const nz = (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x);
    if (nx * hint.x + ny * hint.y + nz * hint.z < 0) tris.push(a, c, b);
    else tris.push(a, b, c);
  };

  // 顶面（提示 +Y）与底面（提示 -Y）
  for (let k = 0; k < indices.length; k += 3) {
    addTri(indices[k], indices[k + 1], indices[k + 2], { x: 0, y: 1, z: 0 });
    addTri(n + indices[k], n + indices[k + 1], n + indices[k + 2], { x: 0, y: -1, z: 0 });
  }

  // 四周侧壁：用相邻网格单元中心求“向外”水平提示
  const idx = (i: number, j: number) => j * stride + i;
  const cellCenter = (i0: number, j0: number) => {
    const ks = [idx(i0, j0), idx(i0 + 1, j0), idx(i0 + 1, j0 + 1), idx(i0, j0 + 1)];
    let x = 0, y = 0, z = 0;
    for (const k of ks) { x += positions[k * 3]; y += positions[k * 3 + 1]; z += positions[k * 3 + 2]; }
    return { x: x / 4, y: y / 4, z: z / 4 };
  };
  const addSideQuad = (tA: number, tB: number, interior: { x: number; y: number; z: number }) => {
    const pA = posOf(tA);
    const pB = posOf(tB);
    const mx = (pA.x + pB.x) / 2;
    const mz = (pA.z + pB.z) / 2;
    let hx = mx - interior.x;
    let hz = mz - interior.z;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl; hz /= hl;
    const hint = { x: hx, y: 0, z: hz };
    const bA = n + tA;
    const bB = n + tB;
    addTri(tA, tB, bB, hint);
    addTri(tA, bB, bA, hint);
  };
  // 北缘 j=0（内侧单元 j=0）
  for (let i = 0; i < nu; i++) addSideQuad(idx(i, 0), idx(i + 1, 0), cellCenter(i, 0));
  // 南缘 j=nv（内侧单元 j=nv-1）
  for (let i = 0; i < nu; i++) addSideQuad(idx(i, nv), idx(i + 1, nv), cellCenter(i, nv - 1));
  // 西缘 i=0（内侧单元 i=0）
  for (let j = 0; j < nv; j++) addSideQuad(idx(0, j), idx(0, j + 1), cellCenter(0, j));
  // 东缘 i=nu（内侧单元 i=nu-1）
  for (let j = 0; j < nv; j++) addSideQuad(idx(nu, j), idx(nu, j + 1), cellCenter(nu - 1, j));

  return {
    numVert: n * 2,
    numTri: tris.length / 3,
    vertProperties,
    triVerts: new Uint32Array(tris),
  };
}
