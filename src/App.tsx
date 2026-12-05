import { createEffect, onMount } from 'solid-js';
import TopBar from './components/TopBar';
import FoldBar from './components/FoldBar';
import UnfoldView from './components/UnfoldView';
import PreviewView from './components/PreviewView';
import Inspector from './components/Inspector';
import { actions, state } from './store';
import { parseDielineSvg } from './model/importDieline';

export default function App() {
  // 功能4：智能跟随开启时，开窗位置跟随产品按键/Logo 锚点簇
  createEffect(() => {
    const p = state.product;
    if (!p.followKeys || !state.window) return;
    // 显式依赖产品几何与类型
    void p.lx;
    void p.ly;
    void p.w;
    void p.h;
    void p.type;
    actions.followWindowToKeys();
  });

  // 验证/演示入口：#sample-dieline 自动载入内置示例刀线
  onMount(async () => {
    if (window.location.hash.includes('sample')) {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}sample-dieline.svg`);
        const text = await res.text();
        actions.loadImportedModel(parseDielineSvg(text, 'sample-dieline.svg'), 'sample-dieline.svg');
      } catch {
        /* 忽略演示入口失败 */
      }
    }
  });

  return (
    <div class="app-shell">
      <TopBar />
      <main class="workspace">
        <UnfoldView />
        <PreviewView />
        <Inspector />
      </main>
      <FoldBar />
    </div>
  );
}
