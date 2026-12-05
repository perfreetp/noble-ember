import { createSignal } from 'solid-js';
import { actions } from '../store';
import { ImportButton } from './ImportControls';
import { Icon } from './controls';
import { doExportZip } from './exportActions';

export default function TopBar() {
  const [busy, setBusy] = createSignal(false);
  const onExport = async () => {
    setBusy(true);
    try {
      await doExportZip();
    } finally {
      setBusy(false);
    }
  };
  return (
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
            <path d="M3 7.5L12 3l9 4.5v9L12 21l-9-4.5v-9z" />
            <path d="M3 7.5L12 12l9-4.5M12 12v9" />
            <path d="M8.5 5.2L17.5 9.7" opacity="0.6" />
          </svg>
        </span>
        <div class="brand-text">
          <h1>盒型展开 · 入盒陈列排版工作室</h1>
          <p>Dieline &amp; In-Box Display Layout · SolidJS + Fabric.js</p>
        </div>
      </div>
      <div class="topbar-actions">
        <span class="env-chip"><span class="env-dot" />本地渲染 · 数据不出浏览器</span>
        <ImportButton label="导入刀线" />
        <button type="button" class="btn btn-primary" disabled={busy()} onClick={onExport}>
          <Icon name="download" size={16} />
          {busy() ? '打包中…' : '导出打样包'}
        </button>
      </div>
    </header>
  );
}
