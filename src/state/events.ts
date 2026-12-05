/** 组件间解耦通信的自定义事件名(挂在 window 上) */
export const APP_EVENTS = {
  /** 请求开始批量生成 */
  GENERATE: 'app:generate',
  /** 打开配合详情弹窗,detail: { bodyIndex, pose } */
  OPEN_DETAIL: 'app:open-detail',
  /** 导出检查图(PNG) */
  EXPORT_REPORT: 'app:export-report',
} as const;

export interface OpenDetailDetail {
  bodyIndex: number;
  pose: 'standing' | 'seated';
}

export function emitAppEvent(name: string, detail?: unknown): void {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}
