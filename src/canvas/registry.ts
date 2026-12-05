import type { UnfoldController } from './UnfoldController';
import type { PreviewController } from './PreviewController';

/** 跨组件访问画布控制器（工具栏按钮触发 fit/zoom 等） */
export const registry: {
  unfold: UnfoldController | null;
  preview: PreviewController | null;
} = {
  unfold: null,
  preview: null,
};
