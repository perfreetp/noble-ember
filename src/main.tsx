import { render } from 'solid-js/web';
import App from './App';
import { state, actions } from './store';
import { registry } from './canvas/registry';
import { buildProofZip } from './lib/exporter';
import { buildParametricDieline } from './model/dieline';
import { getPalette } from './model/palettes';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');
render(() => <App />, root);

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// 本地自动化/调试钩子（CDP 验证与排障用）
(window as unknown as { __studio?: unknown }).__studio = {
  state,
  actions,
  registry,
  /** 测试用：在页面内构建打样 ZIP，返回条目与 base64 */
  async buildProofZipB64() {
    const model = state.dieline ?? buildParametricDieline(state.dims);
    const palette = getPalette(state.paletteId, state.customPaper, state.customBrand);
    const { blob, entries } = await buildProofZip(state, model, palette);
    return { size: blob.size, entries, b64: await blobToBase64(blob) };
  },
};
