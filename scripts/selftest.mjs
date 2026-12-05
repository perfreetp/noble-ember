// 核心逻辑自检：node scripts/selftest.mjs
import assert from 'node:assert';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createDemoProject, checkProject, seamReport, chainJoints, projectFromImport, laneGeometry } from '../src/lib/model.js';
import { hatchSegments, nearestStation, fmtStation, pointAtStation } from '../src/lib/geo.js';
import { buildLayoutSvg } from '../src/lib/exporter.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
const ok = (name, cond) => { assert.ok(cond, `FAIL: ${name}`); console.log(`  ✓ ${name}`); passed++; };

console.log('1) 示例工程构建');
const p = createDemoProject();
ok('5 个桩号段', p.alignment.segments.length === 5);
ok('全长约 496m', Math.abs(p.alignment.total - 496) < 12, `total=${p.alignment.total}`);
ok('15 条车道线', p.laneMarks.length === 15);
ok('3 个导流区', p.hatchAreas.length === 3);
ok('6 个箭头', p.arrows.length === 6);
console.log('   段桩号:', p.alignment.segments.map(s => `${s.name}[${s.s0.toFixed(0)}~${s.s1.toFixed(0)}]`).join(' '));

console.log('2) 桩号/切线');
const q = pointAtStation(p.alignment, 0);
ok('起点切线朝 -y (angle≈-90°)', Math.abs(q.angle + Math.PI / 2) < 0.02, `angle=${q.angle}`);
const ns = nearestStation(p.alignment, p.alignment.points[200]);
ok('最近桩号反查误差 < 0.5m', ns.d < 0.5, `d=${ns.d}`);
ok('桩号格式', fmtStation(123.45).startsWith('K0+123.45'), fmtStation(123.45));

console.log('3) 规范校验预置超限');
const vios = checkProject(p);
const codes = vios.map(v => v.code);
ok('检出线宽不足', codes.includes('lane-width-low'), codes.join(','));
ok('检出虚线间隔过小', codes.includes('dash-gap'), codes.join(','));
ok('检出斜纹间距超限', codes.includes('hatch-spacing'), codes.join(','));
ok('检出斜纹倾角警告', codes.includes('hatch-angle'), codes.join(','));
const widthV = vios.find(v => v.code === 'lane-width-low');
ok('线宽超限带桩号', /K0\+\d+/.test(widthV.stationText), widthV.stationText);
console.log('   违规项:', vios.map(v => `[${v.level}]${v.code}@${v.stationText}`).join(' | '));

console.log('4) 斜纹裁剪');
const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
const hs45 = hatchSegments(square, 45, 1);
ok('45°/间距1 生成多条斜纹', hs45.length >= 8, `n=${hs45.length}`);
for (const s of hs45) {
  const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2;
  ok('斜纹中点在多边形内附近', mx >= -0.01 && mx <= 10.01 && my >= -0.01 && my <= 10.01);
  break;
}
const hs0 = hatchSegments(square, 0, 2);
ok('0° 水平斜纹覆盖', hs0.length >= 4, `n=${hs0.length}`);

console.log('5) 接缝分析与接头补顺');
const seams = seamReport(p);
const circleSeam = seams.filter(r => r.junctionSegId === 'seg-circle');
ok('圆曲线接缝有 3 条链', circleSeam.length === 3);
const moved = circleSeam.find(r => r.chainId === 'divider');
ok('预置平移被接缝 Δ 捕获 (≈0.97m)', moved && moved.delta > 0.8, `delta=${moved?.delta}`);
const joints = chainJoints(p);
const badJoint = joints.find(j => j.gap > 0.1);
ok('存在需自动补顺的接头', !!badJoint, `joints=${joints.length}, maxGap=${Math.max(...joints.map(j => j.gap)).toFixed(2)}`);
const geom = laneGeometry(p, p.laneMarks.find(m => m.id === 'lane-seg-circle-divider'));
ok('圆曲线分段几何点数 > 100', geom.length > 100, `n=${geom.length}`);

console.log('6) 控制点导入');
const sample = JSON.parse(await readFile(join(root, 'public/sample-control-points.json'), 'utf8'));
const imp = projectFromImport(sample);
ok('导入后段数 = 控制点数-1', imp.alignment.segments.length === sample.controlPoints.length - 1);
ok('导入生成车道线', imp.laneMarks.length === imp.alignment.segments.length * 3);
ok('导入生成箭头', imp.arrows.length === imp.alignment.segments.length);
const impVios = checkProject(imp);
ok('导入工程默认无超限', impVios.length === 0, impVios.map(v => v.message).join(';'));

console.log('7) SVG 出图');
const svg = buildLayoutSvg(p, vios, { segmentOnly: false });
ok('SVG 以 svg 开头', svg.startsWith('<svg'));
ok('含标题', svg.includes('立交匝道标线布置图'));
ok('含线宽标注', svg.includes('线宽0.09') || svg.includes('线宽0.15'));
ok('含斜纹参数标注', svg.includes('α=45°') && svg.includes('间距1.10'));
ok('含箭头桩号标注', svg.includes('箭头 K0+'));
ok('含超限清单', svg.includes('超限清单'));
const segSvg = buildLayoutSvg(p, vios, { segmentOnly: true, segmentId: 'seg-circle' });
ok('分段 SVG 正常生成', segSvg.includes('圆曲线段') || segSvg.length > 10000);
console.log(`   SVG 全长 ${(svg.length / 1024).toFixed(1)} KB / 分段 ${(segSvg.length / 1024).toFixed(1)} KB`);

console.log(`\n全部通过：${passed} 项断言`);
