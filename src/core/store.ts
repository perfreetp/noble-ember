// 极简响应式状态仓库（原生 TS，无框架）。
import { createInitialState } from './site-data';
import type { AnalysisResult, RigState } from './types';

type Listener = () => void;

class RigStore {
  state: RigState = createInitialState();
  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  /** 以可变草稿方式修改状态，自动递增 rev 并通知 */
  update(mutator: (s: RigState) => void) {
    mutator(this.state);
    this.state = { ...this.state, rev: this.state.rev + 1 };
    this.emit();
  }

  /** 整体替换（引导流程复位等） */
  replace(next: RigState) {
    this.state = { ...next, rev: next.rev + 1 };
    this.emit();
  }

  patch(p: Partial<RigState>) {
    this.state = { ...this.state, ...p, rev: this.state.rev + 1 };
    this.emit();
  }
}

export const rigStore = new RigStore();

/** 分析结果仓库（manifold 计算异步，与参数状态解耦） */
class AnalysisStore {
  result: AnalysisResult | null = null;
  computing = false;
  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }
  setComputing(v: boolean) {
    this.computing = v;
    this.emit();
  }
  setResult(r: AnalysisResult) {
    this.result = r;
    this.computing = false;
    this.emit();
  }
}

export const analysisStore = new AnalysisStore();

/** UI 临时状态（弹窗、选中项等，不进入场景版本） */
class UiStore {
  planOpen = false;
  reportOpen = false;
  catalogProductId: string | null = null;
  selectedSupportId: string | null = null;
  toast: { id: number; text: string; kind: 'info' | 'ok' | 'warn' } | null = null;
  private listeners = new Set<Listener>();
  private toastSeq = 0;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }
  set(p: Partial<UiStore>) {
    Object.assign(this, p);
    this.emit();
  }
  showToast(text: string, kind: 'info' | 'ok' | 'warn' = 'info') {
    const id = ++this.toastSeq;
    this.toast = { id, text, kind };
    this.emit();
    setTimeout(() => {
      if (this.toast?.id === id) {
        this.toast = null;
        this.emit();
      }
    }, 3600);
  }
}

export const uiStore = new UiStore();
