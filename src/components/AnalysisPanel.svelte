<script lang="ts">
  import { simResult, project, selectedId, selectLamp, viewTab, requestFocus, pushToast } from '../lib/store';
  import { exportCsv, exportJson } from '../lib/exporter';
  import { CATALOG_MAP, CURVES } from '../lib/catalog';

  function pct(v: number): string {
    return `${Math.round(v * 100)}%`;
  }

  function scoreClass(ok: boolean, warn?: boolean): string {
    if (ok) return 'pass';
    if (warn) return 'warn';
    return 'fail';
  }

  function locate(x: number, z: number, score: number) {
    requestFocus(x, z);
    pushToast('info', `视角已定位到眩光热点 (${x.toFixed(1)}, ${z.toFixed(1)}) · GI ${Math.round(score * 100)}`);
  }

  function editLamp(id: string) {
    selectLamp(id);
    viewTab.set('edit');
  }

  function doExportCsv() {
    exportCsv($project, $simResult);
    pushToast('success', '施工清单 CSV 已导出（含点位 / 光束角 / 安装高度 / 采购汇总）');
  }

  function doExportJson() {
    exportJson($project);
    pushToast('success', '工程 JSON 已导出，可用于存档或复算');
  }

  $: s = $simResult;
</script>

<div class="panel-scroll">
  {#if s}

    <!-- 总览 KPI -->
    <div class="kpi-grid">
      <div class="kpi {s.courtReadable ? 'good' : 'bad'}">
        <div class="k">篮球场平均照度</div>
        <div class="v">{Math.round(s.court.avg)}<small> lx</small></div>
        <div class="sub">U0 均匀度 {s.court.u0.toFixed(2)}（目标≥0.50）</div>
      </div>
      <div class="kpi {s.parkingReadable ? 'good' : 'bad'}">
        <div class="k">停车位平均照度</div>
        <div class="v">{Math.round(s.parking.avg)}<small> lx</small></div>
        <div class="sub">U0 {s.parking.u0.toFixed(2)}（目标≥0.40）</div>
      </div>
      <div class="kpi accent">
        <div class="k">全场峰值 / 平均</div>
        <div class="v">{Math.round(s.maxE)}<small> / {Math.round(s.avgE)} lx</small></div>
        <div class="sub">全场 U0 {s.overall.u0.toFixed(2)} · U1 {s.overall.u1.toFixed(2)}</div>
      </div>
      <div class="kpi {s.glareOk ? 'good' : 'bad'}">
        <div class="k">最大眩光指数 GI</div>
        <div class="v">{Math.round(s.glareMax * 100)}<small> / 100</small></div>
        <div class="sub">强眩光热点 {s.glareHotspots.length} 处（阈值 55）</div>
      </div>
    </div>

    <!-- 达标校验 -->
    <div class="panel-section">
      <div class="section-head">划线可见度 / 合规校验</div>
      <div class="section-body" style="gap:7px;">
        <div class="compliance-item">
          <span class={`ci-icon ${scoreClass(s.court.avg >= 200 && s.court.u0 >= 0.5)}`}>
            {s.court.avg >= 200 && s.court.u0 >= 0.5 ? '✓' : '!'}
          </span>
          <div class="ci-text">
            <div class="ci-t">篮球场划线可辨识</div>
            <div class="ci-s">平均 {Math.round(s.court.avg)} lx ≥ 200 · 最低 {Math.round(s.court.min)} lx · U0 {s.court.u0.toFixed(2)}</div>
          </div>
        </div>
        <div class="compliance-item">
          <span class={`ci-icon ${scoreClass(s.parking.avg >= 30 && s.parking.u0 >= 0.4)}`}>
            {s.parking.avg >= 30 && s.parking.u0 >= 0.4 ? '✓' : '!'}
          </span>
          <div class="ci-text">
            <div class="ci-t">停车位线可辨识</div>
            <div class="ci-s">平均 {Math.round(s.parking.avg)} lx ≥ 30 · 最低 {Math.round(s.parking.min)} lx · U0 {s.parking.u0.toFixed(2)}</div>
          </div>
        </div>
        <div class="compliance-item">
          <span class={`ci-icon ${scoreClass(s.glareOk)}`}>{s.glareOk ? '✓' : '!'}</span>
          <div class="ci-text">
            <div class="ci-t">眩光控制</div>
            <div class="ci-s">GI 峰值 {Math.round(s.glareMax * 100)}（&lt;55 可控）；红色标记为强眩光区</div>
          </div>
        </div>
        <div class="compliance-item">
          <span class="ci-icon pass">⚡</span>
          <div class="ci-text">
            <div class="ci-t">总安装功率</div>
            <div class="ci-s">{s.totalPowerW} W · {$project.lamps.filter((l) => l.enabled).length} 盏启用 / {$project.lamps.length} 盏总数</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 眩光热点 -->
    <div class="panel-section">
      <div class="section-head">眩光强区定位 <span class="count">{s.glareHotspots.length}</span></div>
      <div class="section-body" style="gap:7px;">
        {#if s.glareHotspots.length === 0}
          <div class="section-hint" style="text-align:center;padding:6px 0;">
            当前无超过阈值的眩光热点。可在「单灯编辑」中调整朝向 / 功率后复查。
          </div>
        {:else}
          {#each s.glareHotspots as h, i}
            <div class="hotspot-row">
              <span class="hs-rank">{i + 1}</span>
              <div class="hs-info">
                <div class="hs-coord">X {h.x.toFixed(1)} · Z {h.z.toFixed(1)} m</div>
                <div class="hs-bar"><i style={`width:${Math.round(h.score * 100)}%`}></i></div>
              </div>
              <span class="hs-score">{Math.round(h.score * 100)}</span>
              <button class="btn btn-sm" on:click={() => locate(h.x, h.z, h.score)}>定位</button>
            </div>
          {/each}
          <div class="section-hint">调整手段：把相关灯的俯仰角转离热点、收窄光束角、降低功率，或改用蝙蝠翼/非对称配光；热力与红色眩光场会实时收敛。</div>
        {/if}
      </div>
    </div>

    <!-- 全部灯具总表 -->
    <div class="panel-section">
      <div class="section-head">全部灯具参数总表</div>
      <div class="table-wrap">
        <table class="analysis-table">
          <thead>
            <tr>
              <th>编号</th><th>型号</th><th>W</th><th>光束</th><th>H(m)</th><th>方位/俯仰</th><th>峰值lx</th><th>GI</th>
            </tr>
          </thead>
          <tbody>
            {#each [...$project.lamps].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })) as l}
              <tr
                class="lamp-row-table"
                class:selected={$selectedId === l.id}
                on:click={() => selectLamp(l.id)}
                on:dblclick={() => editLamp(l.id)}
                title="单击选中，双击进入编辑"
              >
                <td style="color:var(--accent);font-weight:800;">{l.code}</td>
                <td>{CATALOG_MAP[l.modelId]?.name.split(' ').slice(-1)[0] ?? l.modelId}</td>
                <td>{l.powerW}</td>
                <td>{l.beamAngle}°</td>
                <td>{l.y.toFixed(1)}</td>
                <td>{Math.round(l.aimAz)}°/{Math.round(l.aimTilt)}°</td>
                <td>{s.lampStats[l.id] ? Math.round(s.lampStats[l.id].peakE) : '—'}</td>
                <td style="color:{(s.lampStats[l.id]?.glare ?? 0) >= 0.55 ? 'var(--danger)' : (s.lampStats[l.id]?.glare ?? 0) >= 0.3 ? 'var(--warn)' : 'var(--ok)'};font-weight:700;">
                  {s.lampStats[l.id] ? Math.round(s.lampStats[l.id].glare * 100) : '—'}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="section-body" style="padding-top:0;">
        <button class="btn btn-sm btn-block" on:click={() => { if ($selectedId) editLamp($selectedId); else pushToast('info', '先在表中或画面里选择一盏灯'); }}>
          编辑选中灯参数
        </button>
      </div>
    </div>

    <!-- 导出 -->
    <div class="panel-section">
      <div class="section-head">交付施工 / 采购</div>
      <div class="section-body export-box">
        <button class="btn btn-ok btn-block" on:click={doExportCsv}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
          导出施工点位清单 CSV
        </button>
        <button class="btn btn-block" on:click={doExportJson}>导出工程 JSON（存档 / 复算）</button>
        <div class="export-note">
          CSV 含每盏灯的施工编号、型号、功率、光束角、配光曲线、色温、<b>安装高度、X/Z 坐标、瞄准方位角与俯仰角</b>，并附按型号聚合的采购数量与预算汇总及设计校验摘要，可用 Excel 直接打开发给施工方。
        </div>
      </div>
    </div>
  {/if}
</div>
