import type { AppState } from '../state/store';
import { store } from '../state/store';

/**
 * 所有自定义元素的基类:
 * - 自动挂 Shadow DOM 并注入共享样式
 * - 订阅全局 store,状态变化时调用 onStateChange
 */
export abstract class BaseComponent extends HTMLElement {
  protected shadow: ShadowRoot;
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.render(this.shadow, store.snapshot);
    this.unsubscribe = store.subscribe((state) => this.onStateChange(state));
    this.onStateChange(store.snapshot);
  }

  disconnectedCallback(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** 首次挂载时构建 DOM(只执行一次) */
  protected abstract render(root: ShadowRoot, state: AppState): void;

  /** 每次状态更新时刷新,默认空实现 */
  protected onStateChange(_state: AppState): void {}

  /** 查询 shadow 内元素的便捷方法 */
  protected $<T extends Element = HTMLElement>(selector: string): T | null {
    return this.shadow.querySelector<T>(selector);
  }

  protected $all<T extends Element = HTMLElement>(selector: string): T[] {
    return Array.from(this.shadow.querySelectorAll<T>(selector));
  }
}

export const SHARED_CSS = `
  :host {
    --bg: #f3f4f6;
    --panel: #ffffff;
    --border: #e5e7eb;
    --text: #1f2937;
    --text-light: #6b7280;
    --primary: #2563eb;
    --primary-light: #dbeafe;
    --danger: #dc2626;
    --success: #059669;
    --warning: #f59e0b;
    font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
    color: var(--text);
    box-sizing: border-box;
  }
  * { box-sizing: border-box; }
  .panel {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 16px;
  }
  .panel-title {
    margin: 0 0 12px;
    font-size: 15px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .panel-title .step {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--primary);
    color: #fff;
    font-size: 12px;
  }
  button {
    font-family: inherit;
    cursor: pointer;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #fff;
    padding: 8px 14px;
    font-size: 13px;
    color: var(--text);
    transition: background .15s, border-color .15s;
  }
  button:hover { border-color: var(--primary); }
  button.primary {
    background: var(--primary);
    color: #fff;
    border-color: var(--primary);
  }
  button.primary:disabled {
    background: #9ca3af;
    border-color: #9ca3af;
    cursor: not-allowed;
  }
  select, input[type="range"] { font-family: inherit; }
  .muted { color: var(--text-light); font-size: 12px; }
`;
