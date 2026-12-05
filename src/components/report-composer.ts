import { Application, Container, Graphics, Text } from 'pixi.js';
import type { AppState } from '../state/store';
import { store } from '../state/store';
import { emitAppEvent } from '../state/events';
import { renderHeatmap } from '../render/heatmap-renderer';
import { COLORS } from '../render/draw';
import { BaseComponent, SHARED_CSS } from './base';

const REPORT_W = 1100;
const ROW_H = 26;
const TABLE_TOP = 356;

/**
 * 功能点 9:把覆盖热力图与偏差列表合成到一张检查图,
 * 支持导出 PNG 交给器械厂商评估档位设计。
 */
export class ReportComposer extends BaseComponent {
  private app: Application | null = null;
  private host: HTMLDivElement | null = null;
  private cacheKey = '';

  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        #host { overflow-x: auto; border-radius: 8px; }
        #host canvas { display: block; }
        .toolbar { display: flex; gap: 10px; margin-bottom: 12px; align-items: center; }
      </style>
      <section class="panel">
        <h2 class="panel-title"><span class="step">9</span>档位设计检查图(导出给器械厂商)</h2>
        <div class="toolbar">
          <button class="primary" id="export">导出 PNG 检查图</button>
          <span class="muted">图中包含:器械参数、覆盖热力图、全部体型 × 姿态的偏差明细表</span>
        </div>
        <div id="host"></div>
      </section>
    `;
    this.$('#export')!.addEventListener('click', () => void this.exportPng());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.app?.destroy({ removeView: true });
    this.app = null;
  }

  protected override async onStateChange(state: AppState): Promise<void> {
    const rack = state.racks.find((r) => r.id === state.selectedRackId)!;
    const key = rack.id;
    if (key === this.cacheKey && this.app) return;
    this.cacheKey = key;

    const app = await this.ensureApp(state);
    app.stage.removeChildren();
    app.stage.addChild(this.compose(state));
  }

  /** 组装整张检查图 */
  private compose(state: AppState): Container {
    const rack = state.racks.find((r) => r.id === state.selectedRackId)!;
    const root = new Container();
    const g = new Graphics();
    root.addChild(g);
    g.rect(0, 0, REPORT_W, this.reportHeight(state)).fill(0xffffff);

    // 标题
    const title = new Text({
      text: '训练架调节档位覆盖检查报告',
      style: { fontSize: 22, fill: COLORS.text, fontWeight: 'bold' },
    });
    title.position.set(24, 20);
    root.addChild(title);

    const sub = new Text({
      text:
        `${rack.name} · 孔距 ${(rack.holeSpacing * 1000).toFixed(0)}mm · ${rack.holeCount} 档 ` +
        `· 容差 ±${(rack.tolerance * 1000).toFixed(0)}mm · 体型范围 1550–1950mm(五档)`,
      style: { fontSize: 13, fill: COLORS.textLight },
    });
    sub.position.set(24, 52);
    root.addChild(sub);

    // 热力图
    const heat = renderHeatmap(state.coverage, rack, REPORT_W - 48, 240);
    heat.position.set(24, 80);
    root.addChild(heat);

    // 偏差明细表
    const tableTitle = new Text({
      text: '偏差明细表(mm,正值表示孔位高于理想握持点)',
      style: { fontSize: 15, fill: COLORS.text, fontWeight: 'bold' },
    });
    tableTitle.position.set(24, TABLE_TOP - 26);
    root.addChild(tableTitle);

    const cols = [
      { x: 24, w: 60, label: '序号' },
      { x: 84, w: 170, label: '体型' },
      { x: 254, w: 80, label: '姿态' },
      { x: 334, w: 130, label: '理想握持高' },
      { x: 464, w: 150, label: '最近档位/高度' },
      { x: 614, w: 110, label: '偏差' },
      { x: 724, w: 110, label: '可达性' },
      { x: 834, w: 120, label: '判定' },
      { x: 954, w: 120, label: '建议档位' },
    ];

    // 表头
    g.rect(24, TABLE_TOP, REPORT_W - 48, ROW_H).fill(0xf1f5f9);
    for (const c of cols) {
      const t = new Text({
        text: c.label,
        style: { fontSize: 12, fill: COLORS.text, fontWeight: 'bold' },
      });
      t.position.set(c.x + 6, TABLE_TOP + 6);
      root.addChild(t);
    }

    let y = TABLE_TOP + ROW_H;
    state.bodies.forEach((body, bi) => {
      (['standing', 'seated'] as const).forEach((pose, pi) => {
        const fit = state.fitMatrix[bi][pi];
        if ((bi + pi) % 2 === 0) g.rect(24, y, REPORT_W - 48, ROW_H).fill(0xfafbfc);
        const dev = fit.deviation * 1000;
        const values = [
          String(bi + 1),
          body.label,
          pose === 'standing' ? '站姿' : '坐姿',
          `${(fit.targetGripHeight * 1000).toFixed(0)}`,
          `第${fit.nearestLevel + 1}档/${(fit.nearestLevelHeight * 1000).toFixed(0)}`,
          `${dev >= 0 ? '+' : ''}${dev.toFixed(0)}`,
          fit.reachable ? '可达' : '不可达',
          fit.fits ? '适配' : fit.reason === 'unreachable' ? '不可达' : '超容差',
          `第${fit.suggestedLevel + 1}档`,
        ];
        cols.forEach((c, ci) => {
          const isWarn = (ci === 5 && !fit.fits) || (ci === 6 && !fit.reachable) || ci === 7 && !fit.fits;
          const t = new Text({
            text: values[ci],
            style: {
              fontSize: 12,
              fill: isWarn ? COLORS.red : COLORS.text,
              fontWeight: isWarn ? 'bold' : 'normal',
            },
          });
          t.position.set(c.x + 6, y + 6);
          root.addChild(t);
        });
        y += ROW_H;
      });
    });

    // 表边框与列分隔线
    g.rect(24, TABLE_TOP, REPORT_W - 48, y - TABLE_TOP).stroke({ width: 1, color: COLORS.grid });
    g.moveTo(24, TABLE_TOP + ROW_H).lineTo(REPORT_W - 24, TABLE_TOP + ROW_H)
      .stroke({ width: 1, color: COLORS.grid });

    const footer = new Text({
      text: `生成自「器械档位覆盖检查系统」 · 检查图含 ${state.bodies.length} 档体型 × 2 种姿态共 ${
        state.bodies.length * 2
      } 条配合记录`,
      style: { fontSize: 11, fill: COLORS.textLight },
    });
    footer.position.set(24, y + 14);
    root.addChild(footer);

    return root;
  }

  private reportHeight(state: AppState): number {
    return TABLE_TOP + ROW_H * (state.bodies.length * 2 + 1) + 44;
  }

  private async exportPng(): Promise<void> {
    if (!this.app) return;
    const canvas = this.app.renderer.extract.canvas(this.app.stage) as HTMLCanvasElement;
    const link = document.createElement('a');
    link.download = `档位覆盖检查图_${store.selectedRack.id}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    emitAppEvent('app:exported', { file: link.download });
  }

  private async ensureApp(state: AppState): Promise<Application> {
    if (this.app) return this.app;
    this.host = this.$<HTMLDivElement>('#host');
    const app = new Application();
    await app.init({
      width: REPORT_W,
      height: this.reportHeight(state),
      background: 0xffffff,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    this.host!.appendChild(app.canvas);
    this.app = app;
    return app;
  }
}
