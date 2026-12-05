// Web Components 基类：统一订阅三个仓库、事件委托、滑块拖拽时跳过刷新。
import { rigStore, analysisStore, uiStore } from '../core/store';

export abstract class WC extends HTMLElement {
  private unsubs: (() => void)[] = [];
  private built = false;

  connectedCallback() {
    if (this.built) return;
    this.built = true;
    this.innerHTML = this.template();
    this.afterBuild();
    this.addEventListener('click', this.handleClick);
    this.addEventListener('input', this.handleInput);
    this.addEventListener('change', this.handleChange);
    this.unsubs.push(rigStore.subscribe(() => this.onRigChange()));
    this.unsubs.push(analysisStore.subscribe(() => this.refresh()));
    this.unsubs.push(uiStore.subscribe(() => this.refresh()));
    this.refresh();
  }

  disconnectedCallback() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
  }

  protected abstract template(): string;
  /** 首次构建后绑定特殊引用 */
  protected afterBuild(): void {}
  /** 仓库变化时刷新动态内容（默认全量 refresh） */
  protected onRigChange(): void {
    if (this.rangeInteracting()) return;
    this.refresh();
  }
  protected refresh(): void {}

  /** 正在拖拽本组件内滑块时，避免 innerHTML/值回写打断拖拽 */
  protected rangeInteracting(): boolean {
    const a = document.activeElement as HTMLInputElement | null;
    return !!a && this.contains(a) && a.type === 'range';
  }

  private handleClick = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!el || !this.contains(el)) return;
    this.action(el.dataset.act!, el, e);
  };
  private handleInput = (e: Event) => {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLInputElement && el.dataset.bind) this.bindInput(el);
  };
  private handleChange = (e: Event) => {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLInputElement && el.dataset.bind) this.bindInput(el);
    if (el instanceof HTMLSelectElement && el.dataset.bind) this.bindSelect(el);
  };

  protected action(_act: string, _el: HTMLElement, _e: Event): void {}
  protected bindInput(_el: HTMLInputElement): void {}
  protected bindSelect(_el: HTMLSelectElement): void {}

  protected q<T extends HTMLElement = HTMLElement>(sel: string): T | null {
    return this.querySelector<T>(sel);
  }
}

/** 注册自定义元素的小工具 */
export function define(tag: string, cls: typeof HTMLElement) {
  if (!customElements.get(tag)) customElements.define(tag, cls);
}
