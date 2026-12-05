<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import SceneView from './components/SceneView.svelte';
  import CatalogPanel from './components/CatalogPanel.svelte';
  import InspectorPanel from './components/InspectorPanel.svelte';
  import AnalysisPanel from './components/AnalysisPanel.svelte';
  import ToastHost from './components/ToastHost.svelte';
  import {
    project, viewTab, placementModelId, heatVisible, glareVisible, bridgeGhost,
    simResult, selectedId, removeLamp, resetProject, clearProject,
    requestCamera, pushToast
  } from './lib/store';
  import { exportCsv } from './lib/exporter';
  import { CATALOG_MAP } from './lib/catalog';

  let camPreset: 'perspective' | 'top' | 'side' = 'perspective';

  function chooseCam(p: 'perspective' | 'top' | 'side') {
    camPreset = p;
    requestCamera(p);
  }

  function toggle(store: { update: (fn: (v: boolean) => boolean) => void }, current: boolean) {
    store.update(() => !current);
  }

  function doExport() {
    exportCsv(get(project), get(simResult));
    pushToast('success', '施工点位清单 CSV 已导出');
  }

  function onReset() {
    if (window.confirm('恢复内置示例方案？当前未导出的调整将被覆盖（已自动保存到本地）。')) {
      resetProject();
      camPreset = 'perspective';
      requestCamera('perspective');
    }
  }

  function onClear() {
    if (window.confirm('清空全部灯具？此操作会同步更新本地自动保存。')) clearProject();
  }

  function onKey(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target?.isContentEditable;
    if (e.key === 'Escape') {
      placementModelId.set(null);
      selectedId.set(null);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing) {
      const id = get(selectedId);
      if (id) {
        removeLamp(id);
        pushToast('warn', '已删除选中灯具');
      }
    }
  }

  onMount(() => {
    window.addEventListener('keydown', onKey);
    // 首屏自动选中编号最小的灯，直接展示参数面板与操纵 gizmo
    if (!get(selectedId)) {
      const lamps = get(project).lamps;
      if (lamps.length) {
        const first = [...lamps].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))[0];
        selectedId.set(first.id);
      }
    }
  });
  onDestroy(() => window.removeEventListener('keydown', onKey));
</script>

