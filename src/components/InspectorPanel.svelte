<script lang="ts">
  import { CURVE_LIST, CURVES, CATALOG_MAP, cctToRgb } from '../lib/catalog';
  import {
    selectedLamp, simResult, patchSelected, removeLamp, duplicateLamp,
    selectLamp, pushToast
  } from '../lib/store';
  import { HEIGHT_MIN, HEIGHT_MAX } from '../lib/geometry';
  import type { CurveId, Lamp } from '../lib/types';
  import CurveChart from './CurveChart.svelte';

  const CCT_OPTIONS = [3000, 4000, 4500, 5000, 5700, 6500];

  $: l = $selectedLamp;
  $: model = l ? CATALOG_MAP[l.modelId] : null;
  $: stat = l ? $simResult?.lampStats[l.id] : undefined;
  $: glare = glareLevel(stat?.glare);

  function fillPct(v: number, min: number, max: number): string {
    return `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  }

  function onNum(e: Event, key: 'powerW' | 'beamAngle' | 'y' | 'aimAz' | 'aimTilt' | 'x' | 'z', min?: number, max?: number) {
    const v = parseFloat((e.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(v)) {
      const clamped = min !== undefined && max !== undefined ? Math.max(min, Math.min(max, v)) : v;
      patchSelected({ [key]: clamped } as Partial<Lamp>);
    }
  }

  function onRange(key: 'powerW' | 'beamAngle' | 'y' | 'aimAz' | 'aimTilt', e: Event) {
    const v = parseFloat((e.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(v)) patchSelected({ [key]: v } as Partial<Lamp>);
  }

  function onEnabled(e: Event) {
    patchSelected({ enabled: (e.currentTarget as HTMLInputElement).checked });
  }

  function onCct(e: Event) {
    patchSelected({ cct: parseInt((e.currentTarget as HTMLSelectElement).value, 10) });
  }

  function setCurve(id: CurveId) {
    patchSelected({ curveId: id });
  }

  function aimAtCenter() {
    const l = $selectedLamp;
    if (!l) return;
    const h = Math.hypot(l.x, l.z);
    let az = l.aimAz;
    if (h > 0.3) az = (Math.atan2(-l.x, -l.z) * 180) / Math.PI;
    if (az < 0) az += 360;
    const tilt = Math.min(86, (Math.atan2(h, Math.max(1, l.y)) * 180) / Math.PI);
    patchSelected({ aimAz: Math.round(az * 10) / 10, aimTilt: Math.round(tilt * 10) / 10 });
    pushToast('info', `${l.code} 已对准场地中心`);
  }

  function doDelete() {
    const l = $selectedLamp;
    if (l && window.confirm(`确认删除 ${l.code}（${CATALOG_MAP[l.modelId]?.name ?? l.modelId}）？`)) {
      removeLamp(l.id);
      pushToast('warn', `已删除 ${l.code}`);
    }
  }

  function doDuplicate() {
    const l = $selectedLamp;
    if (l) duplicateLamp(l.id);
  }

  function cctStyle(cct: number): string {
    const [r, g, b] = cctToRgb(cct);
    return `background:rgb(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0});color:rgb(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0});`;
  }

  function glareLevel(s: number | undefined): { cls: string; text: string } {
    if (s === undefined) return { cls: 'low', text: '—' };
    if (s >= 0.55) return { cls: 'high', text: `${Math.round(s * 100)} 强` };
    if (s >= 0.3) return { cls: 'mid', text: `${Math.round(s * 100)} 中` };
    return { cls: 'low', text: `${Math.round(s * 100)} 弱` };
  }
</script>

{#if l}
  <div class="panel-scroll">
    <!-- 头部 -->
    <div class="panel-section">
      <div class="section-body" style="gap:8px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span class="lamp-code" style="font-size:13px;padding:4px 10px;{l.mount === 'pier' ? 'color:var(--warn);background:rgba(251,191,36,.1);border-color:rgba(251,191,36,.35);' : ''}">{l.code}</span>
          <div style="min-width:0;flex:1;">
            <div style="font-size:13.5px;font-weight:800;line-height:1.3;">{model?.name ?? l.modelId}</div>
            <div style="font-size:11px;color:var(--muted);margin-top:2px;">{model?.brand} · {l.mountLabel}</div>
          </div>
          <label class="switch" title="启用 / 熄灯">
            <input type="checkbox" checked={l.enabled} on:change={onEnabled} />
            <span class="track"></span>
          </label>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-sm" style="flex:1" on:click={doDuplicate}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            复制
          </button>
          <button class="btn btn-sm btn-danger" style="flex:1" on:click={doDelete}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
            删除
          </button>
        </div>
      </div>
    </div>

    <!-- 实时评估 -->
    <div class="panel-section">
      <div class="section-head">本灯实时贡献 <span class="count">随参数刷新</span></div>
      <div class="section-body">
        <div class="stat-grid">
          <div class="stat-box accent">
            <div class="k">地面峰值照度</div>
            <div class="v">{stat ? Math.round(stat.peakE) : '—'}<small>lx</small></div>
          </div>
          <div class="stat-box">
            <div class="k">全场平均贡献</div>
            <div class="v">{stat ? stat.avgE.toFixed(1) : '—'}<small>lx</small></div>
          </div>
          <div class="stat-box" class:danger={glare.cls === 'high'} class:warn={glare.cls === 'mid'} class:ok={glare.cls === 'low'}>
            <div class="k">眩光指数</div>
            <div class="v">{glare.text}</div>
          </div>
          <div class="stat-box">
            <div class="k">有效照射网格</div>
            <div class="v">{stat ? stat.litCells : '—'}<small>格</small></div>
          </div>
        </div>
        <div class="section-hint">提示：眩光偏高时，可增大俯仰角把光压向场地、收窄光束角、降低功率，或更换蝙蝠翼/非对称配光。</div>
      </div>
    </div>

    <!-- 安装参数 -->
    <div class="panel-section">
      <div class="section-head">安装与光学参数</div>
      <div class="section-body">
        <div class="field">
          <label>功率 <span class="val">{l.powerW} W</span></label>
          <div class="field-row">
            <input type="range" min="30" max="400" step="10" value={l.powerW} style={`--fill:${fillPct(l.powerW, 30, 400)}%`}
              on:input={(e) => onRange('powerW', e)} />
            <input class="num-input" type="number" min="30" max="400" step="10" value={l.powerW}
              on:change={(e) => onNum(e, 'powerW', 30, 400)} />
          </div>
        </div>

        <div class="field">
          <label>光束角（全角） <span class="val">{l.beamAngle}°</span></label>
          <div class="field-row">
            <input type="range" min="10" max="120" step="1" value={l.beamAngle} style={`--fill:${fillPct(l.beamAngle, 10, 120)}%`}
              on:input={(e) => onRange('beamAngle', e)} />
            <input class="num-input" type="number" min="10" max="120" value={l.beamAngle}
              on:change={(e) => onNum(e, 'beamAngle', 10, 120)} />
          </div>
        </div>

        <div class="field">
          <div class="field-label">配光曲线</div>
          <div class="seg-options">
            {#each CURVE_LIST as c}
              <button class:active={l.curveId === c.id} on:click={() => setCurve(c.id)} title={c.desc}>{c.short}</button>
            {/each}
          </div>
          <CurveChart curveId={l.curveId} beamAngle={l.beamAngle} />
        </div>

        <div class="field">
          <label>相关色温</label>
          <select class="select" value={l.cct} on:change={onCct}>
            {#each CCT_OPTIONS as cct}
              <option value={cct}>{cct}K{ cct <= 4000 ? '（暖白）' : cct <= 5000 ? '（中性白）' : '（冷白）'}</option>
            {/each}
          </select>
          <div style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted);">
            <span class="cct-dot" style={cctStyle(l.cct)}></span>
            发光颜色随色温同步变化（三维灯面与真实聚光）
          </div>
        </div>

        <div class="field">
          <label>安装高度（离地） <span class="val">{l.y.toFixed(2)} m</span></label>
          <div class="field-row">
            <input type="range" min={HEIGHT_MIN} max={HEIGHT_MAX} step="0.05" value={l.y} style={`--fill:${fillPct(l.y, HEIGHT_MIN, HEIGHT_MAX)}%`}
              on:input={(e) => onRange('y', e)} />
            <input class="num-input" type="number" min={HEIGHT_MIN} max={HEIGHT_MAX} step="0.05" value={l.y.toFixed(2)}
              on:change={(e) => onNum(e, 'y', HEIGHT_MIN, HEIGHT_MAX)} />
            <span class="unit">m</span>
          </div>
          <div class="section-hint">也可直接拖动画面中灯上方的 <b style="color:var(--warn)">黄色竖柄</b> 拉高度。</div>
        </div>
      </div>
    </div>

    <!-- 朝向与位置 -->
    <div class="panel-section">
      <div class="section-head">位置与光束朝向</div>
      <div class="section-body">
        <div style="display:flex;gap:12px;align-items:center;">
          <svg class="compass" viewBox="0 0 52 52">
            <circle cx="26" cy="26" r="23" fill="var(--bg-2)" stroke="var(--border)" stroke-width="1.5" />
            <text x="26" y="9" text-anchor="middle" font-size="8" fill="#7f92b3">0°</text>
            <text x="46" y="29" text-anchor="middle" font-size="8" fill="#7f92b3">90</text>
            <text x="6" y="29" text-anchor="middle" font-size="8" fill="#7f92b3">270</text>
            <g transform={`rotate(${l.aimAz} 26 26)`}>
              <path d="M26 12 L30 28 L26 24 L22 28 Z" fill="#fb923c" />
              <line x1="26" y1="26" x2="26" y2="40" stroke="#fb923c" stroke-width="2" stroke-linecap="round" opacity="0.5" />
            </g>
            <circle cx="26" cy="26" r="3" fill="#e7eefb" />
          </svg>
          <div style="flex:1;display:flex;flex-direction:column;gap:8px;">
            <div class="field">
              <label>方位角 <span class="val">{Math.round(l.aimAz)}°</span></label>
              <input type="range" min="0" max="360" step="1" value={l.aimAz} style={`--fill:${fillPct(l.aimAz, 0, 360)}%`}
                on:input={(e) => onRange('aimAz', e)} />
            </div>
            <div class="field">
              <label>俯仰角（偏离垂直向下） <span class="val">{Math.round(l.aimTilt)}°</span></label>
              <input type="range" min="0" max="86" step="1" value={l.aimTilt} style={`--fill:${fillPct(l.aimTilt, 0, 86)}%`}
                on:input={(e) => onRange('aimTilt', e)} />
            </div>
          </div>
        </div>
        <button class="btn btn-sm" on:click={aimAtCenter}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/></svg>
          一键对准球场中心
        </button>
        <div class="field-row" style="gap:8px;">
          <div class="field" style="flex:1;">
            <label>X 坐标</label>
            <input class="num-input" style="width:100%;text-align:left;" type="number" step="0.1" value={l.x.toFixed(2)}
              on:change={(e) => onNum(e, 'x', -41, 41)} />
          </div>
          <div class="field" style="flex:1;">
            <label>Z 坐标</label>
            <input class="num-input" style="width:100%;text-align:left;" type="number" step="0.1" value={l.z.toFixed(2)}
              on:change={(e) => onNum(e, 'z', -27, 27)} />
          </div>
        </div>
        <div class="section-hint">
          画面操作：拖动灯体平移位置；拖动灯前<b style="color:var(--warn)">橙色箭头球</b>改变光束朝向；拖动<b style="color:var(--warn)">黄色竖柄</b>升降。地面热力、桥墩暗区与眩光标记实时更新。
        </div>
      </div>
    </div>
  </div>
{:else}
  <div class="panel-scroll">
    <div class="panel-section">
      <div class="section-body">
        <div class="empty-state">
          <div class="es-icon">🛰️</div>
          <div class="es-t">未选中灯具</div>
          <div class="es-s">
            在三维画面中点击任意一盏灯，或在左侧点位清单中选择，<br />
            即可编辑功率、光束角、配光曲线、安装高度与光束朝向。
          </div>
        </div>
        <div class="section-hint" style="text-align:center;">
          也可以从左侧目录把灯具拖到桥体底面或桥墩表面创建新灯。
        </div>
      </div>
    </div>
    <div class="panel-section">
      <div class="section-head">操作速查</div>
      <div class="section-body section-hint">
        <div>· 左键拖动空白：旋转视角</div>
        <div>· 右键 / Shift+拖动：平移视角</div>
        <div>· 滚轮：缩放；顶部可切换俯视 / 侧视</div>
        <div>· 选中灯后：拖灯体移动、橙球转向、黄柄升降</div>
        <div>· Delete 删除选中灯，Esc 取消放置 / 选择</div>
      </div>
    </div>
  </div>
{/if}
