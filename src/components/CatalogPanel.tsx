import { For } from 'solid-js';
import { actions, state } from '../state/store';
import { samplePoolFileJson } from '../data/sample';
import { downloadTextFile } from '../lib/export';
import ImportButton from './ImportButton';
import type { NozzleModel } from '../types';

const DND_MIME = 'application/x-nozzle-model';

function NozzleIcon(props: { color: string }) {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      <ellipse cx="12" cy="19" rx="7" ry="2.4" fill={props.color} opacity="0.35" />
      <rect x="9.4" y="12" width="5.2" height="7" rx="1.6" fill="#8fa3bd" />
      <rect x="8.6" y="9.4" width="6.8" height="3.4" rx="1.4" fill={props.color} />
      <path d="M12 9.4c0-3 1.6-4.6 4-6" stroke={props.color} stroke-width="1.8" stroke-linecap="round" />
      <circle cx="16.4" cy="3.2" r="1.5" fill={props.color} />
    </svg>
  );
}

function CatalogCard(props: { model: NozzleModel }) {
  const m = props.model;
  const onDragStart = (e: DragEvent) => {
    if (!e.dataTransfer) return;
    e.dataTransfer.setData(DND_MIME, m.id);
    e.dataTransfer.setData('text/plain', m.id);
    e.dataTransfer.effectAllowed = 'copy';
  };
  const quickAdd = () => {
    const zone = state.pool.zones.find((z) => z.id === state.activeZoneId) ?? state.pool.zones[0];
    const cx = (zone.rect.minX + zone.rect.maxX) / 2;
    const cz = (zone.rect.minZ + zone.rect.maxZ) / 2;
    const k = state.nozzles.filter((n) => n.zoneId === zone.id).length;
    const ox = ((k % 3) - 1) * 0.9;
    const oz = ((Math.floor(k / 3) % 3) - 1) * 0.9;
    actions.addNozzle(m.id, cx + ox, cz + oz);
  };
  return (
    <div class="cat-card" draggable="true" onDragStart={onDragStart} title={`${m.description}\n流量 ${m.flow} m³/h · 标定仰角 ${m.defaultElevation}°`}>
      <div class="cat-icon" style={{ 'border-color': `${m.color}55` }}>
        <NozzleIcon color={m.color} />
      </div>
      <div class="cat-info">
        <div class="cat-name">{m.name}</div>
        <div class="cat-meta">
          <span class="tag dn">DN{m.dn}</span>
          <span class="tag">射程 {m.range}m</span>
          <span class="tag wt">{m.waterType}</span>
        </div>
      </div>
      <button class="cat-add" onClick={quickAdd} title="添加到当前分区中心">
        +
      </button>
    </div>
  );
}

export default function CatalogPanel() {
  const downloadTemplate = () => {
    downloadTextFile('水池剖面导入模板.json', samplePoolFileJson(), 'application/json');
    actions.showToast('已下载导入模板 JSON，可按格式替换为实际剖面', 'ok');
  };

  return (
    <aside class="side side-left">
      <section class="panel">
        <h2 class="panel-title">喷头目录</h2>
        <p class="panel-hint" style={{ 'margin-top': '0', 'margin-bottom': '10px' }}>
          按住卡片<b style={{ color: '#a5f3fc' }}>拖到池底</b>即可按接管口径生成底座；也可点 ＋ 添加到当前分区。
        </p>
        <For each={state.catalog}>{(m) => <CatalogCard model={m} />}</For>
      </section>

      <section class="panel">
        <h2 class="panel-title">水池与管沟</h2>
        <div class="pool-name">{state.pool.name}</div>
        <div class="info-grid">
          <div class="info-item">
            <div class="k">池面尺寸</div>
            <div class="v">
              {state.pool.length} × {state.pool.width} m
            </div>
          </div>
          <div class="info-item">
            <div class="k">剖面控制点</div>
            <div class="v">{state.pool.profile.length} 点</div>
          </div>
          <div class="info-item">
            <div class="k">管沟</div>
            <div class="v">{state.pool.trenches.length} 条</div>
          </div>
          <div class="info-item">
            <div class="k">水型分区</div>
            <div class="v">{state.pool.zones.length} 个</div>
          </div>
        </div>
        <div class="btn-row">
          <ImportButton label="导入 JSON" class="btn btn-sm" />
          <button class="btn btn-sm" onClick={downloadTemplate}>
            ⬇ 模板
          </button>
        </div>
        <p class="panel-hint">
          导入文件需含 <code>profile</code> 剖面点（x 与水深 depth）与 <code>trenches</code> 管沟折线；可选 <code>zones</code>
          分区。导入后将清空当前摆位。
        </p>
      </section>
    </aside>
  );
}
