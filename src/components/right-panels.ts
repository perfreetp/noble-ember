// 右栏：③ 架设参数与支撑点（拖高度/倾角/朝向、支撑点编辑、显示开关）
//      ④ 加密层叠挂（产品/偏移/旋转/透明度 + 补缝指标）
//      ⑤ manifold 遮挡与补缝分析结果
import { WC, define } from './base';
import { rigStore, analysisStore, uiStore } from '../core/store';
import { CATALOG, getProduct } from '../core/site-data';
import { terrainHeight } from '../core/terrain';
import { refreshAnalysisNow } from '../core/controller';
import { shiftZ2South, toggleHeatmap, openPlan } from '../core/workflow';
import type { AnalysisResult, LayerState, RigState } from '../core/types';

function azName(az: number): string {
  const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  return names[Math.round(((az % 360) + 360) % 360 / 45) % 8];
}

function valLabel(key: string, s: RigState): string {
  switch (key) {
    case 'heightM': return `${s.heightM.toFixed(2)} m`;
    case 'tiltDeg': return `${s.tiltDeg > 0 ? '北高南低 ' : ''}${s.tiltDeg.toFixed(1)}°`;
    case 'yawDeg': return `${s.yawDeg.toFixed(0)}°（${azName(s.yawDeg)}向）`;
    default: return '';
  }
}

class RigPanel extends WC {
  protected template(): string {
    return `
      <section class="panel">
        <div class="panel-head"><span class="idx">3</span><h2>架设参数 · 支撑点</h2>
          <span class="tag">可拖滑块 / 三维手柄</span></div>
        <div class="panel-body">
          <div class="field">
            <label>架设高度 H（支撑点杆长，相对当地地面）<span class="val" id="v-heightM"></span></label>
            <input type="range" min="1.5" max="4.2" step="0.05" data-bind="heightM" />
          </div>
          <div class="field">
            <label>网面倾斜角（正=北缘抬高）<span class="val" id="v-tiltDeg"></span></label>
            <input type="range" min="-15" max="15" step="0.5" data-bind="tiltDeg" />
          </div>
          <div class="field">
            <label>网面朝向（长边方位角，自正北顺时针）<span class="val" id="v-yawDeg"></span></label>
            <input type="range" min="0" max="360" step="1" data-bind="yawDeg" />
          </div>
          <div class="grid-2" style="margin-bottom:10px">
            <button class="btn sm" data-act="rig-flat">水平张拉</button>
            <button class="btn sm amber" data-act="shift-z2">↘ Z2 南移 0.6 m</button>
          </div>

          <div style="font-size:12px;font-weight:800;color:var(--fg-dim);margin:4px 0 8px;letter-spacing:1px">支撑点位置（点击选中，三维中可拖）</div>
          <div id="support-list"></div>
          <div id="support-editor"></div>

          <div style="font-size:12px;font-weight:800;color:var(--fg-dim);margin:12px 0 4px;letter-spacing:1px">场景显示</div>
          <label class="check-row"><input type="checkbox" data-bind="showTerrain" /> 地形坡面与测量网格</label>
          <label class="check-row"><input type="checkbox" data-bind="showVegBlocks" /> 有色半透明植被块</label>
          <label class="check-row"><input type="checkbox" data-bind="showPhotoFrustums" /> 勘察照片站位与方位视域</label>
          <label class="check-row"><input type="checkbox" data-bind="showAnalysis" /> 压实高亮（manifold 交集）</label>
          <label class="check-row"><input type="checkbox" data-bind="showHeatmap" /> 露缝热力图</label>
          <label class="check-row"><input type="checkbox" data-bind="foldAccent" /> 褶皱标记强化</label>
        </div>
      </section>`;
  }

  protected refresh(): void {
    const s = rigStore.state;
    for (const key of ['heightM', 'tiltDeg', 'yawDeg'] as const) {
      const input = this.q<HTMLInputElement>(`input[data-bind="${key}"]`);
      const label = this.q<HTMLElement>(`#v-${key}`);
      if (input && document.activeElement !== input) input.value = String(s[key]);
      if (label) label.textContent = valLabel(key, s);
    }
    for (const key of ['showTerrain', 'showVegBlocks', 'showPhotoFrustums', 'showAnalysis', 'showHeatmap', 'foldAccent'] as const) {
      const cb = this.q<HTMLInputElement>(`input[data-bind="${key}"]`);
      if (cb) cb.checked = s[key];
    }
    this.renderSupports();
  }

