// 成果弹窗：<plan-dialog> 布置图（SVG 预览 + 下载 SVG/PNG）
//          <report-dialog> 植被匹配结论报告（Markdown 渲染 + 下载 MD/HTML）
import { WC, define } from './base';
import { rigStore, uiStore } from '../core/store';
import { analysisStore } from '../core/store';
import { buildPlanSVG, buildReportMarkdown } from '../core/plan';
import { markdownToHtml, downloadText, downloadDataUrl, svgToPngDataUrl } from '../core/export';
import { runAnalysis } from '../core/analysis';
import { createScenarioStartState, VEGETATION } from '../core/site-data';
import type { AnalysisResult } from '../core/types';

class PlanDialog extends WC {
  private lastSvg = '';

  protected template(): string {
    return `
      <div class="modal-backdrop hidden" id="plan-backdrop">
        <div class="modal-sheet" role="dialog" aria-label="阵地伪装网布置图">
          <div class="modal-head">
            <h3>📐 阵地伪装网布置图（CW-047-PLAN-001）</h3>
            <span style="font-size:12px;color:var(--fg-mute)">随当前朝向/高度/层数/支撑点实时生成</span>
            <button class="btn sm ghost" data-act="close-plan">✕</button>
          </div>
          <div class="modal-body">
            <div class="plan-svg-wrap" id="plan-wrap"><div style="color:#8a8268;padding:40px">布置图绘制中…</div></div>
          </div>
          <div class="modal-foot">
            <button class="btn" data-act="export-svg">下载矢量 SVG</button>
            <button class="btn primary" data-act="export-png">下载 PNG（2× 高清）</button>
          </div>
        </div>
      </div>`;
  }

  protected afterBuild(): void {
    this.q<HTMLElement>('#plan-backdrop')?.addEventListener('click', (e) => {
      if (e.target === this.q('#plan-backdrop')) uiStore.set({ planOpen: false });
    });
  }

  protected refresh(): void {
    const open = uiStore.planOpen;
    this.q<HTMLElement>('#plan-backdrop')?.classList.toggle('hidden', !open);
    if (!open) return;
    this.lastSvg = buildPlanSVG(rigStore.state, analysisStore.result);
    const wrap = this.q<HTMLElement>('#plan-wrap');
    if (wrap) wrap.innerHTML = this.lastSvg;
  }

  protected action(act: string) {
    if (act === 'close-plan') uiStore.set({ planOpen: false });
    else if (act === 'export-svg') {
      if (!this.lastSvg) this.lastSvg = buildPlanSVG(rigStore.state, analysisStore.result);
      downloadText('阵地伪装网布置图_CW-047.svg', this.lastSvg, 'image/svg+xml;charset=utf-8');
      uiStore.showToast('布置图 SVG 已下载，可交伪装组照图架设', 'ok');
    } else if (act === 'export-png') {
      const svg = this.lastSvg || buildPlanSVG(rigStore.state, analysisStore.result);
      svgToPngDataUrl(svg, 2)
        .then((url) => {
          downloadDataUrl('阵地伪装网布置图_CW-047.png', url);
          uiStore.showToast('布置图 PNG（3360×2360）已下载', 'ok');
        })
        .catch(() => uiStore.showToast('PNG 光栅化失败，请改用 SVG 下载', 'warn'));
    }
  }
}

class ReportDialog extends WC {
  private beforeResult: AnalysisResult | null = null;
  private beforeLoading = false;

  protected template(): string {
    return `
      <div class="modal-backdrop hidden" id="report-backdrop">
        <div class="modal-sheet report" role="dialog" aria-label="网面植被匹配结论报告">
          <div class="modal-head">
            <h3>📄 网面与现地植被匹配结论 · 厂家选型改进建议</h3>
            <button class="btn sm ghost" data-act="close-report">✕</button>
          </div>
          <div class="modal-body">
            <article class="report-doc" id="report-doc"><p>报告整理中…</p></article>
          </div>
          <div class="modal-foot">
            <button class="btn" data-act="export-md">下载 Markdown</button>
            <button class="btn primary" data-act="export-html">下载 HTML 报告</button>
          </div>
        </div>
      </div>`;
  }

  protected afterBuild(): void {
    this.q<HTMLElement>('#report-backdrop')?.addEventListener('click', (e) => {
      if (e.target === this.q('#report-backdrop')) uiStore.set({ reportOpen: false });
    });
  }

  protected refresh(): void {
    const open = uiStore.reportOpen;
    this.q<HTMLElement>('#report-backdrop')?.classList.toggle('hidden', !open);
    if (!open) return;
    // 首次打开时补算“事故工况”（Z2 原位、仅主网）分析，仅缓存结果用于前后对比
    if (!this.beforeResult && !this.beforeLoading) {
      this.beforeLoading = true;
      runAnalysis(createScenarioStartState(), VEGETATION)
        .then((r) => { this.beforeResult = r; this.refresh(); })
        .catch((e) => { console.error(e); this.beforeLoading = false; });
    }
    const md = buildReportMarkdown(rigStore.state, analysisStore.result, this.beforeResult);
    const doc = this.q<HTMLElement>('#report-doc');
    if (doc) doc.innerHTML = markdownToHtml(md);
  }

  private currentMarkdown(): string {
    return buildReportMarkdown(rigStore.state, analysisStore.result, this.beforeResult);
  }

  protected action(act: string) {
    if (act === 'close-report') uiStore.set({ reportOpen: false });
    else if (act === 'export-md') {
      downloadText('网面植被匹配结论与厂家选型改进建议.md', this.currentMarkdown(), 'text/markdown;charset=utf-8');
      uiStore.showToast('匹配结论报告 Markdown 已下载（可直接发厂家）', 'ok');
    } else if (act === 'export-html') {
      const body = markdownToHtml(this.currentMarkdown());
      const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>网面植被匹配结论</title>
<style>body{background:#ece7d8;margin:0;padding:32px;font-family:"Microsoft YaHei",sans-serif}
.report-doc{max-width:900px;margin:0 auto;background:#fbf9f1;color:#23281d;border-radius:8px;padding:38px 46px;font-size:14px;line-height:1.75;box-shadow:0 10px 40px rgba(0,0,0,.2)}
h1{font-size:24px;border-bottom:3px solid #26301d;padding-bottom:10px}h2{font-size:18px;border-left:5px solid #7ca334;padding-left:10px;margin-top:26px}
blockquote{background:#eef2e2;border-left:4px solid #7ca334;padding:10px 16px}
table{border-collapse:collapse;width:100%;font-size:12.5px;margin:12px 0}th{background:#26301d;color:#f3efdd;padding:7px 9px;text-align:left}td{border:1px solid #d4cdb8;padding:6px 9px}
code{background:#e6e1cf;padding:1px 5px;border-radius:4px}hr{border:none;border-top:1px solid #c9c2aa}</style></head>
<body><article class="report-doc">${body}</article></body></html>`;
      downloadText('网面植被匹配结论与厂家选型改进建议.html', html, 'text/html;charset=utf-8');
      uiStore.showToast('HTML 报告已下载，可直接浏览器打开/打印', 'ok');
    }
  }
}

define('plan-dialog', PlanDialog);
define('report-dialog', ReportDialog);
