<script>
  import { get } from 'svelte/store';
  import {
    project, ui, violations, selectedMarks, canvasApi,
    importJsonText, loadDemo, updateMark, deleteMarks,
    setLayerState, setOverlay, selectSegment, selectOnly,
    setSelectedWidth, resetJunctionShift, resetAllShifts, toast
  } from '../lib/store.js';
  import { seamReport } from '../lib/model.js';
  import { tangentAtStation, fmtStation, fmtRange } from '../lib/geo.js';
  import { downloadSvg } from '../lib/exporter.js';

  let fileInput;
  let groupWidth = 0.15;
  let specOpen = false;

  $: sel = $selectedMarks[0];
  $: seamRows = seamReport($project).filter((r) => r.junctionSegId === $ui.overlay.segId);
  $: arrowAngle = sel && sel.kind === 'arrow' ? ((tangentAtStation($project.alignment, sel.s) * 180) / Math.PI) : 0;
  $: errTotal = $violations.filter((v) => v.level === 'error').length;

  function onFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    f.text().then((t) => importJsonText(t));
    e.target.value = '';
  }

  function setName(e) {
    const p = get(project);
    p.name = e.target.value;
    project.set(p);
  }

  function patchMark(patch) {
    if (sel) updateMark(sel.id, patch);
  }
  function num(e, key, target) {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) (target || sel) && updateMark(sel.id, { [key]: v });
  }
  function setSpec(key, e) {
    const v = parseFloat(e.target.value);
    if (!Number.isFinite(v)) return;
    const p = get(project);
    p.spec[key] = v;
    project.set(p);
  }

  function locateViolation(v) {
    if (v.markId) {
      selectOnly([v.markId]);
      canvasApi.focusMark(v.markId);
    } else {
      const seg = $project.alignment.segments.find((s) => v.s0 >= s.s0 - 1 && v.s0 <= s.s1 + 1);
      if (seg) { selectSegment(seg.id); canvasApi.focusSegment(seg.id); }
    }
  }

  function pickSegment(seg) {
    selectSegment(seg.id);
    if ($ui.overlay.enabled) setOverlay({ segId: seg.id });
    canvasApi.focusSegment(seg.id);
  }

  function exportSegment() {
    downloadSvg($project, $violations, { segmentOnly: true, segmentId: $ui.selectedSegmentId });
    toast('已导出当前桩号段布置图');
  }
  function exportFull() {
    downloadSvg($project, $violations, { segmentOnly: false });
    toast('已导出全线布置图');
  }
  function exportJson() {
    const blob = new Blob([JSON.stringify($project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${$project.name || '匝道工程'}.json`;
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 400);
    toast('工程 JSON 已导出');
  }

  const layerRows = [
    { key: 'lane', name: '车道线层', color: '#f8fafc', ring: '#94a3b8', icon: 'lane' },
    { key: 'guide', name: '导流线层', color: '#f8fafc', ring: '#c026d3', icon: 'hatch' },
    { key: 'arrow', name: '导向箭头层', color: '#f8fafc', ring: '#16a34a', icon: 'arrow' }
  ];
  function layerCount(key) {
    if (key === 'lane') return $project.laneMarks.length;
    if (key === 'guide') return $project.hatchAreas.length;
    return $project.arrows.length;
  }
  function deltaClass(d) { return d < 0.05 ? 'delta-ok' : d < 0.3 ? 'delta-warn' : 'delta-bad'; }
  const specFields = [
    ['laneWidthMin', '线宽下限 m', 0.01], ['laneWidthMax', '线宽上限 m', 0.01],
    ['dashLenMin', '虚线段长下限', 0.1], ['dashLenMax', '虚线段长上限', 0.1],
    ['gapLenMin', '虚线间隔下限', 0.1], ['gapLenMax', '虚线间隔上限', 0.1],
    ['hatchSpacingMin', '斜纹间距下限', 0.01], ['hatchSpacingMax', '斜纹间距上限', 0.01],
    ['hatchAngleMin', '斜纹倾角下限°', 1], ['hatchAngleMax', '斜纹倾角上限°', 1],
    ['arrowLengthMin', '箭头长度下限', 0.1], ['arrowLengthMax', '箭头长度上限', 0.1],
    ['arrowWidthMin', '箭头杆宽下限', 0.01], ['arrowWidthMax', '箭头杆宽上限', 0.01],
    ['laneSpacingMin', '车道宽度下限', 0.1]
  ];
</script>

<aside class="sidebar">
  <div class="sidebar-scroll">

    <!-- 工程与导入 -->
    <section class="card">
      <div class="card-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="2"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>
        <h2>工程与控制点</h2>
      </div>
      <div class="card-body">
        <div class="field">
          <label>工程名称</label>
          <input type="text" value={$project.name} on:input={setName} />
        </div>
        <div class="field-row">
          <div class="field"><label>中心线全长</label><input type="text" value={fmtStation($project.alignment.total)} disabled /></div>
          <div class="field"><label>桩号段</label><input type="text" value={$project.alignment.segments.length + ' 段'} disabled /></div>
          <div class="field"><label>标线</label><input type="text" value={$project.laneMarks.length + $project.hatchAreas.length + $project.arrows.length + ' 条'} disabled /></div>
        </div>
        <div class="btn-row">
          <button class="btn primary" on:click={() => fileInput.click()}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0L8 8m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2"/></svg>
            导入控制点 JSON
          </button>
          <input bind:this={fileInput} type="file" accept=".json,application/json" on:change={onFile} />
          <button class="btn" on:click={loadDemo}>载入示例匝道</button>
        </div>
        <div class="btn-row">
          <a class="btn" href="/sample-control-points.json" download="控制点示例.json" style="text-decoration:none;flex:1">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16"/></svg>
            下载导入模板
          </a>
          <button class="btn" on:click={exportJson}>导出工程 JSON</button>
        </div>
        <div class="empty-hint" style="padding:8px 10px;font-size:11px;line-height:1.7">
          JSON 格式：<b>controlPoints: [[x,y],…]</b>（中心线控制点，相邻点自动分段），可选 <b>curbs.left/right</b> 路缘控制点、<b>spec</b> 限值。
        </div>
      </div>
    </section>

    <!-- 桩号分段 -->
    <section class="card">
      <div class="card-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h10"/><circle cx="18" cy="18" r="2.4"/></svg>
        <h2>桩号分段</h2><span class="count">点击定位高亮</span>
      </div>
      <div class="card-body">
        <div class="seg-list">
          {#each $project.alignment.segments as seg (seg.id)}
            <button class="seg-item {$ui.selectedSegmentId === seg.id ? 'active' : ''}" on:click={() => pickSegment(seg)}>
              <span class="seg-kind kind-{seg.kind}">
                {seg.kind === 'straight' ? '直线' : seg.kind === 'transition' ? '缓和' : seg.kind === 'circle' ? '圆曲' : '导入'}
              </span>
              <span class="seg-info">
                <span class="seg-name">{seg.name}</span>
                <span class="seg-range">{fmtRange(seg.s0, seg.s1)}</span>
              </span>
              <span class="seg-len">{(seg.s1 - seg.s0).toFixed(1)}m</span>
            </button>
          {/each}
        </div>
      </div>
    </section>

    <!-- 图层 -->
    <section class="card">
      <div class="card-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="2"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>
        <h2>图层管理</h2><span class="count">显隐 / 锁定</span>
      </div>
      <div class="card-body">
        {#each layerRows as row}
          <div class="layer-row">
            <span class="layer-dot" style="background:{row.color};border-color:{row.ring}"></span>
            <span class="layer-name">{row.name}<span class="layer-meta"> · {layerCount(row.key)} 项</span></span>
            <button
              class="icon-btn {$ui.layers[row.key].visible ? 'on' : ''}"
              title={$ui.layers[row.key].visible ? '隐藏图层' : '显示图层'}
              on:click={() => setLayerState(row.key, { visible: !$ui.layers[row.key].visible })}
            >
              {#if $ui.layers[row.key].visible}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>
              {:else}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A9.7 9.7 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4M6.2 6.2A16.6 16.6 0 002 12s3.5 7 10 7a9.6 9.6 0 004.2-.9"/></svg>
              {/if}
            </button>
            <button
              class="icon-btn {$ui.layers[row.key].locked ? 'locked' : ''}"
              title={$ui.layers[row.key].locked ? '解锁图层（可拖动）' : '锁定图层（防止误拖）'}
              on:click={() => setLayerState(row.key, { locked: !$ui.layers[row.key].locked })}
            >
              {#if $ui.layers[row.key].locked}
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>
              {:else}
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 017.5-2"/></svg>
              {/if}
            </button>
          </div>
        {/each}
        <div class="empty-hint" style="padding:7px 10px;font-size:11px">锁定后该层标线不响应点击与拖拽，框选也会跳过；隐藏后不参与命中与导出显示。</div>
      </div>
    </section>

    <!-- 选中属性 -->
    <section class="card">
      <div class="card-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="2"><path d="M4 20l4-1L20 8l-4-4L4 15z"/></svg>
        <h2>选中属性</h2>
        {#if $ui.selectedIds.length === 1}<span class="count">单项编辑</span>{:else if $ui.selectedIds.length > 1}<span class="count">组 {$ui.selectedIds.length} 项</span>{/if}
      </div>
      <div class="card-body">
        {#if $ui.selectedIds.length === 0}
          <div class="empty-hint">
            在画布上<b>点击标线</b>查看与编辑参数；<br />在空白处<b>按住左键框选</b>可批量选择。<br />
            车道线可拖青色端点改起终点，导流区可拖黄色顶点改边界，箭头拖动时自动沿曲线转向。
          </div>
        {:else if $ui.selectedIds.length === 1 && sel}
          {#if sel.kind === 'lane'}
            <span class="tag tag-lane">车道线 · {sel.chainLabel}</span>
            <div class="field"><label>名称</label><input type="text" value={sel.name} on:input={(e) => patchMark({ name: e.target.value })} /></div>
            <div class="field-row">
              <div class="field"><label>起点桩号 (m)</label><input type="number" step="0.1" value={sel.s0} on:input={(e) => num(e, 's0')} /></div>
              <div class="field"><label>终点桩号 (m)</label><input type="number" step="0.1" value={sel.s1} on:input={(e) => num(e, 's1')} /></div>
            </div>
            <div class="field-row">
              <div class="field"><label>侧向偏移 (m)</label><input type="number" step="0.1" value={sel.offset} on:input={(e) => num(e, 'offset')} /></div>
              <div class="field"><label>线宽 (m)</label><input type="number" step="0.01" min="0.05" value={sel.width} on:input={(e) => num(e, 'width')} /></div>
            </div>
            <div class="field">
              <label>线型</label>
              <select value={sel.lineType} on:change={(e) => patchMark({ lineType: e.target.value })}>
                <option value="solid">实线</option>
                <option value="dashed">虚线</option>
              </select>
            </div>
            {#if sel.lineType === 'dashed'}
              <div class="field-row">
                <div class="field"><label>线段长 (m)</label><input type="number" step="0.1" value={sel.dashLen} on:input={(e) => num(e, 'dashLen')} /></div>
                <div class="field"><label>间隔 (m)</label><input type="number" step="0.1" value={sel.gapLen} on:input={(e) => num(e, 'gapLen')} /></div>
              </div>
            {/if}
            <div class="rel-tangent">所属段：{sel.segmentName}（{fmtRange(sel.s0, sel.s1)}）</div>
          {:else if sel.kind === 'hatch'}
            <span class="tag tag-guide">导流线 · 渠化区域</span>
            <div class="field"><label>名称</label><input type="text" value={sel.name} on:input={(e) => patchMark({ name: e.target.value })} /></div>
            <div class="field">
              <label>斜纹角度 <span class="val">{sel.angle}°</span></label>
              <input type="range" min="0" max="180" step="1" value={sel.angle} on:input={(e) => patchMark({ angle: parseFloat(e.target.value) })} />
            </div>
            <div class="field">
              <label>斜纹间距 <span class="val">{sel.spacing.toFixed(2)} m</span></label>
              <input type="range" min="0.1" max="2" step="0.01" value={sel.spacing} on:input={(e) => patchMark({ spacing: parseFloat(e.target.value) })} />
            </div>
            <div class="field-row">
              <div class="field"><label>斜纹线宽 (m)</label><input type="number" step="0.01" value={sel.lineWidth} on:input={(e) => num(e, 'lineWidth')} /></div>
              <div class="field"><label>边界顶点</label><input type="text" value={sel.boundary.length + ' 个（画布拖拽）'} disabled /></div>
            </div>
          {:else if sel.kind === 'arrow'}
            <span class="tag tag-arrow">导向箭头</span>
            <div class="field"><label>名称</label><input type="text" value={sel.name} on:input={(e) => patchMark({ name: e.target.value })} /></div>
            <div class="field-row">
              <div class="field"><label>桩号 (m)</label><input type="number" step="0.1" value={sel.s} on:input={(e) => num(e, 's')} /></div>
              <div class="field"><label>横向偏移 (m)</label><input type="number" step="0.1" value={sel.offset} on:input={(e) => num(e, 'offset')} /></div>
            </div>
            <div class="field-row">
              <div class="field"><label>箭头长度 (m)</label><input type="number" step="0.1" value={sel.length} on:input={(e) => num(e, 'length')} /></div>
              <div class="field"><label>杆宽 (m)</label><input type="number" step="0.01" value={sel.width} on:input={(e) => num(e, 'width')} /></div>
            </div>
            <div class="rel-tangent">该点切线方向：<b style="color:#0369a1">{arrowAngle.toFixed(1)}°</b>（拖动箭头到缓和曲线上自动转向）</div>
          {/if}
          <button class="btn danger" on:click={() => deleteMarks([sel.id])}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>
            删除该标线
          </button>
        {:else}
          <div class="field">
            <label>组统一线宽 (m) — 车道线/导流线/箭头杆</label>
            <div class="field-row">
              <input type="number" step="0.01" min="0.05" bind:value={groupWidth} />
              <button class="btn primary" style="flex:0 0 auto" on:click={() => setSelectedWidth(groupWidth)}>应用</button>
            </div>
            <div class="btn-row" style="margin-top:2px">
              <button class="btn sm" on:click={() => setSelectedWidth(0.15)}>0.15 标准</button>
              <button class="btn sm" on:click={() => setSelectedWidth(0.20)}>0.20 加宽</button>
            </div>
          </div>
          <div class="empty-hint" style="padding:8px 10px;font-size:11px">
            直接拖动组内任一标线可整体平移；相邻段落接头会自动补顺（贝塞尔过渡带 + 变宽 taper）。<br />
            方向键微调 0.5m（Shift 为 2m）。
          </div>
          <button class="btn danger" on:click={() => deleteMarks($ui.selectedIds)}>删除所选 {$ui.selectedIds.length} 项</button>
        {/if}
      </div>
    </section>

    <!-- 合规校验 -->
    <section class="card">
      <div class="card-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={errTotal ? '#dc2626' : '#15803d'} stroke-width="2"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M9 12l2 2 4-4"/></svg>
        <h2>规范校验</h2>
        <span class="count" style={errTotal ? 'color:#dc2626;background:#fef2f2' : ''}>{$violations.length} 项待处理</span>
      </div>
      <div class="card-body">
        {#if $violations.length === 0}
          <div class="all-ok"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 13l4 4L19 7"/></svg>全部标线宽度与间距满足限值</div>
        {:else}
          <div class="viol-list">
            {#each $violations as v (v.code + '-' + (v.markId || '') + '-' + v.s0)}
              <button class="viol-item {v.level}" on:click={() => locateViolation(v)} title="点击定位到画布">
                <span class="viol-badge">{v.level === 'error' ? '!' : '?'}</span>
                <span class="viol-body">
                  <span class="viol-msg"><span class="viol-code">{v.layer === 'lane' ? '车道线' : v.layer === 'guide' ? '导流线' : '箭头'}</span>{v.message}</span>
                  <span class="viol-station">📍 {v.stationText}　·　点击定位</span>
                </span>
              </button>
            {/each}
          </div>
        {/if}
        <details class="spec-details" open={specOpen} on:toggle={(e) => (specOpen = e.currentTarget.open)}>
          <summary>规范限值设置（实时参与校验）</summary>
          <div class="spec-grid">
            {#each specFields as [key, label, step]}
              <label class="field">
                <label>{label}</label>
                <input type="number" step={step} value={$project.spec[key]} on:input={(e) => setSpec(key, e)} />
              </label>
            {/each}
          </div>
        </details>
      </div>
    </section>

    <!-- 接缝对照 -->
    <section class="card">
      <div class="card-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#c026d3" stroke-width="2"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>
        <h2>接缝叠看对照</h2>
        <label class="switch" style="margin-left:auto">
          <input type="checkbox" checked={$ui.overlay.enabled} on:change={() => setOverlay({ enabled: !$ui.overlay.enabled })} />
          <span class="track"></span>
        </label>
      </div>
      <div class="card-body">
        <div class="field">
          <label>对照接缝（后段）</label>
          <select value={$ui.overlay.segId} on:change={(e) => setOverlay({ segId: e.target.value })}>
            {#each $project.alignment.segments.slice(1) as seg}
              <option value={seg.id}>{seg.name}　{fmtStation(seg.s0)} 起</option>
            {/each}
          </select>
        </div>
        <div class="field">
          <label>上一段叠合纵向偏移 <span class="val">{$ui.overlay.slide.toFixed(1)} m</span></label>
          <input type="range" min="-10" max="10" step="0.5" value={$ui.overlay.slide}
            on:input={(e) => setOverlay({ slide: parseFloat(e.target.value) })} />
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">
          {#each seamRows as r (r.chainId + r.junctionSegId)}
            <div class="seam-row">
              <span class="seam-chain" title={r.junctionName}>{r.chainLabel}</span>
              {#if r.widthDiff > 0.01}<span class="tag" style="background:#fef3c7;color:#b45309">线宽差 {r.widthDiff.toFixed(2)}</span>{/if}
              <span class="seam-delta {deltaClass(r.delta)}">Δ {r.delta.toFixed(2)}m</span>
            </div>
          {/each}
        </div>
        <div class="btn-row">
          <button class="btn sm" on:click={() => resetJunctionShift($ui.overlay.segId)}>复位该接缝位移</button>
          <button class="btn sm" on:click={resetAllShifts}>全部复位平移</button>
        </div>
        <div class="empty-hint" style="padding:7px 10px;font-size:11px">
          画布中<b style="color:#c026d3">品红虚线</b>为上一段标线叠影，青/品红圆点为接缝两端，Δ 为接头错位量；错位时系统已自动生成光顺接头带。
        </div>
      </div>
    </section>

    <!-- 出图 -->
    <section class="card">
      <div class="card-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#15803d" stroke-width="2"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/></svg>
        <h2>按里程出图</h2>
      </div>
      <div class="card-body">
        <div class="btn-row">
          <button class="btn primary" on:click={exportSegment}>导出当前段 SVG</button>
          <button class="btn" on:click={exportFull}>导出全线 SVG</button>
        </div>
        <div class="empty-hint" style="padding:8px 10px;font-size:11px;text-align:left">
          布置图含：桩号里程轴（K0+…）、分段名称、每条标线<b>线宽/虚实规格</b>、导流线<b>角度与间距</b>、箭头<b>桩号与横偏</b>标注，以及图例、规范限值表和超限桩号清单；红色为超限段落。
        </div>
      </div>
    </section>

  </div>
</aside>
