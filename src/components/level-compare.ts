import { Application, Container, Graphics, Text } from 'pixi.js';
import type { AppState } from '../state/store';
import { renderLargePose } from '../render/pose-renderer';
import { COLORS } from '../render/draw';
import { BaseComponent, SHARED_CSS } from './base';

const CARD_W = 218;
const CARD_H = 300;
const GAP = 10;

/** 功能点 6:某一档位下所有体型的配合姿态并排对比 */
export class LevelCompare extends BaseComponent {
  private app: Application | null = null;
  private host: HTMLDivElement | null = null;
  private layer: Container | null = null;
  private cacheKey = '';

  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        #host { overflow-x: auto; border-radius: 8px; }
        #host canvas { display: block; }
      </style>
      <section class="panel">
        <h2 class="panel-title"><span class="step">6</span>该档位下五档体型并排对比</h2>
        <div id="host"></div>
      </section>
    `;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.app?.destroy({ removeView: true });
    this.app = null;
  }

  protected override async onStateChange(state: AppState): Promise<void> {
    const rack = state.racks.find((r) => r.id === state.selectedRackId)!;
    const key = `${rack.id}:${state.selectedLevel}:${state.selectedPose}`;
    if (key === this.cacheKey && this.app) return;
    this.cacheKey = key;

    await this.ensureApp();
    this.layer?.removeChildren();
    const layer = this.layer!;
    state.bodies.forEach((body, i) => {
      const card = new Container();
      card.position.set(i * (CARD_W + GAP), 0);
      const frame = new Graphics();
      const fit = state.fitMatrix[i][state.selectedPose === 'standing' ? 0 : 1];
      const highlight = fit.fits;
      frame
        .rect(0, 0, CARD_W, CARD_H)
        .fill(COLORS.panel)
        .stroke({ width: highlight ? 2 : 1.5, color: highlight ? 0x059669 : COLORS.grid });
      card.addChild(frame);

      const poseView = renderLargePose(
        body,
        state.selectedPose,
        rack,
        state.selectedLevel,
        CARD_W,
        CARD_H - 52,
      );
      poseView.position.set(0, 44);
      card.addChild(poseView);

      const title = new Text({
        text: body.label,
        style: { fontSize: 12, fill: COLORS.text, fontWeight: 'bold' },
      });
      title.position.set(8, 8);
      card.addChild(title);

      const devMm = (rack.minHoleHeight + state.selectedLevel * rack.holeSpacing
        - fit.targetGripHeight) * 1000;
      const info = new Text({
        text: fit.fits
          ? `✓ 适配(目标差 ${devMm >= 0 ? '+' : ''}${devMm.toFixed(0)}mm)`
          : `✗ ${fit.reason === 'unreachable' ? '握持不可达' : '偏差'} ${Math.abs(devMm).toFixed(0)}mm`,
        style: { fontSize: 11, fill: fit.fits ? 0x059669 : COLORS.red, fontWeight: 'bold' },
      });
      info.position.set(8, CARD_H - 26);
      card.addChild(info);

      layer.addChild(card);
    });
  }

  private async ensureApp(): Promise<Application> {
    if (this.app) return this.app;
    this.host = this.$<HTMLDivElement>('#host');
    const width = 5 * CARD_W + 4 * GAP;
    const app = new Application();
    await app.init({
      width,
      height: CARD_H,
      background: COLORS.bg,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    this.host!.appendChild(app.canvas);
    this.layer = new Container();
    app.stage.addChild(this.layer);
    this.app = app;
    return app;
  }
}