  private renderSupports() {
    const list = this.q<HTMLElement>('#support-list');
    const editor = this.q<HTMLElement>('#support-editor');
    if (!list || !editor) return;
    const s = rigStore.state;
    const selected = uiStore.selectedSupportId;
    list.innerHTML = s.supports.map((sp) => {
      const gy = terrainHeight(sp.x, sp.z);
      const topY = gy + s.heightM + sp.heightOffset;
      const moved = sp.id === 'Z2' && sp.z > -3.8 + 0.01;
      return `
      <div class="sup-row ${selected === sp.id ? 'selected' : ''} ${moved ? 'moved' : ''}" data-act="select-support" data-id="${sp.id}">
        <div class="sup-dot">${sp.role}</div>
        <div>
          <div class="sup-name">${sp.name}${moved ? ' <span class="badge red">已南移0.6m</span>' : ''}</div>
          <div class="sup-coord">X ${sp.x.toFixed(2)} · Z ${sp.z.toFixed(2)} · 杆顶 ${topY.toFixed(2)}m</div>
        </div>
        <div class="sup-actions">
          ${sp.id === 'Z2' && !moved ? `<button class="btn sm danger" data-act="support-shift" data-id="Z2" title="按复核建议南移 0.6m">南移</button>` : ''}
        </div>
      </div>`;
    }).join('');
    const sp = s.supports.find((x) => x.id === selected);
    if (sp) {
      editor.innerHTML = `
        <div class="field" style="margin:8px 0 2px;padding:8px 10px;background:#0f150c;border:1px solid var(--line-soft);border-radius:8px">
          <label>Selected ${sp.id} 杆顶高度修正 <span class="val" id="v-offset">${sp.heightOffset >= 0 ? '+' : ''}${sp.heightOffset.toFixed(2)} m</span></label>
          <input type="range" min="-1" max="2.5" step="0.05" value="${sp.heightOffset}" data-bind="support-offset" data-id="${sp.id}" />
          <div style="font-size:10.5px;color:var(--fg-mute);margin-top:3px">也可直接在三维场景拖蓝色箭头；拖黄色球可移动支撑点平面位置</div>
        </div>`;
    } else {
      editor.innerHTML = `<div style="font-size:11px;color:var(--fg-mute);padding:2px 2px 6px">点击支撑点行或三维手柄可逐点调整</div>`;
    }
  }

  protected bindInput(el: HTMLInputElement) {
    const key = el.dataset.bind!;
    if (key === 'heightM' || key === 'tiltDeg' || key === 'yawDeg') {
      const v = parseFloat(el.value);
      rigStore.update((s) => { (s as unknown as Record<string, number>)[key] = v; });
      const label = this.q<HTMLElement>(`#v-${key}`);
      if (label) label.textContent = valLabel(key, rigStore.state);
    } else if (key === 'support-offset') {
      const id = el.dataset.id!;
      const v = parseFloat(el.value);
      rigStore.update((s) => {
        const sp = s.supports.find((x) => x.id === id);
        if (sp) sp.heightOffset = v;
      });
      const label = this.q<HTMLElement>('#v-offset');
      if (label) label.textContent = `${v >= 0 ? '+' : ''}${v.toFixed(2)} m`;
    } else if (key.startsWith('show')) {
      rigStore.patch({ [key]: el.checked } as Partial<RigState>);
      if (key === 'showHeatmap') toggleHeatmap(el.checked);
    }
  }

  protected action(act: string, el: HTMLElement) {
    if (act === 'select-support') {
      uiStore.set({ selectedSupportId: el.dataset.id ?? null });
    } else if (act === 'support-shift' || act === 'shift-z2') {
      shiftZ2South();
    } else if (act === 'rig-flat') {
      rigStore.patch({ tiltDeg: 0 });
      uiStore.showToast('网面已调为水平张拉（倾角 0°）', 'info');
    }
  }
}

