import type { AppState } from '../state/store';
import { store } from '../state/store';
import { levelHeight } from '../domain/rack';
import { BaseComponent, SHARED_CSS } from './base';

/** 功能点 2:选择训练架,展示孔位间距/调节档位等参数 */
export class RackSelector extends BaseComponent {
  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        .row { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
        .field { display: flex; flex-direction: column; gap: 4px; }
        select {
          min-width: 300px;
          padding: 9px 10px;
          border: 1px solid var(--border);
          border-radius: 8px;
          font-size: 13px;
          background: #fff;
        }
        .specs {
          display: flex; gap: 16px; flex-wrap: wrap;
          margin-top: 12px;
          font-size: 12px;
        }
        .spec {
          background: #f8fafc;
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 8px 12px;
        }
        .spec b { display: block; font-size: 15px; color: var(--primary); margin-top: 2px; }
      </style>
      <section class="panel">
        <h2 class="panel-title"><span class="step">2</span>选择训练架并读取孔位档位</h2>
        <div class="row">
          <label class="field">
            <span class="muted">训练架型号</span>
            <select id="rack-select"></select>
          </label>
        </div>
        <div class="specs" id="specs"></div>
      </section>
    `;
    const select = this.$<HTMLSelectElement>('#rack-select')!;
    select.addEventListener('change', () => store.selectRack(select.value));
  }

  protected override onStateChange(state: AppState): void {
    const select = this.$<HTMLSelectElement>('#rack-select')!;
    if (select.options.length !== state.racks.length) {
      select.innerHTML = state.racks
        .map((r) => `<option value="${r.id}">${r.name}</option>`)
        .join('');
    }
    select.value = state.selectedRackId;

    const rack = state.racks.find((r) => r.id === state.selectedRackId)!;
    const top = levelHeight(rack, rack.holeCount - 1);
    const mm = (v: number): string => `${(v * 1000).toFixed(0)}mm`;
    this.$('#specs')!.innerHTML = `
      <div class="spec">孔位间距<b>${mm(rack.holeSpacing)}</b></div>
      <div class="spec">调节档位数<b>${rack.holeCount} 档</b></div>
      <div class="spec">孔位高度范围<b>${mm(rack.minHoleHeight)} – ${mm(top)}</b></div>
      <div class="spec">握把前伸<b>${mm(rack.gripReach)}</b></div>
      <div class="spec">凳面高度<b>${mm(rack.benchHeight)}</b></div>
      <div class="spec">适配容差<b>±${mm(rack.tolerance)}</b></div>
    `;
  }
}
