import type { AppState } from '../state/store';
import { store } from '../state/store';
import { levelHeight } from '../domain/rack';
import { BaseComponent, SHARED_CSS } from './base';

/**
 * 功能点 6:档位刻度条滑块。
 * 原生 range input 承担拖动与键盘可达性,上层叠加每 5 档一标的刻度。
 */
export class ScaleStrip extends BaseComponent {
  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        .strip { position: relative; padding: 8px 4px 4px; }
        .readout {
          display: flex; justify-content: space-between; align-items: baseline;
          margin-bottom: 10px;
        }
        .readout b { font-size: 20px; color: var(--primary); font-variant-numeric: tabular-nums; }
        .track-wrap { position: relative; height: 46px; }
        input[type="range"] {
          width: 100%;
          margin: 0;
          accent-color: var(--primary);
          height: 28px;
        }
        .ticks {
          position: absolute; left: 4px; right: 4px; top: 26px;
          display: flex; justify-content: space-between;
          pointer-events: none;
        }
        .tick {
          display: flex; flex-direction: column; align-items: center;
          font-size: 10px; color: var(--text-light);
          font-variant-numeric: tabular-nums;
        }
        .tick::before {
          content: ""; width: 1px; height: 7px;
          background: var(--text-light); margin-bottom: 2px;
        }
        .hint { margin-top: 6px; }
      </style>
      <section class="panel">
        <h2 class="panel-title"><span class="step">6</span>拖动滑块查看单档下全体型并排对比</h2>
        <div class="strip">
          <div class="readout">
            <span>当前:第 <b id="level-num">1</b> 档</span>
            <span class="muted" id="level-height"></span>
          </div>
          <div class="track-wrap">
            <input type="range" id="slider" min="0" step="1" value="0" />
            <div class="ticks" id="ticks"></div>
          </div>
          <div class="hint muted">← 低孔位 &nbsp;|&nbsp; 高孔位 →(可用键盘 ← → 微调)</div>
        </div>
      </section>
    `;
    const slider = this.$<HTMLInputElement>('#slider')!;
    slider.addEventListener('input', () => store.setLevel(Number(slider.value)));
  }

  protected override onStateChange(state: AppState): void {
    const rack = state.racks.find((r) => r.id === state.selectedRackId)!;
    const slider = this.$<HTMLInputElement>('#slider')!;
    if (Number(slider.max) !== rack.holeCount - 1) {
      slider.max = String(rack.holeCount - 1);
      const ticks = this.$('#ticks')!;
      const tickLevels: number[] = [];
      for (let l = 0; l < rack.holeCount; l += 5) tickLevels.push(l);
      tickLevels.push(rack.holeCount - 1);
      ticks.innerHTML = tickLevels
        .map(
          (l) =>
            `<span class="tick">${l + 1}<small>${(levelHeight(rack, l) * 1000).toFixed(0)}</small></span>`,
        )
        .join('');
    }
    if (Number(slider.value) !== state.selectedLevel) slider.value = String(state.selectedLevel);
    this.$('#level-num')!.textContent = String(state.selectedLevel + 1);
    this.$('#level-height')!.textContent =
      `孔位高度 ${(levelHeight(rack, state.selectedLevel) * 1000).toFixed(0)}mm`;
  }
}
