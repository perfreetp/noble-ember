<script>
  import { cursor, view, ui, violations, project } from '../lib/store.js';
  import { fmtStation } from '../lib/geo.js';

  let errCount = 0, warnCount = 0;
  $: {
    errCount = $violations.filter((v) => v.level === 'error').length;
    warnCount = $violations.filter((v) => v.level === 'warn').length;
  }
  const toolLabel = { select: '选择/框选', 'arrow-add': '插入箭头', 'hatch-draw': '绘制导流区', pan: '平移画布' };
  const fx = (v, n = 1) => (Number.isFinite(Number(v)) ? Number(v).toFixed(n) : '—');
</script>

<footer class="statusbar">
  <span class="sb-item"><span class="sb-dot"></span>坐标 <b>{fx($cursor.x)}, {fx($cursor.y)}</b> m</span>
  <span class="sb-item">桩号 <b>{$cursor.inside && Number.isFinite($cursor.s) ? fmtStation($cursor.s) : '—'}</b></span>
  <span class="sb-item">缩放 <b>{fx($view.scale)}</b> px/m</span>
  <span class="sb-item">工具 <b>{toolLabel[$ui.tool] || $ui.tool}</b></span>
  <span class="sb-item">选中 <b>{$ui.selectedIds.length}</b> 项</span>
  <span class="sb-spacer"></span>
  <span class="sb-item">
    标线 {($project.laneMarks.length + $project.hatchAreas.length + $project.arrows.length)} 条 ·
    桩号段 {$project.alignment.segments.length} · 全长 {fmtStation($project.alignment.total)}
  </span>
  {#if errCount > 0}<span class="sb-item sb-err">● 超限错误 {errCount}</span>{/if}
  {#if warnCount > 0}<span class="sb-item sb-warn">● 警告 {warnCount}</span>{/if}
</footer>
