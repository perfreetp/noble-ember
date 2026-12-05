// 应用控制器：把 rigStore 的参数变化接到场景同步（rAF 合并）与
// manifold 分析（防抖 + 序号过期保护）。纯显示开关不触发几何重算。
import { rigStore, analysisStore } from './store';
import { runAnalysis } from './analysis';
import { VEGETATION } from './site-data';
import { sceneBridge } from '../three/bridge';
import type { RigState } from './types';

let syncQueued = false;
let analysisTimer: ReturnType<typeof setTimeout> | null = null;
let analysisSeq = 0;
let lastSig = '';

function geometrySignature(s: RigState): string {
  return JSON.stringify([
    s.heightM, s.tiltDeg, s.yawDeg, s.drapeM, s.widthM, s.depthM,
    s.supports.map((p) => [p.id, p.x, p.z, p.heightOffset]),
    s.layers.map((l) => [l.id, l.productId, l.enabled, l.offsetU, l.offsetV, l.rotDeg, l.opacity]),
    s.primaryProductId,
  ]);
}

function syncScene() {
  if (syncQueued) return;
  syncQueued = true;
  requestAnimationFrame(() => {
    syncQueued = false;
    sceneBridge.manager?.sync(rigStore.state);
  });
}

export function scheduleAnalysis(delay = 320) {
  if (analysisTimer) clearTimeout(analysisTimer);
  const seq = ++analysisSeq;
  analysisStore.setComputing(true);
  analysisTimer = setTimeout(async () => {
    try {
      const result = await runAnalysis(rigStore.state, VEGETATION);
      if (seq !== analysisSeq) return; // 已有更新的一次计算
      analysisStore.setResult(result);
      sceneBridge.manager?.applyAnalysis(result);
    } catch (err) {
      console.error('[analysis] 计算失败', err);
      if (seq === analysisSeq) analysisStore.setComputing(false);
    }
  }, delay);
}

export function refreshAnalysisNow() {
  scheduleAnalysis(0);
}

let started = false;
export function startController() {
  if (started) return;
  started = true;
  lastSig = geometrySignature(rigStore.state);

  rigStore.subscribe(() => {
    syncScene();
    const sig = geometrySignature(rigStore.state);
    if (sig !== lastSig) {
      lastSig = sig;
      scheduleAnalysis();
    }
  });

  // 首帧：同步场景并立即开始首次分析（manifold WASM 初始化含在内）
  sceneBridge.manager?.sync(rigStore.state);
  scheduleAnalysis(60);
}
