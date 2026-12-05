// 入口：引入全局样式 → 注册全部 Web Components → 挂载外壳 → 启动状态/分析控制器。
import './styles/app.css';

import './components/chrome';
import './components/scene-view';
import './components/left-panels';
import './components/right-panels';
import './components/dialogs';

import { startController } from './core/controller';

const app = document.getElementById('app');
if (!app) throw new Error('#app root not found');

const shell = document.createElement('app-shell');
app.appendChild(shell);

// 外壳与全部自定义元素已同步连接，sceneBridge.manager 已就绪。
startController();

// 调试/自动化自检钩子（不影响应用）
import { rigStore as _rig, analysisStore as _an } from './core/store';
declare global { interface Window { __CW?: unknown } }
window.__CW = { rigStore: _rig, analysisStore: _an };
