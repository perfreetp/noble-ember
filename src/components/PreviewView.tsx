import { createEffect, onCleanup, onMount } from 'solid-js';
import { actions, state } from '../store';
import { PreviewController } from '../canvas/PreviewController';
import { registry } from '../canvas/registry';
import { doExportPreviewPng } from './exportActions';
import { Icon, Segmented } from './controls';

export default function PreviewView() {
  let canvasEl: HTMLCanvasElement | undefined;
  let wrapEl: HTMLDivElement | undefined;
  let ctrl: PreviewController | null = null;

  onMount(() => {
    if (!canvasEl || !wrapEl) return;
    ctrl = new PreviewController(canvasEl, wrapEl);
    registry.preview = ctrl;
  });

  createEffect(() => {
    // 依赖任意排版状态：控制器内部 rAF 合并并重建合成 SVG
    void state.previewMode;
    void state.window;
    void state.product;
    void state.elements;
    void state.paletteId;
    void state.customPaper;
    void state.customBrand;
    void state.dimOpacity;
    void state.dims;
    ctrl?.sync();
  });

  onCleanup(() => {
    ctrl?.destroy();
    ctrl = null;
    registry.preview = null;
  });

  return (
    <section class="canvas-card preview-card" data-view="preview">
      <header class="canvas-card-h">
        <div class="canvas-card-title">
          <span class="title-ico"><Icon name="eye" size={17} /></span>
          <div>
            <strong>入盒陈列预览</strong>
            <small>遮罩合成 · 与展开图实时联动</small>
          </div>
        </div>
        <div class="canvas-card-tools">
          <Segmented
            size="sm"
            value={state.previewMode}
            onChange={(m) => actions.setPreviewMode(m)}
            options={[
              { value: 'front', label: '正视' },
              { value: 'three', label: '3/4 立体' },
            ]}
          />
          <span class="tool-divider" />
          <button type="button" class="icon-btn" onClick={() => registry.preview?.zoomBy(1 / 1.25)} title="缩小">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14" /></svg>
          </button>
          <button type="button" class="icon-btn" onClick={() => registry.preview?.fit()} title="适应画布">
            <Icon name="fit" size={15} />
          </button>
          <button type="button" class="icon-btn" onClick={() => registry.preview?.zoomBy(1.25)} title="放大">
            <Icon name="plus" size={15} />
          </button>
          <button
            type="button"
            class="icon-btn accent"
            title="导出当前预览 PNG"
            onClick={() => doExportPreviewPng(state.previewMode)}
          >
            <Icon name="image" size={15} />
          </button>
        </div>
      </header>
      <div class="canvas-wrap" ref={wrapEl}>
        <canvas ref={canvasEl} class="fabric-canvas" />
        <div class="sync-badge">
          <span class="sync-pulse" />
          双视图联动中
        </div>
        {state.previewMode === 'three' && (
          <div class="preview-note">右侧面 / 顶面品牌与规格沿折线透视排布</div>
        )}
      </div>
      <footer class="canvas-card-f">
        <span class="status-dot ok" />
        <span class="status-text">
          {state.window
            ? '窗口外区域已压暗合成；琥珀色箭头为露出不全时的偏移建议，绿色虚线为建议窗位'
            : '尚未创建开窗：产品将整层压暗显示'}
        </span>
      </footer>
    </section>
  );
}
