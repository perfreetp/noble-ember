import type { SceneController } from './SceneController';

// 供右侧面板/弹窗调用 3D 控制器指令（聚焦、重置视角）
export const controllerHolder: { current: SceneController | null } = { current: null };
