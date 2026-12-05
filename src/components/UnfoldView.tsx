import { createEffect, createMemo, onCleanup, onMount } from 'solid-js';
import { actions, state } from '../store';
import { buildParametricDieline } from '../model/dieline';
import { UnfoldController } from '../canvas/UnfoldController';
import { registry } from '../canvas/registry';
import { Icon } from './controls';

export default function UnfoldView() {
  let canvasEl: HTMLCanvasElement | undefined;
  let wrapEl: HTMLDivElement | undefined;
  let ctrl: UnfoldController | null = null;

  const model = createMemo(() => state.dieline ?? buildParametricDieline(state.dims));

  onMount(() => {
    if (!canvasEl || !wrapEl) return;
    ctrl = new UnfoldController(canvasEl, wrapEl, model());
    ctrl.sync(model());
    registry.unfold = ctrl;
  });

  // 任何状态/模型变化都同步到 Fabric
  createEffect(() => {
    const m = model();
    ctrl?.sync(m);
  });

  onCleanup(() => {
    ctrl?.destroy();
    ctrl = null;
    registry.unfold = null;
  });

  const toolBtn = (active: boolean) =>
    `tool-btn ${active ? 'active' : ''}`;

  return (
    <section class="canvas-card" data-view="unfold">
      <header class="canvas-card-h">
        <div class="canvas-card-title">
          <span class="title-ico"><Icon name="ruler" size={17} /></span>
          <div>
            <strong>盒型展开刀线图</strong>
            <small>{model().imported ? `导入：${model().sourceName ?? 'SVG'}` : '参数化标准管式盒 · 六面自动分面'}</small>
          </div>
        </div>
        <div class="canvas-card-tools">
          <button type="button" class={toolBtn(state.tool === 'select')} onClick={() => actions.setTool('select')} title="选择 / 移动 (Esc 取消)">
            <Icon name="select" size={15} /><span>选择</span>
          </button>
          <button type="button" class={`tool-btn ${state.tool === 'window' ? 'active violet' : ''}`} onClick={() => actions.setTool('window')} title="在正面拖出开窗矩形">
            <Icon name="window" size={15} /><span>开窗</span>
          </button>
          <span class="tool-divider" />
          <button
            type="button"
            class={`icon-btn ${state.snapEnabled ? 'on' : ''}`}
            onClick={() => actions.toggleSnap()}
            title="边缘吸附刀线/中线"
          >
            <Icon name="link" size={15} />
          </button>
          <button
            type="button"
            class={`icon-btn ${state.showAnnotations ? 'on' : ''}`}
            onClick={() => actions.toggleAnnotations()}
            title="显示/隐藏面名与折叠顺序标注"
          >
            <Icon name="layers" size={15} />
          </button>
          <span class="tool-divider" />
          <button type="button" class="icon-btn" onClick={() => registry.unfold?.zoomBy(1 / 1.25)} title="缩小">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14" /></svg>
          </button>
          <button type="button" class="icon-btn" onClick={() => registry.unfold?.fit()} title="适应画布">
            <Icon name="fit" size={15} />
          </button>
          <button type="button" class="icon-btn" onClick={() => registry.unfold?.zoomBy(1.25)} title="放大">
            <Icon name="plus" size={15} />
          </button>
        </div>
      </header>
      <div class="canvas-wrap" ref={wrapEl}>
        <canvas ref={canvasEl} class="fabric-canvas" />
        <div class="canvas-badge">
          <span class="legend-dot cut" />刀线
          <span class="legend-dot crease" />折线
        </div>
        {state.tool === 'window' && (
          <div class="tool-hint-banner">
            <Icon name="window" size={14} />
            在「正面」按住拖拽绘制开窗 · 松开生成 · 单击放置默认窗 · 紫色圆点改圆角
          </div>
        )}
      </div>
      <footer class="canvas-card-f">
        <span class="status-dot" />
        <span class="status-text">{state.status}</span>
      </footer>
    </section>
  );
}
