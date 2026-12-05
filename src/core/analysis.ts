// 推演分析引擎：
//  1) 褶皱/顶托评估（rig.ts 纯几何）
//  2) manifold-3d 布尔：加密网层堆叠实体 × 植被椭球 → 压实重叠体积/接触面积/高亮网格
//  3) 逐层补缝：遮光率叠乘 + 拼缝/网孔透空热力图
import { loadManifold } from './manifold-runtime';
import { getProduct } from './site-data';
import {
  buildNetGrid, computeFoldEvents, gridToThickMesh, layerToBaseUV,
  vegEllipsoid,
} from './rig';
import type {
  AnalysisResult, CompactionResult, LayerCoverage, RigState, VegFeature,
} from './types';

const HEAT_NU = 96;
const HEAT_NV = 64;
const SEAM_GAP_M = 0.05;
const SEAM_SOFT_M = 0.035;

function triangleAreaSum(pos: Float32Array, idx: Uint32Array): number {
  let area = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3;
    const b = idx[k + 1] * 3;
    const c = idx[k + 2] * 3;
    const ux = pos[b] - pos[a];
    const uy = pos[b + 1] - pos[a + 1];
    const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a];
    const vy = pos[c + 1] - pos[a + 1];
    const vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    area += 0.5 * Math.hypot(nx, ny, nz);
  }
  return area;
}

/** 计算单层在基础参数域某点的透空率（0=完全遮挡，1=全透） */
function layerOpennessAt(
  state: RigState,
  layerIndex: number,
  bu: number,
  bv: number,
): number {
  const layer = state.layers[layerIndex];
  const product = getProduct(layer.productId);
  const { u: ul, v: vl } = inverseLayerUV(layer, state, bu, bv);
  if (ul < -0.02 || ul > 1.02 || vl < -0.02 || vl > 1.02) return 1; // 层片未覆盖
  const sx = ul * state.widthM;
  const sy = vl * state.depthM;
  const mod = product.moduleM;
  const dLineX = Math.min(sx % mod, mod - (sx % mod));
  const dLineY = Math.min(sy % mod, mod - (sy % mod));
  const dLine = Math.min(dLineX, dLineY);
  const seamFactor = Math.exp(-(dLine * dLine) / (SEAM_SOFT_M * SEAM_SOFT_M));
  // 远离拼缝：网孔透空 = 1 - 遮光率；拼缝处：几何缝隙接近全透
  return 1 - product.shadeRate + seamFactor * product.shadeRate;
}

/** layerToBaseUV 的逆变换 */
function inverseLayerUV(layer: RigState['layers'][number], state: RigState, bu: number, bv: number) {
  const ar = (bu - 0.5) * state.widthM - layer.offsetU;
  const br = (bv - 0.5) * state.depthM - layer.offsetV;
  const r = (layer.rotDeg * Math.PI) / 180;
  const cr = Math.cos(r);
  const sr = Math.sin(r);
  const a = cr * ar + sr * br;
  const b = -sr * ar + cr * br;
  return { u: 0.5 + a / state.widthM, v: 0.5 + b / state.depthM };
}

