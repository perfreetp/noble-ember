<script lang="ts">
  import { CURVES } from '../lib/catalog';
  import { curveRelative } from '../lib/photometry';
  import type { CurveId } from '../lib/types';

  export let curveId: CurveId = 'wide';
  export let beamAngle = 80;
  export let compact = false;

  const W = 230;
  const H = 196;
  const cx = 115;
  const cy = 102;
  const R = compact ? 60 : 76;

  const curve = CURVES[curveId] ?? CURVES.wide;

  function point(theta: number, side: 1 | -1, rel: number): [number, number] {
    return [cx + side * R * rel * Math.sin(theta), cy + R * rel * Math.cos(theta)];
  }

  function buildPath(): string {
    const N = 72;
    let d = '';
    for (let i = 0; i <= N; i++) {
      const th = (i / N) * Math.PI;
      const rel = curveRelative(curve, th, beamAngle);
      const [x, y] = point(th, 1, rel);
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
    }
    for (let i = N; i >= 0; i--) {
      const th = (i / N) * Math.PI;
      const rel = curveRelative(curve, th, beamAngle);
      const [x, y] = point(th, -1, rel);
      d += `L${x.toFixed(1)},${y.toFixed(1)} `;
    }
    return d + 'Z';
  }

  $: path = buildPath();
  $: halfBeamRad = (beamAngle / 2) * (Math.PI / 180);
  $: beamR = R * 0.5;
  $: beamRight = point(halfBeamRad, 1, 0.5);
  $: beamLeft = point(halfBeamRad, -1, 0.5);
  $: peakLabel = curve.name;
</script>

<div class="curve-wrap">
  <svg viewBox={`0 0 ${W} ${H}`} class="curve-svg" role="img" aria-label={`${curve.name} 配光曲线`}>
    <!-- 网格同心圆 -->
    {#each [0.25, 0.5, 0.75, 1] as k}
      <circle cx={cx} cy={cy} r={R * k} fill="none" stroke="#22314e" stroke-width="1" stroke-dasharray={k === 1 ? 'none' : '3 3'} />
    {/each}
    <!-- 角度轴线 -->
    <line x1={cx - R} y1={cy} x2={cx + R} y2={cy} stroke="#1c2a45" stroke-width="1" />
    <line x1={cx} y1={cy - R} x2={cx} y2={cy + R} stroke="#1c2a45" stroke-width="1" />
    <!-- 光束角边界（50% 光强） -->
    <line x1={cx} y1={cy} x2={beamRight[0]} y2={beamRight[1]} stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.9" />
    <line x1={cx} y1={cy} x2={beamLeft[0]} y2={beamLeft[1]} stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.9" />
    <!-- 配光曲线 -->
    <path d={path} fill="rgba(56,189,248,0.16)" stroke="#38bdf8" stroke-width="2" stroke-linejoin="round" />
    <!-- 光束边缘点 -->
    <circle cx={beamRight[0]} cy={beamRight[1]} r="3" fill="#fbbf24" />
    <circle cx={beamLeft[0]} cy={beamLeft[1]} r="3" fill="#fbbf24" />
    <!-- 灯轴标记（向下） -->
    <path d={`M${cx - 5},${cy + R + 2} L${cx},${cy + R + 10} L${cx + 5},${cy + R + 2}`} fill="none" stroke="#7f92b3" stroke-width="1.6" />
    <!-- 标签 -->
    <text x={cx} y={cy + R + 22} text-anchor="middle" class="cv-label">0° 光轴</text>
    <text x={cx + R + 2} y={cy + 4} class="cv-label">90°</text>
    <text x={cx - R - 2} y={cy + 4} text-anchor="end" class="cv-label">90°</text>
    <text x={cx} y={cy - R - 6} text-anchor="middle" class="cv-label">180°</text>
  </svg>
  <div class="curve-caption">
    <span class="curve-name">{peakLabel}</span>
    <span class="curve-beam">光束角 {beamAngle}° · 黄虚线为 50% 光强边界</span>
  </div>
</div>

<style>
  .curve-wrap { display: flex; flex-direction: column; gap: 4px; }
  .curve-svg { width: 100%; height: auto; display: block; }
  .cv-label { fill: #7f92b3; font-size: 9.5px; font-family: inherit; }
  .curve-caption { display: flex; flex-direction: column; gap: 2px; }
  .curve-name { font-size: 11.5px; font-weight: 700; color: var(--text-2); }
  .curve-beam { font-size: 10.5px; color: var(--muted); }
</style>
