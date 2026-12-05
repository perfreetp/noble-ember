import { For, Show, createMemo, createSignal } from 'solid-js';
import { actions, state } from '../state/store';
import { MODEL_MAP } from '../data/catalog';
import { buildArc, ELEVATION_MAX, ELEVATION_MIN, floorYAt } from '../lib/arc';
import { controllerHolder } from '../babylon/instance';
import type { ConflictPair, Nozzle } from '../types';

function sliderFill(value: number, min: number, max: number) {
  return `${((value - min) / (max - min)) * 100}%`;
}

function NumberField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onCommit: (v: number) => void;
}) {
  return (
    <div class="field">
      <div class="field-label">
        <span>{props.label}</span>
        <span class="val">
          {props.value}
          {props.unit ? ` ${props.unit}` : ''}
        </span>
      </div>
      <div class="field-row">
        <input
          type="range"
          min={props.min}
          max={props.max}
          step={props.step ?? 0.1}
          value={props.value}
          style={{ '--fill': sliderFill(props.value, props.min, props.max) } as Record<string, string>}
          onInput={(e) => props.onCommit(parseFloat(e.currentTarget.value))}
        />
        <input
          class="num-input"
          type="number"
          min={props.min}
          max={props.max}
          step={props.step ?? 0.1}
          value={props.value}
          onInput={(e) => {
            const v = parseFloat(e.currentTarget.value);
            if (Number.isFinite(v)) props.onCommit(v);
          }}
        />
      </div>
    </div>
  );
}

function PrimaryEditor() {
  // 独立组件：自身响应 store 中主选喷头的字段变化（拖拽时数值/统计实时刷新）
  const primary = () => state.nozzles.find((n) => n.id === state.primaryId) ?? null;
  const model = () => {
    const n = primary();
    return n ? MODEL_MAP.get(n.modelId) : undefined;
  };
  const zone = () => {
    const n = primary();
    return n ? state.pool.zones.find((z) => z.id === n.zoneId) : undefined;
  };
  const arc = createMemo(() => {
    const n = primary();
    const m = n ? MODEL_MAP.get(n.modelId) : undefined;
    return n && m ? buildArc(n, m, state.pool, 48) : null;
  });

  const commit = (patch: Partial<Nozzle>) => {
    const n = primary();
    if (n) actions.patchNozzle(n.id, patch);
  };

  return (
    <>
      <div style={{ display: 'flex', 'align-items': 'center', gap: '10px', 'margin-bottom': '12px', 'flex-wrap': 'wrap' }}>
        <span class="code-badge">
          {primary()?.code}
          <span class="model">{model()?.name ?? primary()?.modelId}</span>
        </span>
        <span class="zone-pill" style={{ 'border-color': `${zone()?.color ?? '#334466'}66`, color: zone()?.color }}>
          <span style={{ width: '7px', height: '7px', 'border-radius': '50%', background: zone()?.color }} />
          {zone()?.name ?? primary()?.zoneId}
        </span>
      </div>

      <NumberField label="X 坐标（池长方向）" value={primary()?.x ?? 0} min={-state.pool.length / 2} max={state.pool.length / 2} step={0.1} unit="m"
        onCommit={(v) => commit({ x: Math.round(Math.max(-state.pool.length / 2 + 0.2, Math.min(state.pool.length / 2 - 0.2, v)) * 1000) / 1000 })} />
      <NumberField label="Z 坐标（池宽方向）" value={primary()?.z ?? 0} min={-state.pool.width / 2} max={state.pool.width / 2} step={0.1} unit="m"
        onCommit={(v) => commit({ z: Math.round(Math.max(-state.pool.width / 2 + 0.2, Math.min(state.pool.width / 2 - 0.2, v)) * 1000) / 1000 })} />
      <NumberField label="朝向角（0°=+X，90°=+Z）" value={primary()?.heading ?? 0} min={0} max={360} step={1} unit="°"
        onCommit={(v) => commit({ heading: Math.round((((v % 360) + 360) % 360) * 10) / 10 })} />
      <NumberField label="仰角（相对水平面）" value={primary()?.elevation ?? 0} min={ELEVATION_MIN} max={ELEVATION_MAX} step={0.5} unit="°"
        onCommit={(v) => commit({ elevation: Math.round(Math.max(ELEVATION_MIN, Math.min(ELEVATION_MAX, v)) * 10) / 10 })} />

      <div class="stat-grid">
        <div class="stat">
          <div class="k">实际射程（按当前仰角）</div>
          <div class="v">{arc() ? arc()!.actualRange.toFixed(2) : '—'}<small>m</small></div>
        </div>
        <div class="stat">
          <div class="k">水柱峰值高度</div>
          <div class="v">{arc() ? arc()!.peakHeight.toFixed(2) : '—'}<small>m</small></div>
        </div>
        <div class="stat">
          <div class="k">池底标高 / 水深</div>
          <div class="v" style={{ 'font-size': '14px' }}>
            {floorYAt(state.pool, primary()?.x ?? 0).toFixed(2)}
            <small> / {(-floorYAt(state.pool, primary()?.x ?? 0)).toFixed(2)} m</small>
          </div>
        </div>
        <div class="stat">
          <div class="k">接管口径 / 流量</div>
          <div class="v" style={{ 'font-size': '14px' }}>
            DN{model()?.dn} <small>{model()?.flow} m³/h</small>
          </div>
        </div>
      </div>

      <div class="btn-row">
        <button class="btn btn-sm" onClick={() => primary() && controllerHolder.current?.focusNozzle(primary()!.id)}>
          🎯 视角聚焦
        </button>
        <button class="btn btn-sm btn-danger" onClick={() => primary() && actions.removeNozzle(primary()!.id)}>
          🗑 删除该喷头
        </button>
      </div>
    </>
  );
}

