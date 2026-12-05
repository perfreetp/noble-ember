import { BaseComponent, SHARED_CSS } from './base';

/** 应用整体布局:按功能点顺序纵向编排各面板 */
export class AppRoot extends BaseComponent {
  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        :host { display: block; background: var(--bg); min-height: 100vh; }
        header {
          background: linear-gradient(120deg, #1e3a8a, #2563eb);
          color: #fff;
          padding: 22px 28px;
        }
        header h1 { margin: 0; font-size: 21px; }
        header p { margin: 6px 0 0; font-size: 13px; opacity: .85; }
        main {
          max-width: 1180px;
          margin: 0 auto;
          padding: 20px 24px 48px;
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .two-col {
          display: grid;
          grid-template-columns: 1fr;
          gap: 18px;
        }
        @media (min-width: 1280px) {
          .two-col { grid-template-columns: 1fr 1fr; }
        }
      </style>
      <header>
        <h1>器械配合姿态批量生成与档位覆盖检查系统</h1>
        <p>五档体型(155–195cm) × 站/坐姿态 · 两骨 IK 姿态解算 · PixiJS 二维绘制 · 覆盖热力图与厂商检查图导出</p>
      </header>
      <main>
        <body-cards></body-cards>
        <rack-selector></rack-selector>
        <scale-strip></scale-strip>
        <pose-grid></pose-grid>
        <level-compare></level-compare>
        <coverage-heatmap></coverage-heatmap>
        <report-composer></report-composer>
        <detail-modal></detail-modal>
      </main>
    `;
  }
}
