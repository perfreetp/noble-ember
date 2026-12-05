import type { AppState } from '../state/store';
import { BaseComponent, SHARED_CSS } from './base';

/** 功能点 1:五档体型卡片列表 */
export class BodyCards extends BaseComponent {
  protected override render(root: ShadowRoot): void {
    root.innerHTML = `
      <style>
        ${SHARED_CSS}
        .grid {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 10px;
        }
        .card {
          border: 1px solid var(--border);
          border-radius: 10px;
          padding: 12px 10px;
          background: linear-gradient(180deg, #fff 0%, #f8fafc 100%);
          text-align: center;
        }
        .card .idx {
          display: inline-flex;
          width: 24px; height: 24px;
          border-radius: 50%;
          background: var(--primary-light);
          color: var(--primary);
          font-weight: 700;
          font-size: 12px;
          align-items: center; justify-content: center;
          margin-bottom: 6px;
        }
        .card .name { font-weight: 700; font-size: 13px; margin-bottom: 8px; }
        .card dl {
          margin: 0;
          display: grid;
          grid-template-columns: auto 1fr;
          gap: 3px 8px;
          font-size: 11px;
          text-align: left;
        }
        .card dt { color: var(--text-light); }
        .card dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
      </style>
      <section class="panel">
        <h2 class="panel-title"><span class="step">1</span>体型参数(身高 155–195cm,五档)</h2>
        <div class="grid" id="cards"></div>
      </section>
    `;
  }

  protected override onStateChange(state: AppState): void {
    const wrap = this.$('#cards');
    if (!wrap || wrap.children.length === state.bodies.length) return;
    wrap.innerHTML = state.bodies
      .map(
        (b) => `
      <div class="card">
        <span class="idx">${b.index + 1}</span>
        <div class="name">${b.label}</div>
        <dl>
          <dt>肩宽</dt><dd data-k="shoulderWidth">${(b.shoulderWidth * 1000).toFixed(0)}mm</dd>
          <dt>臂展</dt><dd data-k="armSpan">${(b.armSpan * 1000).toFixed(0)}mm</dd>
          <dt>上臂</dt><dd data-k="upperArm">${(b.upperArm * 1000).toFixed(0)}mm</dd>
          <dt>前臂</dt><dd data-k="forearm">${(b.forearm * 1000).toFixed(0)}mm</dd>
          <dt>肩高</dt><dd data-k="shoulderHeight">${(b.shoulderHeight * 1000).toFixed(0)}mm</dd>
        </dl>
      </div>`,
      )
      .join('');
  }
}