export async function runAnalysis(state: RigState, vegs: VegFeature[]): Promise<AnalysisResult> {
  const t0 = performance.now();
  const M = await loadManifold();
  const { Manifold, Mesh } = M;

  const folds = computeFoldEvents(state, vegs);
  const enabledLayers = state.layers.filter((l) => l.enabled).sort((a, b) => a.order - b.order);

  // —— 1) 网层堆叠实体（manifold）——
  const solids: any[] = [];
  const grids = enabledLayers.map((layer) =>
    buildNetGrid(state, layer, vegs, 48, 34, folds),
  );
  for (const grid of grids) {
    const meshOpts = gridToThickMesh(grid, 0.02);
    const mesh = new Mesh(meshOpts);
    solids.push(Manifold.ofMesh(mesh));
  }
  let stack: any;
  if (solids.length === 1) stack = solids[0];
  else if (solids.length > 1) {
    try {
      stack = Manifold.union(solids);
    } catch {
      stack = solids[0];
    }
  } else {
    // 没有启用层（不应发生，主网常启）：用一个空体占位
    stack = Manifold.cube([0.001, 0.001, 0.001]);
  }

  // —— 2) 网堆 × 每种植被椭球 布尔交集 → 压实区 ——
  const compactions: CompactionResult[] = [];
  let totalVol = 0;
  for (const veg of vegs) {
    const e = vegEllipsoid(veg);
    let vegSolid: any = null;
    let inter: any = null;
    try {
      vegSolid = Manifold.sphere(1, 22)
        .scale([e.rx, e.ry, e.rz])
        .translate([e.cx, e.cy, e.cz]);
      inter = stack.intersect(vegSolid);
      const vol = Number(inter.volume()) || 0;
      let area = 0;
      let positions: Float32Array | null = null;
      let indices: Uint32Array | null = null;
      if (vol > 1e-7 && !inter.isEmpty()) {
        const m = inter.getMesh();
        positions = new Float32Array(m.vertProperties as Float32Array);
        indices = new Uint32Array(m.triVerts as Uint32Array);
        area = triangleAreaSum(positions, indices);
      }
      totalVol += vol;
      compactions.push({ vegId: veg.id, overlapVolumeM3: vol, contactAreaM2: area, positions, indices });
    } catch (err) {
      compactions.push({ vegId: veg.id, overlapVolumeM3: 0, contactAreaM2: 0, positions: null, indices: null });
    } finally {
      try { vegSolid?.delete?.(); } catch { /* noop */ }
      try { inter?.delete?.(); } catch { /* noop */ }
    }
  }
  try { stack?.delete?.(); } catch { /* noop */ }

  // —— 3) 露缝热力图（按启用层逐层叠乘透空率）——
  const values = new Float32Array(HEAT_NU * HEAT_NV);
  for (let j = 0; j < HEAT_NV; j++) {
    const bv = (j + 0.5) / HEAT_NV;
    for (let i = 0; i < HEAT_NU; i++) {
      const bu = (i + 0.5) / HEAT_NU;
      let open = 1;
      for (let li = 0; li < state.layers.length; li++) {
        if (!state.layers[li].enabled) continue;
        open *= layerOpennessAt(state, li, bu, bv);
      }
      values[j * HEAT_NU + i] = Math.max(0, Math.min(1, open));
    }
  }
  const meanExposure = values.reduce((a, b) => a + b, 0) / values.length;

  // 逐层统计（第 k 层加入后的累计指标）
  const layerCoverage: LayerCoverage[] = [];
  let cumShade = 0; // 1 - ∏(1-shade)
  for (let k = 0; k < enabledLayers.length; k++) {
    const layer = enabledLayers[k];
    const product = getProduct(layer.productId);
    cumShade = 1 - (1 - cumShade) * (1 - product.shadeRate);
    // 该层自身几何面板覆盖率（基础域网格采样）
    let covered = 0;
    let total = 0;
    for (let j = 0; j < 24; j++) {
      for (let i = 0; i < 36; i++) {
        const bu = (i + 0.5) / 36;
        const bv = (j + 0.5) / 24;
        const { u: ul, v: vl } = inverseLayerUV(layer, state, bu, bv);
        total++;
        if (ul >= 0 && ul <= 1 && vl >= 0 && vl <= 1) {
          const sx = ul * state.widthM;
          const sy = vl * state.depthM;
          const mod = product.moduleM;
          const dX = Math.min(sx % mod, mod - (sx % mod));
          const dY = Math.min(sy % mod, mod - (sy % mod));
          if (dX > SEAM_GAP_M / 2 && dY > SEAM_GAP_M / 2) covered++;
        }
      }
    }
    const panelCoverage = covered / total;
    const internalSeamsX = Math.max(0, Math.floor(state.widthM / product.moduleM) - 1);
    const internalSeamsY = Math.max(0, Math.floor(state.depthM / product.moduleM) - 1);
    const seamLengthM = internalSeamsX * state.depthM + internalSeamsY * state.widthM;

    // 累计到该层时的平均残余露缝
    let expSum = 0;
    const activeIds = new Set(enabledLayers.slice(0, k + 1).map((l) => l.id));
    for (let j = 0; j < HEAT_NV; j += 2) {
      const bv = (j + 0.5) / HEAT_NV;
      for (let i = 0; i < HEAT_NU; i += 2) {
        const bu = (i + 0.5) / HEAT_NU;
        let open = 1;
        for (let li = 0; li < state.layers.length; li++) {
          if (!activeIds.has(state.layers[li].id)) continue;
          open *= layerOpennessAt(state, li, bu, bv);
        }
        expSum += open;
      }
    }
    const expCount = (HEAT_NV / 2) * (HEAT_NU / 2);
    const exposure = expSum / expCount;

    layerCoverage.push({
      layerId: layer.id,
      name: layer.name,
      productId: layer.productId,
      shadeRate: product.shadeRate,
      panelCoverage,
      seamLengthM,
      stackShade: cumShade,
      exposure,
    });
  }

  const foldEvents = folds.filter((f) => f.status === 'fold');
  const maxPen = folds.reduce((m, f) => Math.max(m, f.status === 'fold' ? f.penetrationM : 0), 0);

  return {
    ready: true,
    computeMs: Math.round(performance.now() - t0),
    folds,
    compactions,
    layerCoverage,
    heat: { nu: HEAT_NU, nv: HEAT_NV, values },
    headline: {
      foldCount: foldEvents.length,
      maxPenetrationM: maxPen,
      totalCompactionVolumeM3: totalVol,
      finalShadeRate: cumShade,
      seamExposurePct: meanExposure * 100,
    },
  };
}
