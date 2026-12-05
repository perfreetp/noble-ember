// 左栏：① 现地勘察资料（照片方位/高度/光照 + 地形测量 + 植被色板）
//      ② 厂家产品目录（图案/遮光率随产品带入）
import { WC, define } from './base';
import { rigStore, analysisStore } from '../core/store';
import { PHOTOS, VEGETATION, VEG_COLORS, CATALOG } from '../core/site-data';
import { getSurvey } from '../core/terrain';
import { patternDataUrl } from '../core/pattern';
import { scoreProduct } from '../core/matching';
import { setActivePhoto } from '../core/workflow';

const swatchCache = new Map<string, string>();
function swatch(pid: string): string {
  if (!swatchCache.has(pid)) {
    const p = CATALOG.find((x) => x.id === pid)!;
    swatchCache.set(pid, patternDataUrl(p, 150));
  }
  return swatchCache.get(pid)!;
}

class SurveyPanel extends WC {
  protected template(): string {
    const sv = getSurvey();
    return `
      <section class="panel">
        <div class="panel-head"><span class="idx">1</span><h2>现地勘察资料</h2>
          <span class="tag">${PHOTOS.length} 照片 · ${VEGETATION.length} 植被 · 网格 ${sv.grid.nx}×${sv.grid.nz}</span></div>
        <div class="panel-body">
          <div class="fold-alert info" style="margin-bottom:10px">
            <b>${sv.siteName}</b><br/>
            测量：${sv.surveyDate} · ${sv.instrument}；高程基准面 ${sv.datumY.toFixed(2)}m，闭合差 ${sv.closureErrorMm}mm。<br/>
            地形：${sv.slope.note}
          </div>
          <div style="font-size:12px;font-weight:800;color:var(--fg-dim);margin:2px 0 8px;letter-spacing:1px">勘察照片（带拍摄方位 / 机位高度 / 光照）</div>
          <div id="photo-list"></div>
          <div style="font-size:12px;font-weight:800;color:var(--fg-dim);margin:12px 0 2px;letter-spacing:1px">背景植被色板（场景中为有色半透明块）</div>
          <div class="legend-chips" id="veg-legend"></div>
        </div>
      </section>`;
  }

  protected refresh(): void {
    const active = rigStore.state.activePhotoId;
    const list = this.q<HTMLElement>('#photo-list');
    if (list) {
      list.innerHTML = PHOTOS.map((ph) => `
        <div class="photo-item ${ph.key ? 'key' : ''} ${active === ph.id ? 'active' : ''}" data-act="photo-open" data-id="${ph.id}" title="点击在三维场景切到该拍摄方位">
          <img class="photo-thumb" src="${ph.file}" alt="${ph.title}" loading="lazy" />
          <div class="photo-meta">
            <div class="pt">${ph.id} ${ph.title.replace(/^P\d+ /, '')}
              ${ph.key ? '<span class="badge red">关键对照</span>' : '<span class="badge blue">' + ph.azDeg + '°</span>'}
            </div>
            <div class="pm">方位 ${ph.azDeg}° · 机高 ${ph.station.eyeHeight}m · ${ph.time.slice(11)}</div>
            <div class="pm" style="color:var(--fg-mute)">${ph.lighting.slice(0, 34)}…</div>
          </div>
        </div>`).join('');
    }
    const legend = this.q<HTMLElement>('#veg-legend');
    if (legend && legend.children.length === 0) {
      legend.innerHTML = (Object.keys(VEG_COLORS) as (keyof typeof VEG_COLORS)[]).map((k) =>
        `<span class="chip"><i style="background:${VEG_COLORS[k].color}"></i>${VEG_COLORS[k].label}</span>`).join('');
    }
  }

  protected action(act: string, el: HTMLElement) {
    if (act === 'photo-open') setActivePhoto(el.dataset.id ?? null);
  }
}

class CatalogPanel extends WC {
  protected template(): string {
    return `
      <section class="panel">
        <div class="panel-head"><span class="idx">2</span><h2>厂家产品目录 · 选网</h2>
          <span class="tag">图案 / 遮光率随产品带入</span></div>
        <div class="panel-body" id="catalog-list"></div>
      </section>`;
  }

  protected refresh(): void {
    const list = this.q<HTMLElement>('#catalog-list');
    if (!list) return;
    const selected = rigStore.state.primaryProductId;
    const analysis = analysisStore.result;
    list.innerHTML = CATALOG.map((p) => {
      const score = scoreProduct(p, rigStore.state, analysis);
      const selectedCls = p.id === selected ? 'selected' : '';
      const catBadge = p.category === '加密层' ? '<span class="badge amber">加密层</span>' : '<span class="badge green">主网</span>';
      return `
      <div class="product-card ${selectedCls}" data-act="catalog-select" data-id="${p.id}">
        <div class="pc-score" title="与现地植被匹配评分">匹配 ${score.total}</div>
        <div class="pc-top">
          <img class="pc-swatch" src="${swatch(p.id)}" alt="${p.name}" />
          <div class="pc-info">
            <div class="pc-name">${p.name}</div>
            <div class="pc-brand">${p.brand} ｜ ${p.id} ${catBadge}</div>
            <div class="pc-specs">
              <span class="chip">遮光 ${(p.shadeRate * 100).toFixed(0)}%</span>
              <span class="chip">斑块 ${p.patchScaleM}m</span>
              <span class="chip">${p.weightGsm}g/m²</span>
            </div>
          </div>
        </div>
        <div class="pc-desc">${p.description}<br/><span style="color:var(--accent)">评分：配色 ${score.color} · 尺度 ${score.patternScale} · 遮光 ${score.shade} · 光谱 ${score.spectral} —— ${score.verdict}</span></div>
      </div>`;
    }).join('');
  }

  protected action(act: string, el: HTMLElement) {
    if (act !== 'catalog-select') return;
    const id = el.dataset.id!;
    rigStore.update((s) => {
      s.primaryProductId = id;
      const l1 = s.layers.find((l) => l.order === 1);
      if (l1) l1.productId = id;
    });
    const p = CATALOG.find((x) => x.id === id)!;
    import('../core/store').then((m) => m.uiStore.showToast(`已选用 ${p.id}：${p.name}，图案与遮光率 ${(p.shadeRate * 100).toFixed(0)}% 已带入场景`, 'ok'));
  }
}

define('survey-panel', SurveyPanel);
define('catalog-panel', CatalogPanel);
