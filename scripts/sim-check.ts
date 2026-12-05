/* 仿真数值/性能/分布校验（Node 下通过 esbuild 打包运行） */
import { buildSeedProject } from '../src/lib/catalog';
import { simulate } from '../src/lib/simulation';
import { buildOptics, illuminanceFromOptics } from '../src/lib/photometry';
import { GRID } from '../src/lib/geometry';

function asciiMap(res: ReturnType<typeof simulate>): void {
  const chars = ' .:-=+*#%@';
  const g = res.grid;
  console.log('\n照度分布图（上=+Z 北，下=-Z 南；字符越亮照度越高，每格 1m）:');
  for (let j = g.nz - 1; j >= 0; j--) {
    const z = g.z0 + j * g.step;
    let row = '';
    for (let i = 0; i < g.nx; i++) {
      const x = g.x0 + i * g.step;
      const e = g.e[j * g.nx + i];
      let ch = chars[Math.min(chars.length - 1, Math.floor((e / 420) * chars.length))];
      // 标注球场/车位边界带
      if (Math.abs(x) <= 14 && Math.abs(z) <= 7) ch = ch === ' ' ? '·' : ch;
      if ((z >= 15 && z <= 20) || (z >= -20 && z <= -15)) ch = ch === ' ' ? '-' : ch;
      row += ch;
    }
    console.log(`${String(z).padStart(4)} ${row}`);
  }
  console.log('      ' + Array.from({ length: g.nx }, (_, i) => (i % 10 === 0 ? String(Math.round(g.x0 + i * g.step) % 10) : ' ')).join(''));
}

const p = buildSeedProject();
console.log(`工程: ${p.name}，灯具 ${p.lamps.length} 盏`);
// 预热（峰值缓存）
simulate(p);
const t0 = performance.now();
const res = simulate(p);
const dt = performance.now() - t0;
console.log(`\n仿真耗时(第二次): ${dt.toFixed(1)} ms（网格 ${res.grid.nx}×${res.grid.nz} = ${res.grid.nx * res.grid.nz} 格）`);
console.log(`总功率 ${res.totalPowerW} W；全场 avg ${res.avgE.toFixed(1)} lx，max ${res.maxE.toFixed(0)} lx`);
console.log(`篮球场: avg ${res.court.avg.toFixed(1)} min ${res.court.min.toFixed(1)} max ${res.court.max.toFixed(0)} U0 ${res.court.u0.toFixed(2)} U1 ${res.court.u1.toFixed(2)} 可读=${res.courtReadable}`);
console.log(`停车位: avg ${res.parking.avg.toFixed(1)} min ${res.parking.min.toFixed(1)} max ${res.parking.max.toFixed(0)} U0 ${res.parking.u0.toFixed(2)} U1 ${res.parking.u1.toFixed(2)} 可读=${res.parkingReadable}`);
console.log(`全场 U0 ${res.overall.u0.toFixed(2)} U1 ${res.overall.u1.toFixed(2)}；眩光 max GI ${res.glareMax.toFixed(2)} ok=${res.glareOk}`);
console.log(`眩光热点 ${res.glareHotspots.length} 处:`);
for (const h of res.glareHotspots) console.log(`  (${h.x.toFixed(1)}, ${h.z.toFixed(1)}) GI=${h.score.toFixed(2)}`);

// 遮挡影响：有/无遮挡的总照度差
const optics = p.lamps.filter((l) => l.enabled).map(buildOptics);
let blockedSum = 0; let openSum = 0; let blockedCells = 0;
for (let j = 0; j < res.grid.nz; j++) {
  const z = res.grid.z0 + j * res.grid.step;
  for (let i = 0; i < res.grid.nx; i++) {
    const x = res.grid.x0 + i * res.grid.step;
    let withOcc = 0, noOcc = 0;
    for (const o of optics) {
      withOcc += illuminanceFromOptics(o, x, z, true);
      noOcc += illuminanceFromOptics(o, x, z, false);
    }
    openSum += noOcc; blockedSum += withOcc;
    if (noOcc - withOcc > 1) blockedCells++;
  }
}
console.log(`\n桥墩遮挡: 遮挡损失总光通量 ${(1 - blockedSum / openSum * 100).toFixed(1)}%，显著暗格 ${blockedCells} 个（共 ${res.grid.nx * res.grid.nz}）`);

asciiMap(res);

console.log('\n单灯统计:');
for (const l of p.lamps) {
  const st = res.lampStats[l.id];
  console.log(`  ${l.code} ${l.modelId.padEnd(16)} P${String(l.powerW).padStart(3)} B${String(l.beamAngle).padStart(3)} H${l.y.toFixed(1)} az${String(Math.round(l.aimAz)).padStart(3)} t${String(Math.round(l.aimTilt)).padStart(2)} | peak ${st.peakE.toFixed(7).padStart(8)} avg ${st.avgE.toFixed(2).padStart(6)} glare ${st.glare.toFixed(2)} cells ${st.litCells}`);
}

// 调优演示：把两个桥墩灯功率降到 90W、俯仰转到 45°
const p2 = buildSeedProject();
for (const l of p2.lamps) {
  if (l.code === 'L-11' || l.code === 'L-12') { l.powerW = 90; l.aimTilt = 48; }
}
const r2 = simulate(p2);
console.log(`\n[调优后] 桥墩灯 90W + 俯仰48°: 眩光 max ${r2.glareMax.toFixed(2)}，热点 ${r2.glareHotspots.length} 处；球场 avg ${r2.court.avg.toFixed(0)} lx U0 ${r2.court.u0.toFixed(2)}；车位 avg ${r2.parking.avg.toFixed(0)} lx U0 ${r2.parking.u0.toFixed(2)}`);
void GRID;
