<script>
  import { ui, project, violations, canvasApi, setTool, setOverlay, toast } from '../lib/store.js';
  import { downloadSvg } from '../lib/exporter.js';

  const tools = [
    { id: 'select', label: '选择/框选', key: 'V', icon: 'cursor' },
    { id: 'arrow-add', label: '插箭头', key: 'A', icon: 'arrow' },
    { id: 'hatch-draw', label: '画导流区', key: 'H', icon: 'hatch' },
    { id: 'pan', label: '平移', key: '—', icon: 'hand' }
  ];

  function exportFull() {
    downloadSvg($project, $violations, { segmentOnly: false });
    toast('已导出全线标线布置图 SVG');
  }
  function exportSegment() {
    const segId = $ui.selectedSegmentId;
    if (!segId) { toast('请先在侧栏选择一个桩号段'); return; }
    downloadSvg($project, $violations, { segmentOnly: true, segmentId: segId });
    toast('已导出当前桩号段布置图 SVG');
  }
  function exportPng() {
    if (canvasApi.exportPng) canvasApi.exportPng();
    else toast('画布尚未就绪');
  }
</script>

<header class="topbar">
  <div class="brand">
    <div class="brand-logo">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round">
        <path d="M5 21V10c0-4 3-7 7-7h7" />
        <path d="M5 15h6c3 0 5-2 5-5" stroke-dasharray="3 2.4" />
        <circle cx="5" cy="21" r="1.6" fill="#fff" stroke="none" />
      </svg>
    </div>
    <div>
      <div class="brand-title">立交匝道标线排布工具</div>
      <div class="brand-sub">RAMP MARKING LAYOUT · SVELTE + KONVA</div>
    </div>
  </div>

  <div class="tool-group" role="toolbar">
    {#each tools as t}
      <button
        class="tool-btn {$ui.tool === t.id ? 'active' : ''}"
        title={`${t.label}（快捷键 ${t.key}）`}
        on:click={() => setTool(t.id)}
      >
        {#if t.icon === 'cursor'}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 3l7 18 2.2-7.2L20 11z"/></svg>
        {:else if t.icon === 'arrow'}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M3 11h11V7l7 5-7 5v-4H3z"/></svg>
        {:else if t.icon === 'hatch'}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 18L12 6M11 20L18 7M4 12l4-7"/></svg>
        {:else}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V5.5a1.5 1.5 0 013 0V11m0-1.5a1.5 1.5 0 013 0V12m0-1a1.5 1.5 0 013 0v5c0 3.5-2.5 6-6 6h-1.5c-2 0-3.2-.8-4.4-2.4L4 15.5a1.6 1.6 0 012.5-2L8 15"/></svg>
        {/if}
        <span>{t.label}</span>
        {#if t.key !== '—'}<span class="key">{t.key}</span>{/if}
      </button>
    {/each}
  </div>

  <div class="topbar-sep"></div>

  <div class="tool-group">
    <button class="tool-btn icon-only" title="缩小" on:click={() => canvasApi.zoomBy(1 / 1.3)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>
    </button>
    <button class="tool-btn icon-only" title="放大" on:click={() => canvasApi.zoomBy(1.3)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
    </button>
    <button class="tool-btn" title="适应窗口" on:click={() => canvasApi.fit()}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>
      适应窗口
    </button>
  </div>

  <div class="topbar-sep"></div>

  <button
    class="top-action accent-magenta {$ui.overlay.enabled ? 'on' : ''}"
    title="叠看上一段标线，对照缓和曲线/圆曲线接缝"
    on:click={() => setOverlay({ enabled: !$ui.overlay.enabled })}
  >
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>
    叠看上一段
  </button>

  <div class="topbar-spacer"></div>

  <button class="top-action" on:click={exportPng} title="导出当前画布为 PNG">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>
    PNG
  </button>
  <button class="top-action primary" on:click={exportFull}>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/></svg>
    导出标线布置图 SVG
  </button>
</header>
