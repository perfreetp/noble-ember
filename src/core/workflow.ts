// 引导推演流程编排：把任务叙述的八个环节落成可点击的状态动作。
import { rigStore, uiStore } from './store';
import { createScenarioStartState, WORKFLOW_STEPS } from './site-data';
import { sceneBridge } from '../three/bridge';
import type { RigState } from './types';

export function goStep(i: number) {
  const step = Math.max(0, Math.min(WORKFLOW_STEPS.length - 1, i));
  rigStore.patch({ workflowStep: step });
}

export function setActivePhoto(id: string | null) {
  rigStore.patch({ activePhotoId: id, cameraView: id ? 'photo' : 'persp' });
  if (id) sceneBridge.manager?.focusPhoto(id);
}

export function resetGuided() {
  rigStore.replace(createScenarioStartState());
  uiStore.set({ planOpen: false, reportOpen: false });
  sceneBridge.manager?.setCameraView('persp', null);
  uiStore.showToast('已复位到事故工况：H=2.5m、Z2 在原位、仅第 1 层主网', 'warn');
}

/** Z2 南移 0.6m（规定动作） */
export function shiftZ2South() {
  const s = rigStore.state;
  const z2 = s.supports.find((p) => p.id === 'Z2');
  if (!z2) return;
  if (z2.z > -3.8 + 0.01) {
    uiStore.showToast('Z2 已在南移 0.6m 后的位置', 'info');
  } else {
    rigStore.update((st) => {
      const target = st.supports.find((p) => p.id === 'Z2');
      if (target) target.z = Math.round((target.z + 0.6) * 100) / 100;
    });
    uiStore.showToast('Z2 东北支撑点已向南平移 0.60 m，正在重新计算遮挡…', 'ok');
  }
  goStep(5);
}

export function enableLayer(order: 2 | 3) {
  rigStore.update((s) => {
    const layer = s.layers.find((l) => l.order === order);
    if (layer) layer.enabled = true;
  });
  const layer = rigStore.state.layers.find((l) => l.order === order);
  uiStore.showToast(`已加挂${layer?.name ?? `第 ${order} 层`}，错位叠搭补缝`, 'ok');
  if (order === 2) goStep(6);
}

export function toggleHeatmap(on: boolean) {
  rigStore.patch({ showHeatmap: on });
  sceneBridge.manager?.setHeatmapVisible(on);
  if (on) {
    sceneBridge.manager?.setCameraView('top', null);
    goStep(6);
  }
}

export function openPlan() {
  uiStore.set({ planOpen: true });
}
export function openReport() {
  uiStore.set({ reportOpen: true });
}

/** 流程 dock 主按钮行为，返回按钮文案/是否可用由组件按状态计算 */
export function runDockPrimary(step: number): { label: string; act: string; disabled?: boolean } {
  const s = rigStore.state;
  switch (step) {
    case 0:
      return { label: '查看关键照片 PH-03（018°方位）', act: 'dock-photo03' };
    case 1:
      return { label: `确认选用 ${s.primaryProductId} 并挂网`, act: 'dock-confirm-catalog' };
    case 2:
      return { label: '按 H=2.5m 挂设，进入遮挡复核', act: 'dock-rig-check' };
    case 3:
      return { label: '翻到 PH-03 方位对照褶痕', act: 'dock-photo03' };
    case 4:
      return { label: '执行：Z2 向南挪 0.6 m', act: 'dock-shift' };
    case 5: {
      const l2 = s.layers.find((l) => l.order === 2)!;
      const l3 = s.layers.find((l) => l.order === 3)!;
      if (!l2.enabled) return { label: '加挂第 2 层加密网', act: 'dock-layer2' };
      if (!l3.enabled) return { label: '加挂第 3 层加密网', act: 'dock-layer3' };
      return { label: '查看露缝热力图', act: 'dock-heat' };
    }
    case 6: {
      const l2 = s.layers.find((l) => l.order === 2)!;
      const l3 = s.layers.find((l) => l.order === 3)!;
      if (!l2.enabled) return { label: '加挂第 2 层', act: 'dock-layer2' };
      if (!l3.enabled) return { label: '加挂第 3 层', act: 'dock-layer3' };
      return { label: '落成布置图', act: 'dock-plan' };
    }
    case 7:
      return { label: '打开布置图交付', act: 'dock-plan' };
    default:
      return { label: '下一步', act: 'dock-next' };
  }
}

export function handleDockAction(act: string) {
  const s: RigState = rigStore.state;
  switch (act) {
    case 'dock-photo03':
      setActivePhoto('PH-03');
      goStep(4);
      break;
    case 'dock-confirm-catalog':
      goStep(2);
      sceneBridge.manager?.setCameraView('persp', null);
      uiStore.showToast('产品图案与遮光率已随目录带入场景', 'ok');
      break;
    case 'dock-rig-check':
      rigStore.patch({ heightM: 2.5, tiltDeg: 0 });
      goStep(3);
      break;
    case 'dock-shift':
      shiftZ2South();
      break;
    case 'dock-layer2':
      enableLayer(2);
      break;
    case 'dock-layer3':
      enableLayer(3);
      break;
    case 'dock-heat':
      toggleHeatmap(true);
      break;
    case 'dock-plan':
      openPlan();
      goStep(7);
      break;
    case 'dock-next':
      goStep(s.workflowStep + 1);
      break;
    default:
      break;
  }
}
