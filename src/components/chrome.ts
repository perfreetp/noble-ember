// 框架外壳：<app-shell> 总体布局、<workflow-bar> 八步流程条、
// <workflow-dock> 当前步骤行动条、<toast-host> 轻提示。
import { WC, define } from './base';
import { rigStore, uiStore } from '../core/store';
import { WORKFLOW_STEPS } from '../core/site-data';
import { goStep, runDockPrimary, handleDockAction, resetGuided, openPlan, openReport } from '../core/workflow';

class AppShell extends WC {
  protected template(): string {
    return `
      <div class="shell">
        <header class="topbar">
          <div class="brand">
            <div class="brand-mark"></div>
            <div>
              <h1>阵地伪装网布置推演台</h1>
              <div class="sub">CW-047 北区 047 号阵地 · 勘察建模 → 选网 → 挂设 → 复核 → 加密 → 出图交付</div>
            </div>
          </div>
          <workflow-bar></workflow-bar>
          <div class="top-actions">
            <button class="btn ghost sm" data-act="reset-scenario" title="回到 H=2.5m、Z2 原位、仅主网的事故工况">↺ 引导复位</button>
            <button class="btn amber" data-act="open-report">📄 匹配报告</button>
            <button class="btn primary" data-act="open-plan">📐 生成布置图</button>
          </div>
        </header>
        <div class="workspace">
          <div class="col">
            <survey-panel></survey-panel>
            <catalog-panel></catalog-panel>
          </div>
          <div class="center-col">
            <scene-view></scene-view>
            <workflow-dock></workflow-dock>
          </div>
          <div class="col">
            <rig-panel></rig-panel>
            <layers-panel></layers-panel>
            <analysis-panel></analysis-panel>
          </div>
        </div>
        <plan-dialog></plan-dialog>
        <report-dialog></report-dialog>
        <toast-host></toast-host>
      </div>`;
  }

  protected action(act: string) {
    if (act === 'open-plan') openPlan();
    else if (act === 'open-report') openReport();
    else if (act === 'reset-scenario') resetGuided();
  }
}

class WorkflowBar extends WC {
  protected template(): string {
    return `<nav class="workflow-bar" id="wf-bar"></nav>`;
  }
  protected refresh(): void {
    const cur = rigStore.state.workflowStep;
    const bar = this.q<HTMLElement>('#wf-bar');
    if (!bar) return;
    bar.innerHTML = WORKFLOW_STEPS.map((st, i) => {
      const cls = i < cur ? 'done' : i === cur ? 'current' : '';
      const dot = i < cur ? '✓' : String(i + 1);
      return `${i > 0 ? '<span class="line"></span>' : ''}
        <div class="wf-step ${cls}" data-act="wf-step" data-i="${i}" title="${st.desc}">
          <span class="dot">${dot}</span><span class="t">${st.title}</span>
        </div>`;
    }).join('');
  }
  protected action(act: string, el: HTMLElement) {
    if (act === 'wf-step') goStep(Number(el.dataset.i));
  }
}

class WorkflowDock extends WC {
  protected template(): string {
    return `
      <div class="wd-card">
        <div class="wd-step-no" id="wd-no">1</div>
        <div class="wd-text">
          <div class="t" id="wd-title"></div>
          <div class="d" id="wd-desc"></div>
        </div>
        <div class="wd-actions">
          <button class="btn" data-act="wd-prev" id="wd-prev">上一步</button>
          <button class="btn primary" data-act="wd-primary" id="wd-primary"></button>
        </div>
      </div>`;
  }
  protected refresh(): void {
    const i = rigStore.state.workflowStep;
    const st = WORKFLOW_STEPS[i];
    this.q<HTMLElement>('#wd-no')!.textContent = String(i + 1);
    this.q<HTMLElement>('#wd-title')!.textContent = `第 ${i + 1} 步 · ${st.title}`;
    this.q<HTMLElement>('#wd-desc')!.textContent = st.desc;
    const primary = runDockPrimary(i);
    const btn = this.q<HTMLButtonElement>('#wd-primary')!;
    btn.textContent = primary.label;
    btn.dataset.actDef = primary.act;
    this.q<HTMLButtonElement>('#wd-prev')!.disabled = i === 0;
  }
  protected action(act: string) {
    const i = rigStore.state.workflowStep;
    if (act === 'wd-prev') goStep(i - 1);
    else if (act === 'wd-primary') {
      const def = runDockPrimary(i);
      handleDockAction(def.act);
    }
  }
}

class ToastHost extends WC {
  protected template(): string {
    return `<div class="toast-wrap" id="toast-wrap"></div>`;
  }
  protected refresh(): void {
    const wrap = this.q<HTMLElement>('#toast-wrap');
    if (!wrap) return;
    const t = uiStore.toast;
    wrap.innerHTML = t
      ? `<div class="toast ${t.kind}"><span>${t.kind === 'ok' ? '✓' : t.kind === 'warn' ? '⚠' : 'ℹ'}</span><span>${t.text}</span></div>`
      : '';
  }
}

define('app-shell', AppShell);
define('workflow-bar', WorkflowBar);
define('workflow-dock', WorkflowDock);
define('toast-host', ToastHost);
