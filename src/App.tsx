import { createEffect, onCleanup, onMount } from 'solid-js';
import TopBar from './components/TopBar';
import CatalogPanel from './components/CatalogPanel';
import ZoneBar from './components/ZoneBar';
import CanvasStage from './components/CanvasStage';
import RightPanel from './components/RightPanel';
import ExportModal from './components/ExportModal';
import Toast from './components/Toast';
import { actions, state } from './state/store';
import { findConflicts } from './lib/arc';

export default function App() {
  // 干涉检查：开关/阈值/任何摆位变更后防抖重算（纯数学，全量两两检测）
  let checkTimer = 0;
  createEffect(() => {
    const enabled = state.interferenceEnabled;
    const threshold = state.threshold;
    state.revision; // 追踪所有摆位/选择/分区变更
    if (!enabled) {
      if (state.conflicts.length > 0) actions.setConflicts([]);
      return;
    }
    window.clearTimeout(checkTimer);
    checkTimer = window.setTimeout(() => {
      const pairs = findConflicts(state.nozzles, state.catalog, state.pool, threshold);
      actions.setConflicts(pairs);
    }, 120);
    onCleanup(() => window.clearTimeout(checkTimer));
  });

  // 快捷键：Delete 删除选中，Esc 关闭弹窗/退出框选/清除选择
  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const typing =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true;
      if (e.key === 'Escape') {
        if (state.exportOpen) actions.closeExport();
        else if (state.boxSelectMode) actions.setBoxSelectMode(false);
        else actions.clearSelection();
        return;
      }
      if (typing) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedIds.length > 0) {
        e.preventDefault();
        actions.removeSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  return (
    <div class="app-shell">
      <TopBar />
      <div class="body-grid">
        <CatalogPanel />
        <main class="center-col">
          <ZoneBar />
          <CanvasStage />
        </main>
        <RightPanel />
      </div>
      <footer class="statusbar">
        <span>
          <span class="dot-live" />
          Babylon.js WebGL 场景运行中
        </span>
        <span>喷头 {state.nozzles.length} 支</span>
        <span>分区 {state.pool.zones.length} 个</span>
        <span>
          干涉
          <span style={{ color: state.conflicts.length > 0 ? '#ff8787' : undefined }}>
            {' '}
            {state.interferenceEnabled ? `${state.conflicts.length} 处` : '未开启'}
          </span>
        </span>
        <span class="spacer" />
        <span>
          {state.savedAt
            ? `本机已保存 ${new Date(state.savedAt).toLocaleString('zh-CN', { hour12: false })}`
            : '尚未保存（可点顶部「保存并生成坐标表」）'}
        </span>
      </footer>
      <ExportModal />
      <Toast />
    </div>
  );
}
