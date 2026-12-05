import { For } from 'solid-js';
import { actions, state } from '../state/store';
import { controllerHolder } from '../babylon/instance';

export default function ZoneBar() {
  const countInZone = (zoneId: string) => state.nozzles.filter((n) => n.zoneId === zoneId).length;

  return (
    <div class="zone-bar">
      <For each={state.pool.zones}>
        {(z) => (
          <button
            class={`zone-tab ${state.activeZoneId === z.id ? 'active' : ''}`}
            style={{ '--zc': z.color } as Record<string, string>}
            onClick={() => actions.setActiveZone(z.id)}
            title={z.note ?? z.waterType}
          >
            <span class="dot" style={{ background: z.color, color: z.color }} />
            {z.name}
            <span class="count">{countInZone(z.id)}</span>
          </button>
        )}
      </For>

      <div class="zone-bar-tools">
        <button
          class={`btn btn-icon btn-sm ${state.boxSelectMode ? 'active' : ''}`}
          onClick={() => actions.setBoxSelectMode(!state.boxSelectMode)}
          title="开启后在池底空白处拖拽框选多个喷头，可批量调仰角"
        >
          <span>▣</span> 框选多选
        </button>
        <button
          class="btn btn-icon btn-sm"
          onClick={() => controllerHolder.current?.resetCamera()}
          title="重置到默认透视视角"
        >
          <span>🎥</span> 重置视角
        </button>
      </div>
    </div>
  );
}
