import { actions, state } from '../state/store';
import ImportButton from './ImportButton';

function Logo() {
  return (
    <div class="brand-logo" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path d="M3 17c2 0 2-1.5 4-1.5S9 17 11 17s2-1.5 4-1.5S17 17 19 17s1.5-1 2-1.5" stroke="#67e8f9" stroke-width="1.6" stroke-linecap="round" />
        <path d="M12 4v6M12 4c-2 2-3 3.5-3 5a3 3 0 0 0 6 0c0-1.5-1-3-3-5Z" stroke="#22d3ee" stroke-width="1.6" stroke-linejoin="round" />
        <circle cx="12" cy="12.5" r="1.4" fill="#a5f3fc" />
      </svg>
    </div>
  );
}

export default function TopBar() {
  return (
    <header class="topbar">
      <div class="brand">
        <Logo />
        <div>
          <div class="brand-title">池底喷头三维摆位系统</div>
          <div class="brand-sub">Pool Nozzle Layout · SolidJS × Babylon.js</div>
        </div>
      </div>
      <div class="topbar-spacer" />
      <div class="topbar-actions">
        <ImportButton label="导入剖面" class="btn btn-icon" />
        <button class="btn btn-icon" onClick={() => actions.resetSample()} title="恢复内置示例水池与预置摆位">
          <span>↺</span> 示例工程
        </button>
        <button class="btn btn-icon" onClick={() => actions.persistOnly()} title="把当前摆位保存到本机浏览器">
          <span>💾</span> 保存
        </button>
        <button class="btn btn-primary btn-icon" onClick={() => actions.saveLayout()} title="保存摆位并生成喷头坐标表">
          <span>📋</span> 保存并生成坐标表
        </button>
      </div>
    </header>
  );
}