function Inspector() {
  const multiCount = () => state.selectedIds.length;
  const primaryId = () => state.primaryId;
  const [batchVal, setBatchVal] = createSignal(45);

  const selectedNozzles = () => state.nozzles.filter((n) => state.selectedIds.includes(n.id));
  const elevSpan = () => {
    const list = selectedNozzles();
    if (list.length < 2) return null;
    const vals = list.map((n) => n.elevation);
    return { min: Math.min(...vals), max: Math.max(...vals) };
  };

  return (
    <section class="panel">
      <h2 class="panel-title">
        喷头属性
        <span class="spacer" />
        <Show when={multiCount() > 1}>
          <span class="tag dn">已选 {multiCount()} 支</span>
        </Show>
      </h2>

      <Show when={primaryId()} fallback={<EmptySelection />}>
        <PrimaryEditor />
      </Show>

      <Show when={multiCount() > 1}>
        <div class="batch-box" style={{ 'margin-top': '14px' }}>
          <div class="batch-title">批量调整仰角（{multiCount()} 支）</div>
          <div class="panel-hint" style={{ margin: '0 0 8px' }}>
            仅统一修改仰角，各喷头<b style={{ color: '#a5f3fc' }}>相对朝向保持不变</b>。
            <Show when={elevSpan()}>
              {(span) => ` 当前仰角范围 ${span().min.toFixed(0)}° ~ ${span().max.toFixed(0)}°`}
            </Show>
          </div>
          <NumberField label="统一仰角" value={batchVal()} min={ELEVATION_MIN} max={ELEVATION_MAX} step={1} unit="°"
            onCommit={(v) => {
              const e = Math.round(Math.max(ELEVATION_MIN, Math.min(ELEVATION_MAX, v)));
              setBatchVal(e);
              actions.batchSetElevation(e);
            }} />
          <div class="btn-row" style={{ 'margin-top': '2px' }}>
            <button class="btn btn-sm" onClick={() => actions.batchAdjustElevation(-5)}>−5°</button>
            <button class="btn btn-sm" onClick={() => actions.batchAdjustElevation(+5)}>+5°</button>
          </div>
          <button class="btn btn-sm btn-danger" style={{ width: '100%', 'margin-top': '8px' }} onClick={() => actions.removeSelected()}>
            删除选中的 {multiCount()} 支
          </button>
        </div>
      </Show>
    </section>
  );
}

function EmptySelection() {
  return (
    <div class="empty-state">
      <div class="big">🎯</div>
      未选中喷头。<br />
      点击池底喷头进行坐标 / 朝向 / 仰角调整；<br />
      或开启「框选多选」一次选择多个喷头批量调仰角。
    </div>
  );
}

