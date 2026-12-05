<script lang="ts">
  import { CATALOG, CATALOG_MAP } from '../lib/catalog';
  import { project, selectedId, placementModelId, simResult, selectLamp, viewTab, pushToast } from '../lib/store';
  import type { CatalogModel } from '../lib/types';

  function onDragStart(e: DragEvent, m: CatalogModel) {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData('application/x-lamp-model', m.id);
    e.dataTransfer.setData('text/plain', m.id);
    e.dataTransfer.effectAllowed = 'copy';
  }

  function startPlace(m: CatalogModel) {
    placementModelId.set(m.id);
    pushToast('info', `已选择《${m.name}》：在画面中点击桥底或桥墩表面放置，Esc 取消`);
  }

  function glareClass(score: number | undefined): string {
    if (score === undefined) return 'low';
    if (score >= 0.55) return 'high';
    if (score >= 0.3) return 'mid';
    return 'low';
  }

  function glareText(score: number | undefined): string {
    if (score === undefined) return '—';
    return `${Math.round(score * 100)}`;
  }

  function pickRow(id: string) {
    selectLamp(id);
  }

  function editRow(id: string) {
    selectLamp(id);
    viewTab.set('edit');
  }
</script>

<div class="panel-scroll">
  <div class="section-head" style="border-radius:10px 10px 0 0; margin-bottom:-12px;">
    灯具目录
    <span class="count">{CATALOG.length} 款</span>
  </div>

  {#each CATALOG as m}
    <div
      class="cat-card"
      class:pending={$placementModelId === m.id}
      draggable="true"
      on:dragstart={(e) => onDragStart(e, m)}
      role="button"
      tabindex="0"
      on:keydown={(e) => { if (e.key === 'Enter') startPlace(m); }}
    >
      <div class="cat-top">
        <div class="cat-icon" title="灯具示意">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M7 4h10l-1.2 4.2a2 2 0 0 1-1.9 1.4h-3.8a2 2 0 0 1-1.9-1.4L7 4Z" fill="#2b3138" stroke="#ffd9a0" stroke-width="1.2" />
            <rect x="9.5" y="10.5" width="5" height="2.4" rx="1" fill="#ffe9c4" />
            <path d="M12 13v3" stroke="#9fb2d0" stroke-width="1.4" />
            <path d="M8.5 18.5 12 15l3.5 3.5" stroke="#ffd9a0" stroke-width="1.4" stroke-linecap="round" />
          </svg>
        </div>
        <div style="min-width:0">
          <div class="cat-name">{m.name}</div>
          <div class="cat-brand">{m.brand} · 参考价 ¥{m.price}</div>
        </div>
        <span class="drag-grip" title="拖拽到三维画面">⠿</span>
      </div>
      <div class="cat-desc">{m.desc}</div>
      <div class="chips">
        <span class="chip accent">{m.powerW}W</span>
        <span class="chip">光束 {m.beamAngle}°</span>
        <span class="chip">{m.curveId === 'batwing' ? '蝙蝠翼' : m.curveId === 'narrow' ? '窄光' : m.curveId === 'medium' ? '中光' : m.curveId === 'wide' ? '宽光' : '非对称'}</span>
        <span class="chip">{m.cct}K</span>
        <span class="chip">{m.efficacy} lm/W</span>
      </div>
      <div class="cat-actions">
        <button class="btn btn-primary btn-sm" on:click={() => startPlace(m)}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M12 5v14M5 12h14"/></svg>
          点击放置
        </button>
        <button class="btn btn-sm" on:click={() => { startPlace(m); }} title="也可以直接把卡片拖到画面里">
          拖拽入画
        </button>
      </div>
    </div>
  {/each}

  <div class="section-head" style="border-radius:10px 10px 0 0; margin-bottom:-12px; margin-top:2px;">
    点位清单
    <span class="count">{$project.lamps.length} 盏</span>
  </div>

  <div class="panel-section" style="margin-top:0;">
    <div class="section-body" style="padding:6px;">
      {#if $project.lamps.length === 0}
        <div class="empty-state" style="padding:18px 10px;">
          <div class="es-icon">💡</div>
          <div class="es-t">还没有灯具</div>
          <div class="es-s">从上方目录拖一款灯到桥体底面或桥墩上，开始布点</div>
        </div>
      {:else}
        {#each [...$project.lamps].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })) as l}
          <div
            class="lamp-row"
            class:selected={$selectedId === l.id}
            class:pier={l.mount === 'pier'}
            class:lamp-off={!l.enabled}
            role="button"
            tabindex="0"
            on:click={() => pickRow(l.id)}
            on:dblclick={() => editRow(l.id)}
            on:keydown={(e) => { if (e.key === 'Enter') pickRow(l.id); }}
            title={`${l.code} · ${CATALOG_MAP[l.modelId]?.name ?? l.modelId}（双击进入编辑）`}
          >
            <span class="lamp-code">{l.code}</span>
            <div class="lamp-meta">
              <div class="n">{CATALOG_MAP[l.modelId]?.name.replace(/^[^\s]+ /, '') ?? l.modelId}</div>
              <div class="s">{l.powerW}W · {l.beamAngle}° · H{l.y.toFixed(1)}m · 方位{Math.round(l.aimAz)}°{l.enabled ? '' : ' · 已关'}</div>
            </div>
            <span class={`glare-pill ${glareClass($simResult?.lampStats[l.id]?.glare)}`} title="该灯眩光指数 0-100">
              {glareText($simResult?.lampStats[l.id]?.glare)}
            </span>
          </div>
        {/each}
      {/if}
    </div>
  </div>

  <div class="section-hint" style="text-align:center;">
    拖动目录卡片到 <b style="color:var(--accent)">桥底 / 桥墩表面</b> 即可创建；单击清单行选中，双击进入参数编辑。
  </div>
</div>
