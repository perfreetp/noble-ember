import { Application, Container } from 'pixi.js';
import type { AppState } from '../state/store';
import { HEATMAP_H, HEATMAP_W, renderHeatmap } from '../render/heatmap-renderer';
import { COLORS } from '../render/draw';
import { BaseComponent, SHARED_CSS } from './base';

/** 功能点 5:档位覆盖热力图(颜色越深覆盖越全) */
export class CoverageHeatmap extends BaseComponent {
  private app: Application | null = null;
  private host: HTMLDivElement | null = null;
  private current: Container | null = null;
  private cacheKey = '';

  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        #host { overflow-x: auto; border-radius: 8px; }
        #host canvas { display: block; }
        .summary { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 12px; font-size: 12px; }
        .chip {
          background: #f8fafc; border: 1px solid var(--border);
          border-radius: 999px; padding: 5px 12px; color: var(--text);
        }
        .chip b { color: var(--primary); }
      </style>
      <section class="panel">
        <h2 class="panel-title"><span class="step">5</span>档位覆盖热力图</h2>
        <div id="host"></div>
        <div class="summary" id="summary"></div>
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
    const key = `${rack.id}:${state.selectedPose}`;
    if (key === this.cacheKey && this.app) return;
    this.cacheKey = key;

    const app = await this.ensureApp();
    if (this.current) {
      app.stage.removeChild(this.current);
      this.current.destroy({ children: true });
    }
    this.current = renderHeatmap(state.coverage, rack);
    app.stage.addChild(this.current);

    // 汇总:零覆盖档位数、全覆盖档位数、平均覆盖
    const zeros = state.coverage.filter((c) => c.total === 0).length;
    const full = state.coverage.filter((c) => c.standing === 5 && c.seated === 5).length;
    const totalCover = state.coverage.reduce((s, c) => s + c.total, 0);
    const avg = (totalCover / (state.coverage.length || 1)).toFixed(1);
    this.$('#summary')!.innerHTML = `
      <span class="chip">档位总数 <b>${rack.holeCount}</b></span>
      <span class="chip">零覆盖档位 <b>${zeros}</b></span>
      <span class="chip">双姿态全覆盖档位 <b>${full}</b></span>
      <span class="chip">单档平均覆盖 <b>${avg}</b> 个体型·姿态</span>
    `;
  }

  private async ensureApp(): Promise<Application> {
    if (this.app) return this.app;
    this.host = this.$<HTMLDivElement>('#host');
    const app = new Application();
    await app.init({
      width: HEATMAP_W,
      height: HEATMAP_H,
      background: COLORS.panel,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    this.host!.appendChild(app.canvas);
    this.app = app;
    return app;
  }
}
