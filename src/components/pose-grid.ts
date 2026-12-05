import { Application, Container } from 'pixi.js';
import type { AppState } from '../state/store';
import { store } from '../state/store';
import { APP_EVENTS, emitAppEvent } from '../state/events';
import type { PoseKind } from '../domain/types';
import { renderThumbnail, THUMB_H, THUMB_W } from '../render/pose-renderer';
import { COLORS } from '../render/draw';
import { BaseComponent, SHARED_CSS } from './base';

const GAP = 12;
const COLS = 5;
const DRAW_INTERVAL_MS = 180;

/**
 * 功能点 3/4/7:批量配合姿态缩略图网格。
 * 单张 Pixi 画布,按体型顺序逐张 append 容器,网格逐步填满;
 * 不适配的缩略图由渲染器绘制红框,点击打开详情。
 */
export class PoseGrid extends BaseComponent {
  private app: Application | null = null;
  private layer: Container | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private canvasHost: HTMLDivElement | null = null;
  private lastRackId = '';
  private lastPose: PoseKind | null = null;
  private generationToken = 0;

  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        .toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
        .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
        .seg button { border: 0; border-radius: 0; padding: 7px 16px; }
        .seg button.active { background: var(--primary); color: #fff; }
        #host {
          background: repeating-linear-gradient(45deg, #f8fafc, #f8fafc 10px, #f1f5f9 10px, #f1f5f9 20px);
          border: 1px solid var(--border);
          border-radius: 8px;
          min-height: 120px;
          display: flex; align-items: center; justify-content: center;
          overflow: hidden;
        }
        #host canvas { display: block; }
        .progress-bar { height: 6px; background: var(--border); border-radius: 3px; margin-top: 12px; overflow: hidden; }
        .progress-bar i {
          display: block; height: 100%; background: var(--primary);
          width: 0; transition: width .2s;
        }
        .empty { color: var(--text-light); font-size: 13px; padding: 40px 0; }
        .legend { display: flex; gap: 16px; font-size: 12px; color: var(--text-light); margin-top: 10px; }
        .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -2px; margin-right: 4px; }
      </style>
      <section class="panel">
        <h2 class="panel-title"><span class="step">3</span>批量配合姿态缩略图(逐张绘制)</h2>
        <div class="toolbar">
          <div class="seg" id="pose-seg">
            <button data-pose="standing" class="active">站姿</button>
            <button data-pose="seated">坐姿</button>
          </div>
          <button class="primary" id="generate-btn">开始批量生成</button>
          <span class="muted" id="status"></span>
        </div>
        <div id="host"><span class="empty">点击「开始批量生成」,缩略图将按体型顺序逐张填满网格</span></div>
        <div class="progress-bar"><i id="progress"></i></div>
        <div class="legend">
          <span><i style="background:#f59e0b"></i>器械把手</span>
          <span><i style="background:#2563eb"></i>用户关节(肩/肘/腕)</span>
          <span><i style="background:#10b981"></i>理想握持点</span>
          <span><i style="background:#dc2626"></i>红框 = 档位对不上/不可达,点击查看偏差</span>
        </div>
      </section>
    `;

    this.$('#pose-seg')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-pose]');
      if (!btn) return;
      store.setPose(btn.dataset.pose as PoseKind);
    });
    this.$('#generate-btn')!.addEventListener('click', () => emitAppEvent(APP_EVENTS.GENERATE));
    window.addEventListener(APP_EVENTS.GENERATE, this.onGenerate);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(APP_EVENTS.GENERATE, this.onGenerate);
    this.stopTimer();
    this.app?.destroy({ removeView: true });
    this.app = null;
  }

  private onGenerate = (): void => {
    void this.runGeneration();
  };

  private stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** 逐张绘制:每张之间让出主线程,画布上可见网格逐步填满 */
  private async runGeneration(): Promise<void> {
    const state = store.snapshot;
    if (state.generating) return;
    const token = ++this.generationToken;
    store.setGenerating(true);
    store.setDrawnCount(0);

    await this.ensureApp();
    if (token !== this.generationToken) return;
    this.layer?.removeChildren();
    const layer = this.layer!;
    const rack = store.selectedRack;
    const pose = state.selectedPose;

    let i = 0;
    const total = state.bodies.length;
    this.stopTimer();
    await new Promise<void>((resolve) => {
      this.timer = setInterval(() => {
        if (token !== this.generationToken) {
          this.stopTimer();
          resolve();
          return;
        }
        if (i >= total) {
          this.stopTimer();
          store.setGenerating(false);
          resolve();
          return;
        }
        const current = store.snapshot;
        // 竞态防护:切架/切姿态使令牌失效后,残留 tick 不得再访问旧矩阵
        if (current.selectedRackId !== rack.id || current.selectedPose !== pose) {
          this.stopTimer();
          store.setGenerating(false);
          resolve();
          return;
        }
        const body = current.bodies[i];
        const fit = current.fitMatrix[i][pose === 'standing' ? 0 : 1];
        const card = renderThumbnail(body, pose, rack, fit);
        card.position.set(
          (i % COLS) * (THUMB_W + GAP),
          Math.floor(i / COLS) * (THUMB_H + GAP),
        );
        card.eventMode = 'static';
        card.cursor = 'pointer';
        layer.addChild(card);
        i++;
        store.setDrawnCount(i);
      }, DRAW_INTERVAL_MS);
    });
  }

  private async ensureApp(): Promise<Application> {
    if (this.app) return this.app;
    const width = COLS * THUMB_W + (COLS - 1) * GAP;
    const rows = Math.ceil(5 / COLS);
    const height = rows * THUMB_H + (rows - 1) * GAP;
    this.canvasHost = this.$<HTMLDivElement>('#host');
    this.canvasHost!.innerHTML = '';
    const app = new Application();
    await app.init({
      width,
      height,
      background: COLORS.bg,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    this.canvasHost!.appendChild(app.canvas);
    this.layer = new Container();
    app.stage.addChild(this.layer);
    this.app = app;

    // Shadow DOM 下 Pixi 事件边界探测可能取到宿主元素,改用 canvas 级几何命中
    app.canvas.addEventListener('click', (event) => {
      const rect = app.canvas.getBoundingClientRect();
      // 画布内部坐标(autoDensity 下 CSS 像素与画布逻辑像素 1:1)
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const col = Math.floor(x / (THUMB_W + GAP));
      const row = Math.floor(y / (THUMB_H + GAP));
      const index = row * COLS + col;
      const inCardX = x % (THUMB_W + GAP) <= THUMB_W;
      const inCardY = y % (THUMB_H + GAP) <= THUMB_H;
      const drawn = store.snapshot.drawnCount;
      if (inCardX && inCardY && index >= 0 && index < drawn) {
        store.openDetail(index, store.snapshot.selectedPose);
      }
    });
    return app;
  }

  protected override onStateChange(state: AppState): void {
    // 姿态分段按钮高亮
    this.$all<HTMLButtonElement>('#pose-seg button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.pose === state.selectedPose);
    });
    // 进度与状态文案
    const total = state.bodies.length;
    const pct = total ? (state.drawnCount / total) * 100 : 0;
    const bar = this.$<HTMLStyleElement>('#progress');
    if (bar) bar.style.width = `${pct}%`;
    const status = this.$('#status');
    if (status) {
      status.textContent = state.generating
        ? `绘制中 ${state.drawnCount}/${total}…`
        : state.drawnCount >= total
          ? `已完成 ${total}/${total},红框卡片可点击查看详情`
          : '';
    }
    const btn = this.$<HTMLButtonElement>('#generate-btn');
    if (btn) btn.disabled = state.generating;

    // 切换器械或姿态:作废当前网格(进度重置由 store 负责),等待重新生成
    const rackChanged = this.lastRackId && this.lastRackId !== state.selectedRackId;
    const poseChanged = this.lastPose !== null && this.lastPose !== state.selectedPose;
    if ((rackChanged || poseChanged) && this.layer) {
      this.generationToken++;
      this.stopTimer();
      this.layer.removeChildren();
    }
    this.lastRackId = state.selectedRackId;
    this.lastPose = state.selectedPose;
  }
}
