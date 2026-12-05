/** 根组件:整体布局 + 工具栏 + 画布挂载 */

import { store } from '../model/store';
import { CanvasController } from '../paper/canvasController';
import type { ToolMode } from '../model/types';
import './shotList';
import './partPanel';
import './exportPanel';

const TOOLS: { mode: ToolMode; label: string }[] = [
  { mode: 'select', label: '选择/拖动' },
  { mode: 'outline', label: '勾勒区域' },
  { mode: 'anchor', label: '加锚点' },
  { mode: 'annotate', label: '挂标注' },
  { mode: 'pan', label: '平移取景' },
];

export class IaApp extends HTMLElement {
  private canvasCtl!: CanvasController;

  connectedCallback(): void {
    this.innerHTML = `
      <header class="toolbar">
        <span class="brand">乐器分解镜头标注排版</span>
        <div class="tools"></div>
        <label class="toggle">
          <input type="checkbox" id="ws-toggle" checked /> 显示可用空白
        </label>
        <button id="btn-auto">自动重排</button>
        <ia-export-panel></ia-export-panel>
      </header>
      <div class="main">
        <aside class="left"><ia-shot-list></ia-shot-list></aside>
        <section class="center"><canvas id="stage" resize></canvas></section>
        <aside class="right"><ia-part-panel></ia-part-panel></aside>
      </div>
      <footer class="timeline">
        <span>镜头时间</span>
        <input type="range" id="time" min="0" max="1000" value="0" />
        <span id="time-label">t=0.00</span>
        <button id="btn-keyframe">在此设推拉关键点</button>
      </footer>
    `;

    const toolsBox = this.querySelector('.tools')!;
    for (const t of TOOLS) {
      const btn = document.createElement('button');
      btn.textContent = t.label;
      btn.dataset.mode = t.mode;
      btn.classList.toggle('active', t.mode === store.tool);
      btn.onclick = () => {
        store.tool = t.mode;
        store.pendingOutline = [];
        toolsBox.querySelectorAll('button').forEach(b =>
          b.classList.toggle('active', (b as HTMLElement).dataset.mode === t.mode));
        store.emit();
      };
      toolsBox.appendChild(btn);
    }

    this.querySelector<HTMLInputElement>('#ws-toggle')!.onchange = e => {
      store.showWhitespace = (e.target as HTMLInputElement).checked;
      store.emit();
    };
    this.querySelector<HTMLButtonElement>('#btn-auto')!.onclick = () => {
      const shot = store.activeShot;
      if (shot) store.autoLayout(shot);
    };

    const timeSlider = this.querySelector<HTMLInputElement>('#time')!;
    const timeLabel = this.querySelector<HTMLSpanElement>('#time-label')!;
    timeSlider.oninput = () => {
      const shot = store.activeShot;
      if (!shot) return;
      const t = Number(timeSlider.value) / 1000;
      timeLabel.textContent = `t=${t.toFixed(2)}`;
      store.setCameraT(shot, t); // 镜头动 → 引线长度与文字位置实时重排(功能5)
    };
    this.querySelector<HTMLButtonElement>('#btn-keyframe')!.onclick = () => {
      const shot = store.activeShot;
      if (!shot) return;
      const cur = store.currentCamera(shot);
      const zoom = Number(prompt('该关键点缩放倍率:', cur.zoom.toFixed(2)));
      if (!zoom || zoom <= 0) return;
      store.addCameraKeyframe(shot, { t: store.cameraT, zoom, center: cur.center });
    };

    const canvas = this.querySelector<HTMLCanvasElement>('#stage')!;
    this.canvasCtl = new CanvasController(canvas, store);

    // Esc 取消勾勒
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') this.canvasCtl.cancelPending();
    });

    store.onChange(() => {
      timeLabel.textContent = `t=${store.cameraT.toFixed(2)}`;
      timeSlider.value = String(Math.round(store.cameraT * 1000));
    });
  }
}

customElements.define('ia-app', IaApp);
