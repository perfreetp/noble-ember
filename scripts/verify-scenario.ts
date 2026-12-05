// 端到端校验：用应用同一套核心代码验证任务叙述的数值闭环：
//  H=2.5m 时 SH-07 顶褶 -> PH-03 方位对应 -> Z2 南移 0.6m 褶消除
//  -> 三层加密补缝指标 -> manifold 布尔压实 -> 布置图 SVG / 报告 Markdown 生成。
// 运行：npm run verify（manifold-3d 标记 external，由 Node 从 node_modules 加载 wasm）
import {
  createScenarioStartState, createInitialState, VEGETATION,
} from '../src/core/site-data';
import { computeFoldEvents } from '../src/core/rig';
import { runAnalysis } from '../src/core/analysis';
import { buildPlanSVG, buildReportMarkdown } from '../src/core/plan';
import type { RigState } from '../src/core/types';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!cond) failures++;
}

function shiftZ2(s: RigState, m = 0.6): RigState {
  return {
    ...s,
    supports: s.supports.map((p) => (p.id === 'Z2' ? { ...p, z: Math.round((p.z + m) * 100) / 100 } : p)),
  };
}

async function main() {
  // —— 工况 A：事故起点（H=2.5，Z2 原位，仅主网）——
  const start = createScenarioStartState();
  const foldsBefore = computeFoldEvents(start, VEGETATION);
  const shBefore = foldsBefore.find((f) => f.vegId === 'SH-07')!;
  console.log('\n[初始工况] H=2.5 Z2=(5.60,-3.80) 仅 L1');
  console.log('  SH-07:', JSON.stringify({ status: shBefore.status, pen: shBefore.penetrationM.toFixed(3), ridge: shBefore.ridgeAmpM.toFixed(3), covered: shBefore.covered }));
  check('初始 SH-07 判定为 fold（顶起褶）', shBefore.status === 'fold', `status=${shBefore.status}`);
  check('初始侵入量在 0.15~0.60m 之间', shBefore.penetrationM > 0.15 && shBefore.penetrationM < 0.6, `pen=${shBefore.penetrationM.toFixed(3)}`);
  check('褶脊幅 >= 0.15m', shBefore.ridgeAmpM >= 0.15, `ridge=${shBefore.ridgeAmpM.toFixed(3)}`);
  const foldCountBefore = foldsBefore.filter((f) => f.status === 'fold').length;
  console.log('  全场 fold 事件:', foldsBefore.filter((f) => f.status === 'fold').map((f) => `${f.vegId}(${f.penetrationM.toFixed(2)})`).join(', ') || '无');

  const aBefore = await runAnalysis(start, VEGETATION);
  const shCompBefore = aBefore.compactions.find((c) => c.vegId === 'SH-07')!;
  console.log(`  manifold: ${aBefore.computeMs}ms; SH-07 压实体积=${shCompBefore.overlapVolumeM3.toFixed(5)} m³ 接触面积=${shCompBefore.contactAreaM2.toFixed(2)} m² 交集顶点=${shCompBefore.positions?.length ?? 0}`);
  check('manifold 分析成功返回', aBefore.ready && aBefore.heat.values.length === 96 * 64);
  check('初始 SH-07 存在 manifold 交集（压实/侵入区）', shCompBefore.overlapVolumeM3 > 0 || (shCompBefore.positions?.length ?? 0) > 0,
    `vol=${shCompBefore.overlapVolumeM3.toFixed(6)}`);
  check('单层综合遮光率 ≈ 0.90', Math.abs(aBefore.headline.finalShadeRate - 0.9) < 0.01, `shade=${aBefore.headline.finalShadeRate.toFixed(3)}`);

  // —— 工况 B：仅 Z2 南移 0.6（验证规定动作消褶）——
  const shifted = shiftZ2(start);
  const foldsAfterShift = computeFoldEvents(shifted, VEGETATION);
  const shAfter = foldsAfterShift.find((f) => f.vegId === 'SH-07')!;
  console.log('\n[Z2 南移 0.6m 后] Z2=(5.60,-3.20)');
  console.log('  SH-07:', JSON.stringify({ status: shAfter.status, pen: shAfter.penetrationM.toFixed(3), covered: shAfter.covered }));
  check('南移后 SH-07 不再是 fold', shAfter.status !== 'fold', `status=${shAfter.status}`);
  check('南移后全场无 fold 事件', foldsAfterShift.every((f) => f.status !== 'fold'),
    `folds=${foldsAfterShift.filter((f) => f.status === 'fold').map((f) => f.vegId).join(',') || 'none'}`);

  // —— 工况 C：最终方案（南移 + 三层全启用）——
  const finalState = createInitialState();
  finalState.workflowStep = 7;
  const z2 = finalState.supports.find((p) => p.id === 'Z2')!;
  z2.z = -3.2;
  finalState.layers = finalState.layers.map((l) => ({ ...l, enabled: true }));
  const aFinal = await runAnalysis(finalState, VEGETATION);
  console.log('\n[最终方案] 朝向', finalState.yawDeg, 'H', finalState.heightM, '层数', finalState.layers.length);
  console.log('  逐层:', aFinal.layerCoverage.map((c) => `${c.name.split(' · ')[0]} 遮光${(c.stackShade * 100).toFixed(1)}% 露缝${(c.exposure * 100).toFixed(2)}%`).join(' | '));
  console.log(`  headline: fold=${aFinal.headline.foldCount} maxPen=${aFinal.headline.maxPenetrationM.toFixed(3)} compVol=${aFinal.headline.totalCompactionVolumeM3.toFixed(4)} shade=${(aFinal.headline.finalShadeRate * 100).toFixed(2)}% exposure=${aFinal.headline.seamExposurePct.toFixed(2)}%`);
  check('最终方案褶皱数为 0', aFinal.headline.foldCount === 0);
  check('三层累计遮光率 > 98%', aFinal.headline.finalShadeRate > 0.98, `shade=${aFinal.headline.finalShadeRate.toFixed(4)}`);
  check('三层后残余露缝率 < 3%', aFinal.headline.seamExposurePct < 3, `exposure=${aFinal.headline.seamExposurePct.toFixed(2)}%`);
  check('加层后露缝率单调下降',
    aFinal.layerCoverage[0].exposure > aFinal.layerCoverage[1].exposure &&
    aFinal.layerCoverage[1].exposure >= aFinal.layerCoverage[2].exposure,
    aFinal.layerCoverage.map((c) => c.exposure.toFixed(4)).join(' > '));
  const compCount = aFinal.compactions.filter((c) => c.positions && c.positions.length > 0).length;
  console.log(`  manifold 压实高亮网格要素数: ${compCount}/${VEGETATION.length}`);
  check('manifold 为多株植被生成交集网格', compCount >= 3, `count=${compCount}`);

  // —— 交付物生成 ——
  const svg = buildPlanSVG(finalState, aFinal);
  check('布置图 SVG 生成且含标题/朝向/支撑点/层数',
    svg.includes('伪装网布置图') && svg.includes('90°') && svg.includes('Z2') && svg.includes('加密层'),
    `svg ${(svg.length / 1024).toFixed(1)}KB`);
  check('布置图标注 Z2 南移轨迹', svg.includes('南移 0.60 m') || svg.includes('南移 0.6 m'));
  const md = buildReportMarkdown(finalState, aFinal, aBefore);
  check('匹配报告含结论/评分/厂家建议/照片索引',
    md.includes('匹配结论') && md.includes('GF-Ⅲ') && md.includes('PH-03') && md.includes('选型改进'),
    `md ${(md.length / 1024).toFixed(1)}KB`);

  console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'} (初始 fold 数=${foldCountBefore})`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