class LayersPanel extends WC {
  protected template(): string {
    return `
      <section class="panel">
        <div class="panel-head"><span class="idx">4</span><h2>加密层 · 逐层叠挂</h2>
          <span class="tag" id="layer-count"></span></div>
        <div class="panel-body">
          <div id="layer-list"></div>
          <div class="fold-alert info" style="margin-top:4px">
            第二层、第三层按错位偏移 + 微旋转叠加，其拼缝/网孔与上层错列交叉补缝；
            打开 <b>露缝热力图</b> 可看残余透空由红转绿。
          </div>
          <button class="btn wide" data-act="show-heat">▦ 显示露缝热力图（俯视）</button>
        </div>
      </section>`;
  }

  protected refresh(): void {
    const s = rigStore.state;
    const enabledCount = s.layers.filter((l) => l.enabled).length;
    const count = this.q<HTMLElement>('#layer-count');
    if (count) count.textContent = `${enabledCount} 层启用`;
    const list = this.q<HTMLElement>('#layer-list');
    if (!list) return;
    const cov = new Map((analysisStore.result?.layerCoverage ?? []).map((c) => [c.layerId, c]));
    list.innerHTML = s.layers.map((layer) => this.layerCard(layer, cov.get(layer.id))).join('');
  }

  private layerCard(layer: LayerState, c: AnalysisResult['layerCoverage'][number] | undefined): string {
    const product = getProduct(layer.productId);
    const opts = CATALOG.map((p) => `<option value="${p.id}" ${p.id === layer.productId ? 'selected' : ''}>${p.id} ${p.name.slice(0, 14)}</option>`).join('');
    const slider = (key: string, label: string, min: number, max: number, step: number, val: number, fmt: (v: number) => string) => `
      <div class="field" style="margin:6px 0 0">
        <label>${label}<span class="val" id="lv-${layer.id}-${key}">${fmt(val)}</span></label>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-bind="layer-${key}" data-id="${layer.id}" />
      </div>`;
    return `
    <div class="layer-card ${layer.enabled ? '' : 'off'}">
      <div class="layer-head">
        <input type="checkbox" ${layer.enabled ? 'checked' : ''} data-bind="layer-enabled" data-id="${layer.id}" title="启用/停用该层" />
        <span class="lname">${layer.name}</span>
        <select data-bind="layer-product" data-id="${layer.id}">${opts}</select>
      </div>
      ${slider('offsetU', '沿 U 向叠搭偏移', -2, 2, 0.05, layer.offsetU, (v) => `${v.toFixed(2)} m`)}
      ${slider('offsetV', '沿 V 向叠搭偏移', -2, 2, 0.05, layer.offsetV, (v) => `${v.toFixed(2)} m`)}
      ${slider('rotDeg', '层间旋转', -10, 10, 0.5, layer.rotDeg, (v) => `${v.toFixed(1)}°`)}
      ${slider('opacity', '图层不透明度', 0.3, 1, 0.02, layer.opacity, (v) => `${Math.round(v * 100)}%`)}
      <div class="layer-stats">
        <div class="lstat"><div class="k">产品遮光率</div><div class="v">${(product.shadeRate * 100).toFixed(0)}%</div></div>
        <div class="lstat"><div class="k">累计综合遮光</div><div class="v">${c ? (c.stackShade * 100).toFixed(1) + '%' : '—'}</div></div>
        <div class="lstat"><div class="k">残余露缝率</div><div class="v" style="color:${c && c.exposure > 0.08 ? 'var(--red)' : 'var(--green)'}">${c ? (c.exposure * 100).toFixed(1) + '%' : '—'}</div></div>
      </div>
      ${!layer.enabled ? `<button class="btn sm primary wide" style="margin-top:9px" data-act="layer-enable" data-order="${layer.order}">＋ 加挂${layer.name}</button>` : ''}
    </div>`;
  }

  protected bindInput(el: HTMLInputElement) {
    const key = el.dataset.bind!;
    const id = el.dataset.id!;
    if (key === 'layer-enabled') {
      const enabled = el.checked;
      rigStore.update((s) => {
        const l = s.layers.find((x) => x.id === id);
        if (l) l.enabled = enabled;
      });
      uiStore.showToast(enabled ? `已启用 ${id}` : `已停用 ${id}`, enabled ? 'ok' : 'info');
      return;
    }
    if (key.startsWith('layer-')) {
      const field = key.slice(6) as 'offsetU' | 'offsetV' | 'rotDeg' | 'opacity';
      const v = parseFloat(el.value);
      rigStore.update((s) => {
        const l = s.layers.find((x) => x.id === id);
        if (l) l[field] = v;
      });
      const label = this.q<HTMLElement>(`#lv-${id}-${field}`);
      const fmt = field === 'rotDeg' ? `${v.toFixed(1)}°` : field === 'opacity' ? `${Math.round(v * 100)}%` : `${v.toFixed(2)} m`;
      if (label) label.textContent = fmt;
    }
  }

