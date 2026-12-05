// SceneManager 与 UI 组件之间的桥（避免组件层层传引用）。
import type { SceneManager } from './SceneManager';

export const sceneBridge: { manager: SceneManager | null } = { manager: null };
