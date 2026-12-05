// 实时仿真：地面照度场、区域均匀度、眩光场与热点聚类、单灯贡献统计
import type {
  ProjectState, SimResult, IllumGrid, Hotspot, RegionStat, LampSimStat
} from './types';
import { GRID, GLARE_GRID_STEP, EYE_HEIGHT, COURT, PARKING, REGIONS } from './geometry';
import { buildOptics, illuminanceFromOptics, glareTermFromOptics, type LampOptics, type Dir3 } from './photometry';

export const GLARE_HOT_THRESHOLD = 0.55; // GI 超过此值标记为强眩光
const GLARE_SOFT_SCALE = 620; // GI = 1 - exp(-raw / scale)
const HOTSPOT_MERGE_DIST = 3.2; // 米
const MAX_HOTSPOTS = 10;

function makeGrid(): IllumGrid {
  const nx = Math.round((GRID.xMax - GRID.xMin) / GRID.step) + 1;
  const nz = Math.round((GRID.zMax - GRID.zMin) / GRID.step) + 1;
  return { x0: GRID.xMin, z0: GRID.zMin, step: GRID.step, nx, nz, e: new Float32Array(nx * nz) };
}

function regionStat(grid: IllumGrid, xMin: number, xMax: number, zMin: number, zMax: number, name: string): RegionStat {
  let sum = 0;
  let min = Infinity;
  let max = 0;
  let n = 0;
  for (let j = 0; j < grid.nz; j++) {
    const z = grid.z0 + j * grid.step;
    if (z < zMin - 1e-6 || z > zMax + 1e-6) continue;
    for (let i = 0; i < grid.nx; i++) {
      const x = grid.x0 + i * grid.step;
      if (x < xMin - 1e-6 || x > xMax + 1e-6) continue;
      const v = grid.e[j * grid.nx + i];
      sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
      n++;
    }
  }
  const avg = n ? sum / n : 0;
  return {
    name,
    avg,
    min: n ? min : 0,
    max,
    u0: avg > 1e-6 ? min / avg : 0,
    u1: max > 1e-6 ? min / max : 0,
    cells: n
  };
}

/** 车位区域由南北两排组成，合并统计 */
function parkingStat(grid: IllumGrid): RegionStat {
  const rows = PARKING.rows;
  let sum = 0, min = Infinity, max = 0, n = 0;
  for (const r of rows) {
    const s = regionStat(grid, PARKING.xMin, PARKING.xMax, r.zMin, r.zMax, '停车位');
    sum += s.avg * s.cells;
    min = Math.min(min, s.min);
    max = Math.max(max, s.max);
    n += s.cells;
  }
  const avg = n ? sum / n : 0;
  return { name: '停车位', avg, min: n ? min : 0, max, u0: avg > 1e-6 ? min / avg : 0, u1: max > 1e-6 ? min / max : 0, cells: n };
}

function buildGlareGrid(optics: LampOptics[]) {
  const x0 = GRID.xMin;
  const z0 = GRID.zMin;
  const step = GLARE_GRID_STEP;
  const nx = Math.round((GRID.xMax - GRID.xMin) / step) + 1;
  const nz = Math.round((GRID.zMax - GRID.zMin) / step) + 1;
  const g = new Float32Array(nx * nz);
  const perLampMax = new Map<string, number>();

  for (let j = 0; j < nz; j++) {
    const z = z0 + j * step;
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * step;
      const eye: Dir3 = { x, y: EYE_HEIGHT, z };
      let rawSum = 0;
      for (const o of optics) {
        const term = glareTermFromOptics(o, eye);
        rawSum += term;
        const prev = perLampMax.get(o.lamp.id) ?? 0;
        if (term > prev) perLampMax.set(o.lamp.id, term);
      }
      g[j * nx + i] = 1 - Math.exp(-rawSum / GLARE_SOFT_SCALE);
    }
  }
  return { x0, z0, step, nx, nz, g, perLampMax };
}