  protected bindSelect(el: HTMLSelectElement) {
    if (el.dataset.bind !== 'layer-product') return;
    const id = el.dataset.id!;
    const pid = el.value;
    rigStore.update((s) => {
      const l = s.layers.find((x) => x.id === id);
      if (l) l.productId = pid;
      if (id === 'L1') s.primaryProductId = pid;
    });
    uiStore.showToast(`${id} 已换用 ${pid}，图案与遮光率重新带入`, 'ok');
  }

  protected action(act: string, el: HTMLElement) {
    if (act === 'layer-enable') {
      const order = Number(el.dataset.order) as 2 | 3;
      rigStore.update((s) => {
        const l = s.layers.find((x) => x.order === order);
        if (l) l.enabled = true;
      });
      uiStore.showToast(`第 ${order} 层加密网已加挂，manifold 重新计算补缝`, 'ok');
    } else if (act === 'show-heat') {
      toggleHeatmap(true);
    }
  }
}

class AnalysisPanel extends WC {
  protected template(): string {
    return `
      <section class="panel">
        <div class="panel-head"><span class="idx">5</span><h2>遮挡 · 压实 · 补缝分析</h2>
          <span class="tag" id="engine-tag">manifold-3d</span></div>
        <div class="panel-body">
          <div id="analysis-alert"></div>
          <div class="metric-grid" id="metric-grid"></div>
          <div style="font-size:12px;font-weight:800;color:var(--fg-dim);margin:12px 0 6px;letter-spacing:1px">网—植被遮挡关系（布尔交集）</div>
          <div id="contact-list" style="max-height:190px;overflow-y:auto"></div>
          <div style="font-size:12px;font-weight:800;color:var(--fg-dim);margin:12px 0 6px;letter-spacing:1px">逐层补缝指标</div>
          <div id="coverage-table"></div>
          <div class="heat-legend"><span>透空</span><div class="heat-bar"></div><span>密实</span><span id="heat-mean" style="margin-left:auto;font-family:var(--mono)"></span></div>
          <div class="analysis-status"><span class="spinner hidden" id="an-spinner"></span><span id="an-status">等待分析…</span>
            <button class="btn sm" style="margin-left:auto" data-act="reanalyze">重新计算</button>
            <button class="btn sm primary" data-act="goto-plan">出布置图</button>
          </div>
        </div>
      </section>`;
  }