function ConflictRow(props: { c: ConflictPair }) {
  const a = () => state.nozzles.find((n) => n.id === props.c.aId);
  const b = () => state.nozzles.find((n) => n.id === props.c.bId);
  const zoneName = (id?: string) => state.pool.zones.find((z) => z.id === id)?.name ?? '—';
  const locate = () => {
    const an = a();
    if (!an) return;
    if (an.zoneId !== state.activeZoneId) actions.setActiveZone(an.zoneId);
    actions.setSelection([props.c.aId, props.c.bId]);
    controllerHolder.current?.focusNozzle(props.c.aId);
  };
  return (
    <button class="conflict-item" onClick={locate} title="点击定位到该干涉对">
      <div>
        <div class="conflict-pair">
          {a()?.code ?? '?'} ↔ {b()?.code ?? '?'}
        </div>
        <div class="conflict-zones">
          {zoneName(a()?.zoneId)} / {zoneName(b()?.zoneId)} · 最近点标高 {props.c.pointA.y.toFixed(2)}m
        </div>
      </div>
      <div class="conflict-dist">
        <div class="d">{props.c.minDistance.toFixed(2)}</div>
        <div class="u">米 &lt; {state.threshold.toFixed(1)}</div>
      </div>
    </button>
  );
}

function InterferencePanel() {
  const enabled = () => state.interferenceEnabled;
  return (
    <section class="panel">
      <h2 class="panel-title">空中水柱干涉检查</h2>
      <button
        class={`switch-row`}
        onClick={() => actions.toggleInterference()}
        role="switch"
        aria-checked={enabled()}
      >
        <span class={`switch ${enabled() ? 'on' : 'cyan'}`} />
        <span>
          <span class="switch-label">开启干涉检查</span>
          <br />
          <span class="switch-sub">相邻水柱空中距离小于阈值即标红并提示</span>
        </span>
      </button>

      <div class="field">
        <div class="field-label">
          <span>报警距离阈值</span>
          <span class="val">{state.threshold.toFixed(2)} m</span>
        </div>
        <div class="field-row">
          <input
            type="range"
            min={0.1}
            max={2}
            step={0.05}
            value={state.threshold}
            style={{ '--fill': sliderFill(state.threshold, 0.1, 2) } as Record<string, string>}
            onInput={(e) => actions.setThreshold(parseFloat(e.currentTarget.value))}
          />
          <input
            class="num-input"
            type="number"
            min={0.1}
            max={2}
            step={0.05}
            value={state.threshold}
            onInput={(e) => actions.setThreshold(parseFloat(e.currentTarget.value))}
          />
        </div>
      </div>

      <Show when={enabled()}>
        <Show
          when={state.conflicts.length > 0}
          fallback={
            <div class="conflict-summary good">
              ✓ 全部 {state.nozzles.length} 支喷头的水柱间距均 ≥ {state.threshold.toFixed(2)} m
            </div>
          }
        >
          <div class="conflict-summary bad">
            ⚠ 发现 {state.conflicts.length} 处水柱空中干涉（阈值 {state.threshold.toFixed(2)} m），3D 中已标红
          </div>
          <For each={state.conflicts}>{(c) => <ConflictRow c={c} />}</For>
          <p class="panel-hint">点击冲突条目可跳转到对应分区并聚焦；可调整朝向 / 仰角 / 坐标后自动复检。</p>
        </Show>
      </Show>
      <Show when={!enabled()}>
        <p class="panel-hint" style={{ 'margin-top': '0' }}>
          开启后将对全部喷头的抛物线采样线做两两最近距离计算；当前分区相关的冲突会在 3D
          视图中以红色水柱与红点连线标出。
        </p>
      </Show>
    </section>
  );
}

export default function RightPanel() {
  return (
    <aside class="side side-right">
      <Inspector />
      <InterferencePanel />
      <section class="panel">
        <h2 class="panel-title">操作说明</h2>
        <p class="panel-hint" style={{ 'margin-top': '0', 'line-height': '2' }}>
          1. 左侧拖入喷头，按口径自动生成底座；<br />
          2. 拖动本体改 XZ，青色箭头改朝向，橙色圆弧改仰角；<br />
          3. 选中后实时显示抛物线、射程与峰高；<br />
          4. 框选多支后在上方批量统一仰角，朝向不变；<br />
          5. 开启干涉检查排查水柱打架；<br />
          6. 顶部「保存并生成坐标表」导出 CSV 交安装队。
        </p>
      </section>
    </aside>
  );
}
