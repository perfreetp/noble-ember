// 开发辅助：校验示例摆位的干涉对与弹道参数（node scripts/check-seed.ts）
import { NOZZLE_CATALOG } from '../src/data/catalog.ts';
import { createSamplePool, createSeedNozzles } from '../src/data/sample.ts';
import { buildArc, findConflicts } from '../src/lib/arc.ts';

const pool = createSamplePool();
const nozzles = createSeedNozzles();

console.log('== 各喷头弹道参数 ==');
for (const n of nozzles) {
  const m = NOZZLE_CATALOG.find((c) => c.id === n.modelId)!;
  const a = buildArc(n, m, pool);
  console.log(
    `${n.code} ${n.modelId.padEnd(4)} zone=${n.zoneId} pos=(${n.x},${n.z}) hdg=${String(n.heading).padStart(3)} elev=${String(n.elevation).padStart(2)} ` +
      `v=${a.velocity.toFixed(2)} R=${a.actualRange.toFixed(2)} H=${a.peakHeight.toFixed(2)} peakY=${a.peakY.toFixed(2)}`,
  );
}

console.log('\n== 干涉对 (阈值 0.5m) ==');
const conflicts = findConflicts(nozzles, NOZZLE_CATALOG, pool, 0.5);
if (conflicts.length === 0) console.log('无干涉');
for (const c of conflicts) {
  const a = nozzles.find((n) => n.id === c.aId)!;
  const b = nozzles.find((n) => n.id === c.bId)!;
  console.log(
    `${a.code} <-> ${b.code}  minDist=${c.minDistance.toFixed(3)}m  ` +
      `A=(${c.pointA.x.toFixed(2)},${c.pointA.y.toFixed(2)},${c.pointA.z.toFixed(2)}) ` +
      `B=(${c.pointB.x.toFixed(2)},${c.pointB.y.toFixed(2)},${c.pointB.z.toFixed(2)})`,
  );
}

console.log('\n== 0.9m 宽阈值下的邻近对（参考） ==');
const near = findConflicts(nozzles, NOZZLE_CATALOG, pool, 0.9);
for (const c of near) {
  const a = nozzles.find((n) => n.id === c.aId)!;
  const b = nozzles.find((n) => n.id === c.bId)!;
  console.log(`${a.code} <-> ${b.code}  minDist=${c.minDistance.toFixed(3)}m`);
}
