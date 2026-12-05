import { Application, Container } from 'pixi.js';
import type { AppState } from '../state/store';
import { store } from '../state/store';
import type { FitResult } from '../domain/types';
import { buildPosePoints, suggestLevels } from '../domain/fit';
import { pointDistance } from '../domain/ik';
import { renderLargePose } from '../render/pose-renderer';
import { COLORS } from '../render/draw';
import { BaseComponent, SHARED_CSS } from './base';

const VIEW_W = 440;
const VIEW_H = 420;

/** 功能点 8:红框缩略图放大查看偏差距离与建议调节档位 */
export class DetailModal extends BaseComponent {
  private app: Application | null = null;
  private layer: Container | null = null;
  private host: HTMLDivElement | null = null;

  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        .backdrop {
          position: fixed; inset: 0;
          background: rgba(17, 24, 39, 0.55);
          display: none; align-items: center; justify-content: center;
          z-index: 100; padding: 24px;
        }
        :host([open]) .backdrop { display: flex; }
        .dialog {
          background: #fff; border-radius: 14px;
          width: min(920px, 100%);
          max-height: 90vh; overflow: auto;
          padding: 22px;
          box-shadow: 0 20px 50px rgba(0,0,0,.25);
        }
        .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
        .head h3 { margin: 0; font-size: 17px; }
        .close { font-size: 20px; line-height: 1; padding: 4px 10px; }
        .content { display: grid; grid-template-columns: minmax(300px, 440px) 1fr; gap: 20px; }
        @media (max-width: 800px) { .content { grid-template-columns: 1fr; } }
        #host canvas { display: block; border-radius: 8px; }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th, td { padding: 8px 6px; border-bottom: 1px solid var(--border); text-align: left; }
        th { color: var(--text-light); font-weight: 600; font-size: 12px; }
        td.num { font-variant-numeric: tabular-nums; }
        .badge {
          display: inline-block; padding: 2px 8px; border-radius: 999px;
          font-size: 12px; font-weight: 700;
        }
        .badge.bad { background: #fee2e2; color: var(--danger); }
        .badge.good { background: #d1fae5; color: var(--success); }
        .suggestion { margin-top: 14px; }
        .suggestion li { margin-bottom: 6px; font-size: 13px; }
        .apply { margin-top: 10px; }
      </style>
      <div class="backdrop" id="backdrop">
        <div class="dialog" role="dialog" aria-modal="true">
          <div class="head">
            <h3 id="title">配合详情</h3>
            <button class="close" id="close" aria-label="关闭">×</button>
          </div>
          <div class="content">
            <div id="host"></div>
            <div>
              <div id="summary"></div>
              <table>
                <thead><tr><th>测量项</th><th>数值</th></tr></thead>
                <tbody id="metrics"></tbody>
              </table>
              <div class="suggestion">
                <strong style="font-size:13px">建议调节档位(按偏差升序)</strong>
                <ul id="suggestions" style="padding-left:18px;margin:8px 0 0"></ul>
                <button class="primary apply" id="apply">采用第 1 条建议并联动滑块</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    this.$('#close')!.addEventListener('click', () => store.closeDetail());
    this.$('#backdrop')!.addEventListener('click', (e) => {
      if (e.target === this.$('#backdrop')) store.closeDetail();
    });
    this.$('#apply')!.addEventListener('click', () => {
      const first = this.$<HTMLElement>('#suggestions li[data-level]');
      if (first) store.setLevel(Number(first.dataset.level));
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.app?.destroy({ removeView: true });
    this.app = null;
  }

  protected override async onStateChange(state: AppState): Promise<void> {
    const detail = state.detail;
    this.toggleAttribute('open', detail !== null);
    if (!detail) return;
    // 防御:切架等原因导致 detail 与当前矩阵不一致时关闭弹窗
    if (detail.bodyIndex >= state.fitMatrix.length) {
      store.closeDetail();
      return;
    }

    const rack = state.racks.find((r) => r.id === state.selectedRackId)!;
    const body = state.bodies[detail.bodyIndex];
    const fit: FitResult = state.fitMatrix[detail.bodyIndex][detail.pose === 'standing' ? 0 : 1];

    this.$('#title')!.textContent =
      `${body.label} · ${detail.pose === 'standing' ? '站姿' : '坐姿'}配合详情`;

    // 放大姿态图
    await this.ensureApp();
    this.layer?.removeChildren();
    const view = renderLargePose(body, detail.pose, rack, fit.nearestLevel, VIEW_W, VIEW_H);
    this.layer!.addChild(view);

    // 关节—握把距离(基于实际姿态关键点)
    const pts = buildPosePoints(body, detail.pose, rack, fit.nearestLevel);
    const wristToGrip = pointDistance(pts.wrist, pts.grip) * 1000;
    const shoulderToGrip = pointDistance(pts.shoulder, pts.grip) * 1000;
    const armTotal = (body.upperArm + body.forearm + body.hand) * 1000;
    const verticalGap = (pts.grip.y - pts.targetGrip.y) * 1000;

    this.$('#summary')!.innerHTML = `
      <p style="margin:0 0 12px">
        <span class="badge ${fit.fits ? 'good' : 'bad'}">
          ${fit.fits ? '适配' : fit.reason === 'unreachable' ? '握持不可达' : '档位对不上'}
        </span>
        <span class="muted" style="margin-left:8px">容差 ±${(rack.tolerance * 1000).toFixed(0)}mm</span>
      </p>`;

    const mm = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(0)}mm`;
    const handMm = body.hand * 1000;
    // 腕→握把本就约等于一个手长;仅当超出手长 25mm 以上(手够不到握把)才告警
    const wristGapWarn = wristToGrip > handMm + 25;
    const rows: Array<[string, string, boolean?]> = [
      ['理想握持高度', `${(fit.targetGripHeight * 1000).toFixed(0)}mm`],
      ['当前档位孔位高度', `${(fit.nearestLevelHeight * 1000).toFixed(0)}mm(第${fit.nearestLevel + 1}档)`],
      ['垂直偏差(孔位−理想)', mm(verticalGap), Math.abs(verticalGap) > rack.tolerance * 1000],
      [`腕关节→握把距离(手长 ${handMm.toFixed(0)}mm)`, `${wristToGrip.toFixed(0)}mm`, wristGapWarn],
      ['肩关节→握把直线距离', `${shoulderToGrip.toFixed(0)}mm`],
      ['手臂最大可及长度', `${armTotal.toFixed(0)}mm`, shoulderToGrip > armTotal],
    ];
    this.$('#metrics')!.innerHTML = rows
      .map(
        ([k, v, warn]) => `
        <tr>
          <td>${k}</td>
          <td class="num" style="${warn ? 'color:var(--danger);font-weight:700' : ''}">${v}</td>
        </tr>`,
      )
      .join('');

    const suggestions = suggestLevels(rack, fit.targetGripHeight, 4);
    this.$('#suggestions')!.innerHTML = suggestions
      .map((s, i) => {
        const dev = s.deviation * 1000;
        const ok = Math.abs(dev) <= rack.tolerance * 1000;
        return `<li data-level="${s.level}">
          ${i === 0 ? '➡ ' : ''}第 ${s.level + 1} 档 · 孔位 ${(s.height * 1000).toFixed(0)}mm
          · 偏差 ${dev >= 0 ? '+' : ''}${dev.toFixed(0)}mm
          ${ok ? '<span class="badge good" style="margin-left:6px">容差内</span>' : ''}
        </li>`;
      })
      .join('');
  }

  private async ensureApp(): Promise<Application> {
    if (this.app) return this.app;
    this.host = this.$<HTMLDivElement>('#host');
    const app = new Application();
    await app.init({
      width: VIEW_W,
      height: VIEW_H,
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