/** 从眩光网格提取局部极大值并聚类为热点 */
function extractHotspots(gg: { x0: number; z0: number; step: number; nx: number; nz: number; g: Float32Array }): Hotspot[] {
  const candidates: Hotspot[] = [];
  for (let j = 1; j < gg.nz - 1; j++) {
    for (let i = 1; i < gg.nx - 1; i++) {
      const idx = j * gg.nx + i;
      const v = gg.g[idx];
      if (v < GLARE_HOT_THRESHOLD) continue;
      let isMax = true;
      for (let dj = -1; dj <= 1 && isMax; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (di === 0 && dj === 0) continue;
          if (gg.g[(j + dj) * gg.nx + (i + di)] > v) { isMax = false; break; }
        }
      }
      if (isMax) {
        candidates.push({ x: gg.x0 + i * gg.step, z: gg.z0 + j * gg.step, score: v });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const merged: Hotspot[] = [];
  for (const c of candidates) {
    const hit = merged.find((m) => Math.hypot(m.x - c.x, m.z - c.z) < HOTSPOT_MERGE_DIST);
    if (hit) {
      // 保留更强者位置，分数取大
      if (c.score > hit.score) { hit.x = c.x; hit.z = c.z; hit.score = c.score; }
    } else if (merged.length < MAX_HOTSPOTS) {
      merged.push({ ...c });
    }
  }
  return merged;
}

export function simulate(project: ProjectState): SimResult {
  const grid = makeGrid();
  const optics = project.lamps.filter((l) => l.enabled).map(buildOptics);
  const lampStats: Record<string, LampSimStat> = {};
  for (const l of project.lamps) {
    lampStats[l.id] = { peakE: 0, avgE: 0, glare: 0, litCells: 0 };
  }
  const accSum = new Map<string, number>();

  let maxE = 0;
  let sumE = 0;

  for (let j = 0; j < grid.nz; j++) {
    const z = grid.z0 + j * grid.step;
    for (let i = 0; i < grid.nx; i++) {
      const x = grid.x0 + i * grid.step;
      let total = 0;
      for (const o of optics) {
        const e = illuminanceFromOptics(o, x, z, true);
        if (e > 0) {
          total += e;
          const st = lampStats[o.lamp.id];
          if (e > st.peakE) st.peakE = e;
          st.litCells++;
          accSum.set(o.lamp.id, (accSum.get(o.lamp.id) ?? 0) + e);
        }
      }
      const idx = j * grid.nx + i;
      grid.e[idx] = total;
      sumE += total;
      if (total > maxE) maxE = total;
    }
  }

  const cellCount = grid.nx * grid.nz;
  for (const l of project.lamps) {
    const st = lampStats[l.id];
    st.avgE = (accSum.get(l.id) ?? 0) / cellCount;
  }

  const court = regionStat(grid, COURT.xMin, COURT.xMax, COURT.zMin, COURT.zMax, COURT.name);
  const parking = parkingStat(grid);
  const overall = regionStat(grid, GRID.xMin, GRID.xMax, GRID.zMin, GRID.zMax, '全场');

  const glareData = buildGlareGrid(optics);
  const glareHotspots = extractHotspots(glareData);
  let glareMax = 0;
  for (let i = 0; i < glareData.g.length; i++) if (glareData.g[i] > glareMax) glareMax = glareData.g[i];
  for (const l of project.lamps) {
    const rawMax = glareData.perLampMax.get(l.id) ?? 0;
    lampStats[l.id].glare = 1 - Math.exp(-rawMax / GLARE_SOFT_SCALE);
  }

  const courtTarget = REGIONS.find((r) => r.name === '篮球场')!;
  const parkTarget = REGIONS.find((r) => r.name === '停车位')!;

  return {
    grid,
    glareGrid: { x0: glareData.x0, z0: glareData.z0, step: glareData.step, nx: glareData.nx, nz: glareData.nz, g: glareData.g },
    maxE,
    avgE: sumE / cellCount,
    court,
    parking,
    overall,
    glareMax,
    glareHotspots,
    lampStats,
    totalPowerW: project.lamps.reduce((s, l) => s + (l.enabled ? l.powerW : 0), 0),
    courtReadable: court.avg >= courtTarget.targetAvg && court.u0 >= courtTarget.targetU0,
    parkingReadable: parking.avg >= parkTarget.targetAvg && parking.u0 >= parkTarget.targetU0,
    glareOk: glareMax < GLARE_HOT_THRESHOLD,
    version: project.rev
  };
}

/** 照度 -> 热力色（深蓝->青->绿->黄->橙->红->白），返回 0..255 RGB */
export function luxColor(e: number, fullScale = 450): [number, number, number] {
  const t = Math.max(0, Math.min(1, e / fullScale));
  // 分段色带
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [12, 18, 42]],
    [0.12, [29, 78, 216]],
    [0.28, [6, 182, 212]],
    [0.45, [34, 197, 94]],
    [0.62, [234, 179, 8]],
    [0.8, [249, 115, 22]],
    [0.93, [239, 68, 68]],
    [1.0, [255, 244, 230]]
  ];
  for (let k = 1; k < stops.length; k++) {
    if (t <= stops[k][0]) {
      const [t0, c0] = stops[k - 1];
      const [t1, c1] = stops[k];
      const f = (t - t0) / (t1 - t0 || 1);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f)
      ];
    }
  }
  return stops[stops.length - 1][1];
}

/** 照度 -> 热力覆盖 alpha（低照度透明，高照度适度，保证划线可见） */
export function luxAlpha(e: number, fullScale = 450): number {
  if (e <= 0.5) return 0;
  const t = Math.max(0, Math.min(1, e / fullScale));
  return Math.min(0.66, 0.05 + Math.pow(t, 0.75) * 0.6);
}