<div class="app-shell">
  <!-- 顶栏 -->
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 17h18M5 17V9l7-4 7 4v8" />
          <path d="M9 17v-5h6v5" />
          <circle cx="12" cy="13.5" r="1.2" fill="currentColor" stroke="none" />
          <path d="M12 15v3" opacity=".6" />
        </svg>
      </div>
      <div>
        <div class="brand-title">桥下夜间灯具点位编辑</div>
        <div class="brand-sub">Bridge Lighting Planner · PlayCanvas</div>
      </div>
    </div>

    <div class="seg" role="tablist">
      <button class:active={$viewTab === 'edit'} on:click={() => (viewTab.set('edit'))}>
        <span class="dot"></span>单灯编辑
      </button>
      <button class:active={$viewTab === 'overall'} on:click={() => (viewTab.set('overall'))}>
        <span class="dot"></span>整体照度分析
      </button>
    </div>

    <div class="topbar-spacer"></div>

    <div class="tool-group" title="相机视角">
      <button class="tool-btn" class:active={camPreset === 'perspective'} on:click={() => chooseCam('perspective')}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>
        <span class="tb-label">透视</span>
      </button>
      <button class="tool-btn" class:active={camPreset === 'top'} on:click={() => chooseCam('top')}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
        <span class="tb-label">俯视</span>
      </button>
      <button class="tool-btn" class:active={camPreset === 'side'} on:click={() => chooseCam('side')}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 20h18M5 20V8l7-4 7 4v12"/><path d="M9 20v-6h6v6"/></svg>
        <span class="tb-label">侧视</span>
      </button>
    </div>

    <div class="tool-group" title="显示图层">
      <button class="tool-btn { $heatVisible ? 'active' : '' }" on:click={() => toggle(heatVisible, $heatVisible)} title="照度热力图层">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3c3 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 3-6 6-10Z"/></svg>
        <span class="tb-label">照度</span>
      </button>
      <button class="tool-btn { $glareVisible ? 'active' : '' }" on:click={() => toggle(glareVisible, $glareVisible)} title="眩光区域与热点标记">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></svg>
        <span class="tb-label">眩光</span>
      </button>
      <button class="tool-btn { $bridgeGhost ? 'active' : '' }" on:click={() => toggle(bridgeGhost, $bridgeGhost)} title="隐藏桥面板，俯视/整体分析时看清桥下场地（保留桥墩）">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 17h18M5 17V9l7-4 7 4v8" opacity=".9"/><path d="M9 17v-5h6v5" stroke-dasharray="3 2"/></svg>
        <span class="tb-label">桥体透视</span>
      </button>
    </div>

    <button class="btn btn-primary" on:click={doExport}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
      导出施工清单
    </button>
  </header>

  <!-- 工作区 -->
  <div class="workspace">
    <aside class="panel panel-left">
      <CatalogPanel />
      <div class="panel-footer">
        <button class="btn btn-sm" style="flex:1" on:click={onReset}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
          恢复示例
        </button>
        <button class="btn btn-sm btn-danger" style="flex:1" on:click={onClear}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
          清空
        </button>
      </div>
    </aside>

    <main class="center">
      <SceneView />

      <!-- 放置模式横幅 -->
      {#if $placementModelId}
        <div class="overlay-card placement-banner">
          <span class="pb-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="4"/></svg>
          </span>
          <div>
            <div class="pb-text">正在放置：{CATALOG_MAP[$placementModelId]?.name ?? $placementModelId}</div>
            <div class="pb-sub">点击桥体底面或桥墩 / 盖梁表面创建 · Esc 取消</div>
          </div>
          <button class="btn btn-sm" on:click={() => (placementModelId.set(null))}>取消</button>
        </div>
      {/if}

      <!-- 操作帮助 -->
      <div class="overlay-card help-card">
        <div><span class="hk">左键拖空白</span><b>旋转视角</b></div>
        <div><span class="hk">右键 / Shift</span>平移视角</div>
        <div><span class="hk">滚轮</span>缩放 · 触屏双指缩放</div>
        <div><span class="hk">拖灯体</span>移动点位（X/Z）</div>
        <div><span class="hk">橙球 / 黄柄</span>转光束朝向 / 拉安装高度</div>
        <div><span class="hk">Delete</span>删除选中灯 · <span class="hk" style="min-width:auto">Esc</span>取消</div>
      </div>

      <!-- 图例 -->
      <div class="overlay-card legend-card">
        <div class="legend-title">
          <span>地面照度分布</span>
          <span style="color:var(--muted);font-weight:500;">lux</span>
        </div>
        <div class="legend-bar"></div>
        <div class="legend-ticks">
          <span>0</span><span>50</span><span>150</span><span>300</span><span>450+</span>
        </div>
        <div class="legend-glare">
          <span class="glare-dot"></span>
          <span>红色环 = 眩光强区（GI ≥ 55），桥墩遮挡形成暗区</span>
        </div>
      </div>
    </main>

    <aside class="panel panel-right">
      {#if $viewTab === 'edit'}
        <InspectorPanel />
      {:else}
        <AnalysisPanel />
      {/if}
    </aside>
  </div>

  <!-- 状态栏 -->
  <footer class="statusbar">
    <span class="sb-dot"></span>
    <span>仿真实时运行</span>
    <span class="sb-sep">|</span>
    <span>灯具 {$project.lamps.length} 盏</span>
    <span class="sb-sep">|</span>
    <span>总功率 {$simResult?.totalPowerW ?? '—'} W</span>
    <span class="sb-sep">|</span>
    <span>照度网格 {$simResult?.grid.nx ?? 81}×{$simResult?.grid.nz ?? 53} · 眩光网格 {$simResult?.glareGrid.nx ?? 41}×{$simResult?.glareGrid.nz ?? 27}</span>
    <span class="sb-sep">|</span>
    <span>方案自动保存于本地浏览器</span>
    <span class="sb-spacer"></span>
    <span style="color:var(--accent);">{$project.name}</span>
  </footer>

  <ToastHost />
</div>

<style>
  .panel-footer {
    flex: 0 0 auto;
    display: flex;
    gap: 8px;
    padding: 10px 12px;
    border-top: 1px solid var(--border);
    background: var(--panel);
  }
  .statusbar {
    flex: 0 0 26px;
    height: 26px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 14px;
    font-size: 11px;
    color: var(--muted);
    background: #0a1120;
    border-top: 1px solid var(--border);
    white-space: nowrap;
    overflow: hidden;
  }
  .sb-dot {
    width: 7px; height: 7px; border-radius: 50%;
    background: var(--ok);
    box-shadow: 0 0 7px var(--ok);
    animation: sb-pulse 1.6s infinite;
  }
  .sb-sep { color: #263757; }
  .sb-spacer { flex: 1; }
  @keyframes sb-pulse { 0%,100% { opacity: 1; } 50% { opacity: .35; } }
</style>
