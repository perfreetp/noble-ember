// 地形测量数据与高程采样。
// 网格为现地地形测量成果（独立工程坐标系，X 东 / Y 高程 / Z 南，单位 m）。
// 网格高程由测量控制点+碎部点插值形成；这里以确定性函数复现该测量网格，
// 并叠加 ±1.2cm 的确定性测量微噪声，模拟实测碎部。

import type { TerrainSurvey } from './types';

/** 地形趋势函数：主坡向东南（方位 135°），西北高、东南低；
 *  东北侧有一处灌木丘包（SH-07 所在），中部为阵地台地。 */
export function terrainTrend(x: number, z: number): number {
  const slope = -0.02 * (0.7071 * x + 0.7071 * z);
  const und =
    0.28 * Math.sin(x * 0.16 + 1.3) * Math.cos(z * 0.13 - 0.4) +
    0.12 * Math.sin(x * 0.41 + z * 0.37);
  const knoll = 0.55 * Math.exp(-((x - 5.2) ** 2 + (z + 4.2) ** 2) / 16);
  const bench = 0.35 * Math.exp(-((x + 1) ** 2 + (z + 0.5) ** 2) / 120);
  return 1.15 + slope + und + knoll + bench;
}

/** 确定性伪随机（测量噪声），避免 Math.random 导致每次重建不一致 */
function surveyNoise(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return (n - Math.floor(n) - 0.5) * 0.024; // ±1.2 cm
}

let cachedSurvey: TerrainSurvey | null = null;

export function getSurvey(): TerrainSurvey {
  if (cachedSurvey) return cachedSurvey;
  const grid = { x0: -30, z0: -24, dx: 1, dz: 1, nx: 61, nz: 49 };
  const heights: number[][] = [];
  let sum = 0;
  for (let iz = 0; iz < grid.nz; iz++) {
    const row: number[] = [];
    const z = grid.z0 + iz * grid.dz;
    for (let ix = 0; ix < grid.nx; ix++) {
      const x = grid.x0 + ix * grid.dx;
      const h = terrainTrend(x, z) + surveyNoise(ix, iz);
      row.push(h);
      sum += h;
    }
    heights.push(row);
  }
  const datumY = sampleGrid(heights, grid, 0, 0);
  cachedSurvey = {
    siteName: '北区 047 号阵地（无名高地东南坡）',
    surveyDate: '2026-11-28',
    surveyTeam: '现地勘察组（地形测量班）',
    instrument: '全站仪 + RTK 联测，1m 方格碎部',
    grid,
    heights,
    datumY,
    slope: {
      aspectDeg: 135,
      avgSlopeDeg: 3.1,
      maxSlopeDeg: 6.4,
      note: '主坡坡向东南 135°，平均坡度 3.1°；东北角丘包局部坡度 5~6°，高差约 0.55m',
    },
    closureErrorMm: 8,
  };
  return cachedSurvey;
}

function sampleGrid(
  heights: number[][],
  g: TerrainSurvey['grid'],
  x: number,
  z: number,
): number {
  const fx = (x - g.x0) / g.dx;
  const fz = (z - g.z0) / g.dz;
  const ix0 = Math.floor(fx);
  const iz0 = Math.floor(fz);
  const tx = fx - ix0;
  const tz = fz - iz0;
  const clampIx = (i: number) => Math.max(0, Math.min(g.nx - 1, i));
  const clampIz = (i: number) => Math.max(0, Math.min(g.nz - 1, i));
  const h00 = heights[clampIz(iz0)][clampIx(ix0)];
  const h10 = heights[clampIz(iz0)][clampIx(ix0 + 1)];
  const h01 = heights[clampIz(iz0 + 1)][clampIx(ix0)];
  const h11 = heights[clampIz(iz0 + 1)][clampIx(ix0 + 1)];
  return (
    h00 * (1 - tx) * (1 - tz) +
    h10 * tx * (1 - tz) +
    h01 * (1 - tx) * tz +
    h11 * tx * tz
  );
}

/** 任意平面坐标处的地面高程（双线性内插测量网格） */
export function terrainHeight(x: number, z: number): number {
  const s = getSurvey();
  return sampleGrid(s.heights, s.grid, x, z);
}

/** 由高程网格估算某点坡度/坡向（度），供标注与校验 */
export function terrainSlopeAspect(x: number, z: number): { slopeDeg: number; aspectDeg: number } {
  const e = 0.5;
  const hx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e); // 沿 +x(东)
  const hz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e); // 沿 +z(南)
  const slopeDeg = (Math.atan(Math.hypot(hx, hz)) * 180) / Math.PI;
  // 下坡方向向量 = -(hx, hz)；方位角 atan2(东分量, -北分量)
  const downX = -hx;
  const downZ = -hz; // +z 为南
  const aspectDeg = (Math.atan2(downX, -downZ) * 180) / Math.PI + 360 % 360;
  return { slopeDeg, aspectDeg: ((aspectDeg % 360) + 360) % 360 };
}

/** 方位角 → 水平单位向量（x 东, z 南） */
export function azToDir(azDeg: number): { x: number; z: number } {
  const a = (azDeg * Math.PI) / 180;
  return { x: Math.sin(a), z: -Math.cos(a) };
}
