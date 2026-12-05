import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { SceneController, type MarqueeRect } from '../babylon/SceneController';
import { controllerHolder } from '../babylon/instance';
import { actions, state } from '../state/store';

const DND_MIME = 'application/x-nozzle-model';

export default function CanvasStage() {
  let canvasEl: HTMLCanvasElement | undefined;
  let controller: SceneController | null = null;
  const [marquee, setMarquee] = createSignal<MarqueeRect | null>(null);
  const [dropHover, setDropHover] = createSignal(false);

  onMount(() => {
    if (!canvasEl) return;
    controller = new SceneController(canvasEl, { onMarquee: setMarquee });
    controllerHolder.current = controller;
    controller.sync();
  });

  // 任意摆位/选择/分区/开关变更 → 场景对账
  createEffect(() => {
    state.revision;
    controller?.sync();
  });
  // 干涉结果异步到达 → 刷新冲突层
  createEffect(() => {
    state.conflicts;
    controller?.sync();
  });

  onCleanup(() => {
    controller?.dispose();
    controller = null;
    controllerHolder.current = null;
  });

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropHover(false);
    const modelId = e.dataTransfer?.getData(DND_MIME) || e.dataTransfer?.getData('text/plain');
    if (!modelId || !controller) return;
    const p = controller.pickFloorClient(e.clientX, e.clientY);
    if (p) {
      actions.addNozzle(modelId, p.x, p.z);
    } else {
      actions.showToast('请把喷头拖到池底平面范围内', 'warn');
    }
  };

  const hint = () => {
    if (state.boxSelectMode) {
      return (
        <>
          <b>框选模式</b>：在池底空白处按住左键拖出选框，松开即选中框内当前分区喷头；<b>Shift</b> 追加选择
        </>
      );
    }
    const primary = state.primaryId ? state.nozzles.find((n) => n.id === state.primaryId) : null;
    if (primary) {
      return (
        <>
          拖动 <b>喷头本体</b> 调 XZ 坐标 · 拖动 <b>青色箭头</b> 调朝向 · 拖动 <b>橙色圆弧旋钮</b> 调仰角 · 空白处拖动旋转视角 · 滚轮缩放 ·
          <b> Delete</b> 删除
        </>
      );
    }
    return (
      <>
        从左侧目录<b>拖拽喷头到池底</b>，或点卡片上的 <b>＋</b> 添加；点击喷头进行摆位 · 空白处拖动旋转视角 · 滚轮缩放
      </>
    );
  };

  return (
    <div
      class="canvas-wrap"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        setDropHover(true);
      }}
      onDragLeave={(e) => {
        if (e.target === e.currentTarget) setDropHover(false);
      }}
      onDrop={handleDrop}
    >
      <canvas ref={(el) => (canvasEl = el)} />

      <Show when={marquee()}>
        {(r) => (
          <div
            class="marquee-rect"
            style={{ left: `${r().x}px`, top: `${r().y}px`, width: `${r().w}px`, height: `${r().h}px` }}
          />
        )}
      </Show>

      <Show when={dropHover()}>
        <div class="drop-hint">松开鼠标，将喷头放置到池底</div>
      </Show>

      <div class="hud-badge">
        <span class="hud-chip">
          分区：{state.pool.zones.find((z) => z.id === state.activeZoneId)?.name ?? '—'}
        </span>
        <Show when={state.interferenceEnabled}>
          <span class={`hud-chip ${state.conflicts.length > 0 ? 'warn' : ''}`}>
            干涉检查 {state.conflicts.length > 0 ? `· ${state.conflicts.length} 处` : '· 正常'}
          </span>
        </Show>
      </div>

      <div class="hud-hint">{hint()}</div>
    </div>
  );
}
