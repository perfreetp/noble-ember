import { render } from 'solid-js/web';
import App from './App';
import './styles.css';

const root = document.getElementById('app');
if (!root) throw new Error('#app not found');

render(() => <App />, root);

// 开发环境暴露调试句柄，供自动化冒烟测试使用
if (import.meta.env.DEV) {
  void Promise.all([import('./state/store'), import('./babylon/instance')]).then(([store, inst]) => {
    (window as unknown as Record<string, unknown>).__app = {
      state: store.state,
      actions: store.actions,
      holder: inst.controllerHolder,
    };
  });
}
