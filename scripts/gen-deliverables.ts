// 生成最终交付物到 deliverables/：
//  1) 阵地伪装网布置图.svg（按最终定下的朝向/高度/层数/支撑点）
//  2) 阵地伪装网布置图.png（2× 光栅化）
//  3) 网面与现地植被匹配结论及厂家选型改进建议.md
//  4) 布置参数.json（结构化交底数据）
// 运行：npm run deliverables
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import {
  createInitialState, createScenarioStartState, VEGETATION, CATALOG,
} from '../src/core/site-data';
import { runAnalysis } from '../src/core/analysis';
import { buildPlanSVG, buildReportMarkdown } from '../src/core/plan';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '..', 'deliverables');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

async function main() {
  // —— 最终定下的工况：朝向 90°、H=2.5m、Z2 已南移 0.6m、三层全启用 ——
  const finalState = createInitialState();
  finalState.workflowStep = 7;
  const z2 = finalState.supports.find((p) => p.id === 'Z2')!;
  z2.z = -3.2;
  finalState.layers = finalState.layers.map((l) => ({ ...l, enabled: true }));

  const startState = createScenarioStartState();
  const [finalAnalysis, beforeAnalysis] = await Promise.all([
    runAnalysis(finalState, VEGETATION),
    runAnalysis(startState, VEGETATION),
  ]);

  const svg = buildPlanSVG(finalState, finalAnalysis);
  const svgPath = path.join(OUT, '阵地伪装网布置图.svg');
  fs.writeFileSync(svgPath, svg, 'utf8');
  console.log('wrote', svgPath, (svg.length / 1024).toFixed(1), 'KB');

  const md = buildReportMarkdown(finalState, finalAnalysis, beforeAnalysis);
  const mdPath = path.join(OUT, '网面与现地植被匹配结论及厂家选型改进建议.md');
  fs.writeFileSync(mdPath, md, 'utf8');
  console.log('wrote', mdPath, (md.length / 1024).toFixed(1), 'KB');

  const params = {
    project: '北区 047 号阵地伪装网布置',
    issuedAt: '2026-12-06',
    coordinateSystem: '独立工程坐标系（X=东, Y=高程, Z=南；单位 m）',
    rig: {
      orientationAzDeg: finalState.yawDeg,
      orientationNote: '网面长边方位 90°（东西走向）',
      heightM: finalState.heightM,
      tiltDeg: finalState.tiltDeg,
      widthM: finalState.widthM,
      depthM: finalState.depthM,
      drapeM: finalState.drapeM,
    },
    supports: finalState.supports.map((s) => {
      const gy = require_terrain(s.x, s.z);
      return {
        id: s.id, role: s.role, x: s.x, z: s.z,
        groundElevationM: Number(gy.toFixed(2)),
        topElevationM: Number((gy + finalState.heightM + s.heightOffset).toFixed(2)),
        poleLengthM: finalState.heightM + s.heightOffset,
        adjustment: s.id === 'Z2' ? '由 (5.60,-3.80) 向南平移 0.60m（PH-03 方位复核后消除 SH-07 顶褶）' : '',
      };
    }),
    layers: finalState.layers.map((l) => ({
      order: l.order, name: l.name, productId: l.productId,
      productName: CATALOG.find((p) => p.id === l.productId)?.name,
      shadeRate: CATALOG.find((p) => p.id === l.productId)?.shadeRate,
      offsetU_m: l.offsetU, offsetV_m: l.offsetV, rotationDeg: l.rotDeg,
    })),
    analysis: {
      initialFoldSH07PenetrationM: beforeAnalysis.folds.find((f) => f.vegId === 'SH-07')?.penetrationM ?? null,
      finalFoldCount: finalAnalysis.headline.foldCount,
      finalMaxPenetrationM: finalAnalysis.headline.maxPenetrationM,
      totalCompactionVolumeM3: Number(finalAnalysis.headline.totalCompactionVolumeM3.toFixed(4)),
      finalStackShadeRate: Number((finalAnalysis.headline.finalShadeRate * 100).toFixed(2)) / 100,
      residualSeamExposurePct: Number(finalAnalysis.headline.seamExposurePct.toFixed(2)),
      layerCoverage: finalAnalysis.layerCoverage.map((c) => ({
        layerId: c.layerId, stackShade: Number((c.stackShade * 100).toFixed(1)) / 100,
        exposurePct: Number((c.exposure * 100).toFixed(2)),
      })),
    },
    photos: [
      { id: 'PH-03', azDeg: 18, station: { x: 0.8, z: 8.6, eyeHeightM: 1.7 }, role: 'SH-07 褶皱复核关键照片' },
    ],
  };
  const jsonPath = path.join(OUT, '布置参数.json');
  fs.writeFileSync(jsonPath, JSON.stringify(params, null, 2), 'utf8');
  console.log('wrote', jsonPath);

  // SVG → PNG（2×）
  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
    headless: true,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1180 }, deviceScaleFactor: 2 });
  await page.goto(`file:///${svgPath.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(OUT, '阵地伪装网布置图.png') });
  await browser.close();
  console.log('wrote PNG (3360x2360)');
  console.log('DELIVERABLES DONE');
}

// 避免在顶部引入地形模块造成循环观感，直接动态取
import { terrainHeight } from '../src/core/terrain';
function require_terrain(x: number, z: number): number { return terrainHeight(x, z); }

main().catch((e) => { console.error(e); process.exit(1); });