  protected refresh(): void {
    const r = analysisStore.result;
    const spinner = this.q<HTMLElement>('#an-spinner');
    const status = this.q<HTMLElement>('#an-status');
    if (spinner) spinner.classList.toggle('hidden', !analysisStore.computing);
    if (status) {
      status.textContent = analysisStore.computing ? 'WASM 布尔计算中…' : r ? `计算完成 ${r.computeMs} ms（manifold 交集 + 热力）` : '等待分析…';
    }
    const alert = this.q<HTMLElement>('#analysis-alert');
    const grid = this.q<HTMLElement>('#metric-grid');
    const contacts = this.q<HTMLElement>('#contact-list');
    const cov = this.q<HTMLElement>('#coverage-table');
    const heatMean = this.q<HTMLElement>('#heat-mean');
    if (!r || !alert || !grid || !contacts || !cov) return;

    const fold = r.folds.filter((f) => f.status === 'fold');
    const sh = r.folds.find((f) => f.vegId === 'SH-07');
    if (sh && sh.status === 'fold') {
      alert.innerHTML = `<div class="fold-alert bad"><b>● 褶痕预警（SH-07）</b><br/>冠顶侵入 ${sh.penetrationM.toFixed(2)} m，褶脊 ${sh.ridgeAmpM.toFixed(2)} m。建议对照 PH-03 后将 Z2 南移 0.6 m。</div>`;
    } else if (fold.length === 0) {
      alert.innerHTML = `<div class="fold-alert good"><b>● 无顶褶</b>　全场褶皱事件 0；网面与植被为贴合压实 / 离缝透空关系。</div>`;
    } else {
      alert.innerHTML = `<div class="fold-alert info"><b>● ${fold.length} 处顶褶</b>：${fold.map((f) => `${f.vegId}(${f.penetrationM.toFixed(2)}m)`).join('、')}</div>`;
    }

    const hl = r.headline;
    const metric = (k: string, v: string, cls: string, u = '') =>
      `<div class="metric"><div class="k">${k}</div><div class="v ${cls}">${v}<span class="u">${u}</span></div></div>`;
    grid.innerHTML = [
      metric('褶皱事件', String(hl.foldCount), hl.foldCount > 0 ? 'bad' : 'good', '处'),
      metric('最大顶托量', hl.maxPenetrationM.toFixed(2), hl.maxPenetrationM > 0.12 ? 'bad' : 'good', 'm'),
      metric('压实重叠体积', hl.totalCompactionVolumeM3.toFixed(3), 'warn', 'm³'),
      metric('综合遮光率', (hl.finalShadeRate * 100).toFixed(1), 'good', '%'),
      metric('残余露缝率', hl.seamExposurePct.toFixed(1), hl.seamExposurePct > 8 ? 'bad' : 'good', '%'),
      metric('分析耗时', String(r.computeMs), '', 'ms'),
    ].join('');
    if (heatMean) heatMean.textContent = `均值 ${hl.seamExposurePct.toFixed(1)}%`;

    const sorted = [...r.folds].sort((a, b) => b.penetrationM - a.penetrationM);
    const compMap = new Map(r.compactions.map((c) => [c.vegId, c]));
    contacts.innerHTML = sorted.map((f) => {
      const c = compMap.get(f.vegId);
      const cls = f.status === 'fold' ? 'var(--red)' : f.status === 'contact' ? 'var(--amber)' : 'var(--green)';
      const label = f.status === 'fold' ? '顶起褶' : f.status === 'contact' ? '贴合压实' : '避让离缝';
      return `<div style="display:flex;align-items:center;gap:8px;padding:4px 6px;border-bottom:1px solid var(--line-soft);font-size:11.5px">
        <span style="font-family:var(--mono);font-weight:800;color:${cls};width:52px">${f.vegId}</span>
        <span style="flex:1;color:var(--fg-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${f.vegName}</span>
        <span class="badge ${f.status === 'fold' ? 'red' : f.status === 'contact' ? 'amber' : 'green'}">${label}</span>
        <span style="font-family:var(--mono);color:var(--fg-mute);width:86px;text-align:right">${c ? c.overlapVolumeM3.toFixed(4) + ' m³' : '—'}</span>
      </div>`;
    }).join('');

    cov.innerHTML = `
      <table style="width:100%;border-collapse:collapse;font-size:11.3px">
        <thead><tr style="color:var(--fg-mute)">
          <th style="text-align:left;padding:3px 4px">层</th><th style="text-align:right;padding:3px 4px">遮光</th>
          <th style="text-align:right;padding:3px 4px">面板覆盖</th><th style="text-align:right;padding:3px 4px">累计遮光</th><th style="text-align:right;padding:3px 4px">露缝</th>
        </tr></thead>
        <tbody>${r.layerCoverage.map((c) => `
          <tr style="border-top:1px solid var(--line-soft)">
            <td style="padding:4px;font-weight:700">${c.name.replace(' · ', ' ')}</td>
            <td style="text-align:right;font-family:var(--mono)">${(c.shadeRate * 100).toFixed(0)}%</td>
            <td style="text-align:right;font-family:var(--mono)">${(c.panelCoverage * 100).toFixed(1)}%</td>
            <td style="text-align:right;font-family:var(--mono);color:var(--accent)">${(c.stackShade * 100).toFixed(1)}%</td>
            <td style="text-align:right;font-family:var(--mono);color:${c.exposure > 0.08 ? 'var(--red)' : 'var(--green)'}">${(c.exposure * 100).toFixed(1)}%</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  }

  protected action(act: string) {
    if (act === 'reanalyze') refreshAnalysisNow();
    else if (act === 'goto-plan') openPlan();
  }
}

define('rig-panel', RigPanel);
define('layers-panel', LayersPanel);
define('analysis-panel', AnalysisPanel);
