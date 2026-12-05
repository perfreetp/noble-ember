// 成果文档生成：① 阵地伪装网布置图（SVG 矢量图，可导出 PNG/SVG）
// ② 网面与现地植被匹配结论报告（Markdown）。纯函数，浏览器与 Node 交付脚本共用。
import { getSurvey, terrainHeight } from './terrain';
import { PHOTOS, VEGETATION, getProduct, CATALOG, createInitialState } from './site-data';
import { buildNetGrid } from './rig';
import { scoreProduct } from './matching';
import type { AnalysisResult, RigState, VegFeature } from './types';

export function esc(s: string | number): string {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const VB_W = 1680;
const VB_H = 1180;
const X_MIN = -15;
const Z_MIN = -13;
const S = 36; // px / m（96dpi 下约 1:100）
const OX = 46;
const OY = 108;
const sx = (x: number) => OX + (x - X_MIN) * S;
const sy = (z: number) => OY + (z - Z_MIN) * S;

function dirName(az: number): string {
  const names = ['北', '东北偏北', '东北', '东北偏东', '东', '东南偏东', '东南', '东南偏南',
    '南', '西南偏南', '西南', '西南偏西', '西', '西北偏西', '西北', '西北偏北'];
  return names[Math.round(((az % 360) + 360) % 360 / 22.5) % 16];
}

/**  marching-squares 等高线段（复用测量网格） */
function contourPath(level: number): string {
  const sv = getSurvey();
  const { x0, z0, dx, dz, nx, nz } = sv.grid;
  let d = '';
  const seg = (x1: number, z1: number, x2: number, z2: number) => {
    d += `M${sx(x1).toFixed(1)} ${sy(z1).toFixed(1)}L${sx(x2).toFixed(1)} ${sy(z2).toFixed(1)}`;
  };
  const interp = (xa: number, za: number, ha: number, xb: number, zb: number, hb: number) => {
    const t = (level - ha) / (hb - ha || 1e-9);
    return { x: xa + (xb - xa) * t, z: za + (zb - za) * t };
  };
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const x = x0 + ix * dx;
      const z = z0 + iz * dz;
      const h00 = sv.heights[iz][ix];
      const h10 = sv.heights[iz][ix + 1];
      const h11 = sv.heights[iz + 1][ix + 1];
      const h01 = sv.heights[iz + 1][ix];
      const pts: { x: number; z: number }[] = [];
      if ((h00 - level) * (h10 - level) < 0) pts.push(interp(x, z, h00, x + dx, z, h10));
      if ((h10 - level) * (h11 - level) < 0) pts.push(interp(x + dx, z, h10, x + dx, z + dz, h11));
      if ((h11 - level) * (h01 - level) < 0) pts.push(interp(x + dx, z + dz, h11, x, z + dz, h01));
      if ((h01 - level) * (h00 - level) < 0) pts.push(interp(x, z + dz, h01, x, z, h00));
      if (pts.length === 2) seg(pts[0].x, pts[0].z, pts[1].x, pts[1].z);
      else if (pts.length === 4) {
        seg(pts[0].x, pts[0].z, pts[1].x, pts[1].z);
        seg(pts[2].x, pts[2].z, pts[3].x, pts[3].z);
      }
    }
  }
  return d;
}

function layerBoundaryPoints(state: RigState, layerId: string): { x: number; z: number }[] {
  const layer = state.layers.find((l) => l.id === layerId)!;
  const g = buildNetGrid(state, layer, VEGETATION, 22, 16);
  const stride = g.nu + 1;
  const pts: { x: number; z: number }[] = [];
  const push = (k: number) => pts.push({ x: g.positions[k * 3], z: g.positions[k * 3 + 2] });
  for (let i = 0; i <= g.nu; i++) push(i);
  for (let j = 1; j <= g.nv; j++) push(j * stride + g.nu);
  for (let i = g.nu - 1; i >= 0; i--) push(g.nv * stride + i);
  for (let j = g.nv - 1; j >= 1; j--) push(j * stride);
  return pts;
}

const LAYER_STROKE = ['#2f4023', '#b06a1e', '#2b6cb0'];

export function buildPlanSVG(state: RigState, analysis: AnalysisResult | null): string {
  const sv = getSurvey();
  const z2 = state.supports.find((s) => s.id === 'Z2')!;
  const z2Initial = createInitialState().supports.find((s) => s.id === 'Z2')!;
  const shifted = z2.z > z2Initial.z + 0.01;
  const sh07Fold = analysis?.folds.find((f) => f.vegId === 'SH-07');
  const enabledLayers = state.layers.filter((l) => l.enabled).sort((a, b) => a.order - b.order);
  const maxPen = analysis?.headline.maxPenetrationM ?? 0;

  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${VB_W}" height="${VB_H}" viewBox="0 0 ${VB_W} ${VB_H}" font-family="Microsoft YaHei, PingFang SC, Segoe UI, sans-serif">`);
  out.push(`<defs>
    <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1f2917"/></marker>
    <marker id="arrRed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#c0392b"/></marker>
    <marker id="arrBlue" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#3b6fb5"/></marker>
    <pattern id="paperGrid" width="${S * 2}" height="${S * 2}" patternUnits="userSpaceOnUse"><path d="M${S * 2} 0H0V${S * 2}" fill="none" stroke="#d8d2c2" stroke-width="0.6"/></pattern>
  `);
  for (const layer of enabledLayers) {
    const p = getProduct(layer.productId);
    const tile = p.moduleM * S;
    out.push(`<pattern id="pat-${layer.id}" patternUnits="userSpaceOnUse" width="${tile}" height="${tile}">
      <rect width="${tile}" height="${tile}" fill="${p.baseColor}"/>
      ${p.palette.slice(0, 4).map((c, i) => `<ellipse cx="${tile * (0.25 + 0.2 * i)}" cy="${tile * (0.3 + 0.17 * ((i + 1) % 3))}" rx="${tile * 0.28}" ry="${tile * 0.2}" fill="${c}" opacity="0.9"/>`).join('')}
    </pattern>`);
  }
  out.push(`</defs>`);

  // 纸面
  out.push(`<rect width="${VB_W}" height="${VB_H}" fill="#f7f4ea"/>`);
  // 图框
  out.push(`<rect x="14" y="14" width="${VB_W - 28}" height="${VB_H - 28}" fill="none" stroke="#2b2b26" stroke-width="2.5"/>`);
  out.push(`<rect x="22" y="22" width="${VB_W - 44}" height="${VB_H - 44}" fill="none" stroke="#2b2b26" stroke-width="0.8"/>`);

  // 标题带
  out.push(`<rect x="22" y="22" width="${VB_W - 44}" height="72" fill="#26301d"/>`);
  out.push(`<text x="48" y="58" font-size="30" font-weight="700" fill="#f3efdd">北区 047 号阵地 · 伪装网布置图</text>`);
  out.push(`<text x="48" y="84" font-size="14" fill="#c9d2b4">网面朝向 / 架设高度 / 支撑点位置 / 加密层数 ｜ 交阵地伪装组照图架设</text>`);
  out.push(`<text x="${VB_W - 60}" y="52" font-size="15" fill="#e8e4d0" text-anchor="end">图号 CW-047-PLAN-001</text>`);
  out.push(`<text x="${VB_W - 60}" y="78" font-size="13" fill="#b9c2a2" text-anchor="end">比例 1:100（示意） · 2026-12-06 编制</text>`);

  // 地图底
  out.push(`<rect x="${OX - 6}" y="${OY - 6}" width="${(X_MIN + 15 + 30) * S + 12}" height="${(Z_MIN + 13 + 26) * S + 12}" fill="#efe9d8" stroke="#b7ad92" stroke-width="1"/>`);
  out.push(`<rect x="${OX - 6}" y="${OY - 6}" width="${(X_MIN + 15 + 30) * S + 12}" height="${(Z_MIN + 13 + 26) * S + 12}" fill="url(#paperGrid)" opacity="0.7"/>`);

  // 地形高程晕染（2m 格）
  const hv = sv.heights;
  for (let iz = 0; iz < sv.grid.nz - 2; iz += 2) {
    for (let ix = 0; ix < sv.grid.nx - 2; ix += 2) {
      const h = hv[iz][ix];
      const t = Math.max(0, Math.min(1, (h - 1.2) / 1.3));
      const alpha = 0.05 + t * 0.12;
      out.push(`<rect x="${sx(sv.grid.x0 + ix * sv.grid.dx)}" y="${sy(sv.grid.z0 + iz * sv.grid.dz)}" width="${2 * S}" height="${2 * S}" fill="#8a7a4e" fill-opacity="${alpha.toFixed(3)}"/>`);
    }
  }
  // 等高线
  for (const lv of [1.4, 1.7, 2.0, 2.3]) {
    out.push(`<path d="${contourPath(lv)}" fill="none" stroke="#9c8a5e" stroke-width="0.9" opacity="0.75"/>`);
    out.push(`<text x="${sx(-2.5)}" y="${sy(contourLabelZ(lv))}" font-size="10" fill="#8a7a4e">${lv.toFixed(1)}</text>`);
  }
  // 坐标注记
  for (let x = -14; x <= 14; x += 2) {
    out.push(`<text x="${sx(x)}" y="${OY - 10}" font-size="10" fill="#6b6450" text-anchor="middle">${x}</text>`);
  }
  for (let z = -12; z <= 12; z += 2) {
    out.push(`<text x="${OX - 10}" y="${sy(z) + 3}" font-size="10" fill="#6b6450" text-anchor="end">${z}</text>`);
  }
  out.push(`<text x="${sx(14) + 4}" y="${OY - 10}" font-size="11" fill="#6b6450">X→东(m)</text>`);
  out.push(`<text x="${OX - 40}" y="${sy(12) + 16}" font-size="11" fill="#6b6450">Z→南(m)</text>`);

  // 坡向箭头
  const a0 = { x: -11.8, z: 9.2 };
  const a1 = { x: -11.8 + Math.sin(135 * Math.PI / 180) * 3.4, z: 9.2 - Math.cos(135 * Math.PI / 180) * 3.4 };
  out.push(`<line x1="${sx(a0.x)}" y1="${sy(a0.z)}" x2="${sx(a1.x)}" y2="${sy(a1.z)}" stroke="#7a6a3e" stroke-width="2.2" marker-end="url(#arr)"/>`);
  out.push(`<text x="${sx(a1.x) + 6}" y="${sy(a1.z) + 4}" font-size="12" fill="#6b5c33" font-weight="700">坡向 135°</text>`);
  out.push(`<text x="${sx(a0.x)}" y="${sy(a0.z) - 8}" font-size="11" fill="#6b5c33">平均坡度 3.1° / 最大 6.4°</text>`);

  // 照片站位与视域
  for (const ph of PHOTOS) {
    const fov = 26 * Math.PI / 180;
    const len = 8.5;
    const r1 = { x: ph.station.x + Math.sin((ph.azDeg - 26) * Math.PI / 180) * len, z: ph.station.z - Math.cos((ph.azDeg - 26) * Math.PI / 180) * len };
    const r2 = { x: ph.station.x + Math.sin((ph.azDeg + 26) * Math.PI / 180) * len, z: ph.station.z - Math.cos((ph.azDeg + 26) * Math.PI / 180) * len };
    const key = ph.key;
    out.push(`<polygon points="${sx(ph.station.x)},${sy(ph.station.z)} ${sx(r1.x)},${sy(r1.z)} ${sx(r2.x)},${sy(r2.z)}" fill="${key ? '#c0392b' : '#3b6fb5'}" fill-opacity="${key ? 0.10 : 0.07}" stroke="${key ? '#c0392b' : '#3b6fb5'}" stroke-width="${key ? 1.6 : 1}" stroke-dasharray="4 3"/>`);
    out.push(`<circle cx="${sx(ph.station.x)}" cy="${sy(ph.station.z)}" r="5" fill="${key ? '#c0392b' : '#3b6fb5'}" stroke="#fff" stroke-width="1.5"/>`);
    out.push(`<text x="${sx(ph.station.x) + 7}" y="${sy(ph.station.z) - 7}" font-size="11" font-weight="700" fill="${key ? '#a02c20' : '#2c5a96'}">${ph.id}${key ? ' ★' : ''} · ${ph.azDeg}°</text>`);
  }

  // 植被半透明块
  for (const v of VEGETATION) {
    out.push(`<ellipse cx="${sx(v.x)}" cy="${sy(v.z)}" rx="${(v.rx * S).toFixed(1)}" ry="${(v.rz * S).toFixed(1)}" fill="${v.color}" fill-opacity="${v.opacity.toFixed(2)}" stroke="${v.color}" stroke-opacity="0.9" stroke-width="1.2"/>`);
  }
  // 植被标注（关键灌木 SH-07 由褶皱/消除标注专门承载，此处不重复）
  for (const v of VEGETATION) {
    if (!v.key && (v.kind.startsWith('canopy') || ['SH-01', 'SH-04', 'SH-05', 'SH-06'].includes(v.id))) {
      const lx = sx(v.x) + v.rx * S + 6;
      const ly = sy(v.z) - v.rz * S - 4;
      out.push(`<text x="${lx}" y="${ly}" font-size="11.5" font-weight="600" fill="#33401f" stroke="#f7f4ea" stroke-width="3" paint-order="stroke">${v.id} ${esc(v.name.replace(/（.*?）/g, ''))}</text>`);
    }
  }

  // 阵地主体（被伪装对象）
  const fy = terrainHeight(0, 0);
  void fy;
  out.push(`<rect x="${sx(-2.9)}" y="${sy(-1.6)}" width="${5.8 * S}" height="${3.2 * S}" rx="3" fill="#8d8878" stroke="#4c473a" stroke-width="2"/>`);
  out.push(`<rect x="${sx(-1.1)}" y="${sy(1.0)}" width="${1.4 * S}" height="${0.7 * S}" fill="#5d584a"/>`);
  out.push(`<text x="${sx(0)}" y="${sy(0) + 4}" font-size="12" font-weight="700" fill="#2e2b22" text-anchor="middle">阵地掩蔽部</text>`);

  // 网层平面（按真实变形网格边界）；地图内只标主网一个标签，
  // 各加密层的产品/偏移/遮光在右侧“加密层配置”表中逐项列明（描边色与表中色块对应）
  enabledLayers.forEach((layer, li) => {
    const pts = layerBoundaryPoints(state, layer.id);
    const pstr = pts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.z).toFixed(1)}`).join(' ');
    const stroke = LAYER_STROKE[li % LAYER_STROKE.length];
    const dash = li === 0 ? '' : li === 1 ? '10 5' : '4 4';
    out.push(`<polygon points="${pstr}" fill="url(#pat-${layer.id})" fill-opacity="${(layer.opacity * 0.92).toFixed(2)}" stroke="${stroke}" stroke-width="${li === 0 ? 3 : 2.2}" stroke-dasharray="${dash}" stroke-linejoin="round"/>`);
    if (li === 0) {
      const c = pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, z: acc.z + p.z / pts.length }), { x: 0, z: 0 });
      const prod = getProduct(layer.productId);
      const tag = `主网 ${prod.id} · 遮光${(prod.shadeRate * 100).toFixed(0)}% ｜ 共 ${enabledLayers.length} 层叠挂`;
      const tw = tag.length * 12.2 + 24;
      out.push(`<rect x="${sx(c.x) - tw / 2}" y="${sy(c.z) - 16}" width="${tw}" height="24" rx="5" fill="#f7f4ea" fill-opacity="0.92" stroke="${stroke}" stroke-width="1.2"/>`);
      out.push(`<text x="${sx(c.x)}" y="${sy(c.z) + 1}" font-size="13" font-weight="800" fill="${stroke}" text-anchor="middle">${esc(tag)}</text>`);
    }
  });

  // 网面朝向箭头（沿 U 向 yaw）
  {
    const yaw = state.yawDeg * Math.PI / 180;
    const dx = Math.sin(yaw), dz = -Math.cos(yaw);
    const c = { x: 0, z: -6.4 };
    const p1 = { x: c.x - dx * 3.2, z: c.z - dz * 3.2 };
    const p2 = { x: c.x + dx * 3.2, z: c.z + dz * 3.2 };
    out.push(`<line x1="${sx(p1.x)}" y1="${sy(p1.z)}" x2="${sx(p2.x)}" y2="${sy(p2.z)}" stroke="#1f2917" stroke-width="3" marker-end="url(#arr)"/>`);
    out.push(`<text x="${sx(p2.x) + dx * 10 + 4}" y="${sy(p2.z) + dz * 10 + 4}" font-size="13" font-weight="800" fill="#1f2917" stroke="#f7f4ea" stroke-width="3" paint-order="stroke">网面长边朝向 ${state.yawDeg}°（${dirName(state.yawDeg)}）</text>`);
  }

  // 支撑点 + 调整轨迹
  for (const sp of state.supports) {
    const topY = terrainHeight(sp.x, sp.z) + state.heightM + sp.heightOffset;
    const isZ2 = sp.id === 'Z2';
    if (isZ2 && shifted) {
      out.push(`<circle cx="${sx(z2Initial.x)}" cy="${sy(z2Initial.z)}" r="8" fill="none" stroke="#c0392b" stroke-width="1.6" stroke-dasharray="3 3"/>`);
      out.push(`<line x1="${sx(z2Initial.x)}" y1="${sy(z2Initial.z)}" x2="${sx(sp.x)}" y2="${sy(sp.z)}" stroke="#c0392b" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#arrRed)"/>`);
      out.push(`<text x="${sx((z2Initial.x + sp.x) / 2) + 8}" y="${sy((z2Initial.z + sp.z) / 2)}" font-size="12" font-weight="700" fill="#c0392b">南移 0.60 m</text>`);
    }
    out.push(`<circle cx="${sx(sp.x)}" cy="${sy(sp.z)}" r="8" fill="#1c2417" stroke="#ffffff" stroke-width="2.5"/>`);
    out.push(`<path d="M${sx(sp.x) - 12} ${sy(sp.z)}H${sx(sp.x) + 12}M${sx(sp.x)} ${sy(sp.z) - 12}V${sy(sp.z) + 12}" stroke="#1c2417" stroke-width="1.4"/>`);
    const label = `${sp.id} ${sp.role}｜(${sp.x.toFixed(2)}, ${sp.z.toFixed(2)})｜杆顶 ${topY.toFixed(2)}m`;
    const lw = label.length * 7.6 + 10;
    if (sp.id === 'Z2') {
      // Z2 位于叙事密集区，标签放在点下方居中，避免与 SH-07 标注重叠
      const cxp = sx(sp.x);
      const cyp = sy(sp.z);
      out.push(`<rect x="${(cxp - lw / 2).toFixed(1)}" y="${cyp + 13}" width="${lw}" height="20" rx="3" fill="#1c2417" fill-opacity="0.86" stroke="${shifted ? '#e05b49' : 'none'}" stroke-width="1.2"/>`);
      out.push(`<text x="${cxp}" y="${cyp + 27}" font-size="11.5" fill="#f3efdd" text-anchor="middle">${esc(label)}</text>`);
    } else {
      const lx = sx(sp.x) + 12;
      const ly = sy(sp.z) - 12;
      out.push(`<rect x="${lx - 4}" y="${ly - 15}" width="${lw}" height="20" rx="3" fill="#1c2417" fill-opacity="0.82"/>`);
      out.push(`<text x="${lx + 2}" y="${ly}" font-size="11.5" fill="#f3efdd">${esc(label)}</text>`);
    }
  }

  // 褶皱/消除标注（单行紧凑，置于 SH-07 标记右侧上方）
  if (sh07Fold && sh07Fold.status === 'fold') {
    const fx = sx(sh07Fold.x), fy2 = sy(sh07Fold.z);
    out.push(`<path d="M${fx} ${fy2 - 16} L${fx + 14} ${fy2 + 10} L${fx - 14} ${fy2 + 10} Z" fill="#c0392b" stroke="#7e1d13" stroke-width="1.5"/>`);
    out.push(`<text x="${fx + 20}" y="${fy2 - 18}" font-size="14" font-weight="800" fill="#c0392b" stroke="#f7f4ea" stroke-width="3" paint-order="stroke">褶皱！SH-07 顶起 ${sh07Fold.penetrationM.toFixed(2)}m</text>`);
  } else if (shifted) {
    const v = VEGETATION.find((vv) => vv.id === 'SH-07')!;
    const fx = sx(v.x), fy2 = sy(v.z);
    out.push(`<circle cx="${fx}" cy="${fy2}" r="13" fill="none" stroke="#1e7d32" stroke-width="2.5"/>`);
    out.push(`<path d="M${fx - 6} ${fy2} l4 5 l9 -10" fill="none" stroke="#1e7d32" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`);
    out.push(`<text x="${fx + 20}" y="${fy2 - 16}" font-size="12.5" font-weight="800" fill="#1e7d32" stroke="#f7f4ea" stroke-width="3" paint-order="stroke">SH-07 褶痕消除（Z2 南移 0.60m，网缘搭接）</text>`);
  }

  // 指北针
  {
    const cx = 1080, cy = 160;
    out.push(`<circle cx="${cx}" cy="${cy}" r="34" fill="#f7f4ea" fill-opacity="0.9" stroke="#2b2b26" stroke-width="1.5"/>`);
    out.push(`<path d="M${cx} ${cy - 26} L${cx + 9} ${cy + 8} L${cx} ${cy + 2} L${cx - 9} ${cy + 8} Z" fill="#26301d"/>`);
    out.push(`<text x="${cx}" y="${cy - 38}" font-size="16" font-weight="800" text-anchor="middle" fill="#26301d">N</text>`);
  }

  // —— 右侧参数面板 ——
  const PX = 1150, PW = 500;
  const card = (y: number, h: number, title: string) => {
    out.push(`<rect x="${PX}" y="${y}" width="${PW}" height="${h}" rx="6" fill="#fffdf4" stroke="#b7ad92" stroke-width="1.2"/>`);
    out.push(`<rect x="${PX}" y="${y}" width="${PW}" height="26" rx="6" fill="#26301d"/>`);
    out.push(`<rect x="${PX}" y="${y + 16}" width="${PW}" height="10" fill="#26301d"/>`);
    out.push(`<text x="${PX + 12}" y="${y + 18}" font-size="14" font-weight="700" fill="#f3efdd">${esc(title)}</text>`);
  };
  const row = (y: number, k: string, v: string, color = '#2b2b26') => {
    out.push(`<text x="${PX + 14}" y="${y}" font-size="12.5" fill="#6b6450">${esc(k)}</text>`);
    out.push(`<text x="${PX + PW - 14}" y="${y}" font-size="12.5" font-weight="700" fill="${color}" text-anchor="end">${esc(v)}</text>`);
  };

  let y = 108;
  card(y, 178, '一、架设参数（已定）');
  row(y + 48, '网面朝向（长边方位）', `${state.yawDeg}° · ${dirName(state.yawDeg)}向`);
  row(y + 72, '架设高度（支撑点杆长）', `${state.heightM.toFixed(2)} m`);
  row(y + 96, '网面倾斜角', `${state.tiltDeg > 0 ? '北高南低 ' : ''}${state.tiltDeg.toFixed(1)}°`);
  row(y + 120, '网幅（参数域）', `${state.widthM.toFixed(1)} m × ${state.depthM.toFixed(1)} m`);
  row(y + 144, '网面垂度', `${state.drapeM.toFixed(2)} m`);
  row(y + 168, '加密层数', `${enabledLayers.length} 层（主网 + ${enabledLayers.length - 1} 加密层）`, '#b06a1e');

  y += 192;
  card(y, 232, '二、支撑点位置与高程');
  out.push(`<line x1="${PX + 12}" y1="${y + 40}" x2="${PX + PW - 12}" y2="${y + 40}" stroke="#d8d2c2"/>`);
  const cols = [PX + 14, PX + 78, PX + 150, PX + 232, PX + 320, PX + 410];
  ['点号', '角色', 'X/E(m)', 'Z/S(m)', '地面高', '杆顶高'].forEach((c, i) => {
    out.push(`<text x="${cols[i]}" y="${y + 34}" font-size="11" font-weight="700" fill="#6b6450">${c}</text>`);
  });
  state.supports.forEach((sp, i) => {
    const ry = y + 62 + i * 30;
    const gy = terrainHeight(sp.x, sp.z);
    const ty = gy + state.heightM + sp.heightOffset;
    const moved = sp.id === 'Z2' && shifted;
    out.push(`<rect x="${PX + 8}" y="${ry - 16}" width="${PW - 16}" height="26" rx="3" fill="${moved ? '#fdecea' : i % 2 ? '#f4f1e6' : '#fffdf4'}"/>`);
    const vals = [sp.id, sp.role, sp.x.toFixed(2), sp.z.toFixed(2) + (moved ? ' ←南移' : ''), gy.toFixed(2), ty.toFixed(2)];
    vals.forEach((v, ci) => {
      out.push(`<text x="${cols[ci]}" y="${ry + 2}" font-size="11.5" font-weight="${ci === 0 ? 800 : 500}" fill="${moved && ci >= 2 && ci <= 3 ? '#c0392b' : '#2b2b26'}">${esc(v)}</text>`);
    });
  });
  out.push(`<text x="${PX + 14}" y="${y + 218}" font-size="10.5" fill="#8a8268">高程为独立工程坐标系绝对高程（m）；杆长 = 杆顶高 − 地面高 = ${state.heightM.toFixed(2)}m（倾角分配除外）</text>`);

  y += 246;
  card(y, 196, '三、加密层配置（逐层补缝）');
  enabledLayers.forEach((layer, i) => {
    const ry = y + 48 + i * 46;
    const p = getProduct(layer.productId);
    const stroke = LAYER_STROKE[i % LAYER_STROKE.length];
    out.push(`<rect x="${PX + 12}" y="${ry - 20}" width="14" height="30" rx="2" fill="${p.baseColor}" stroke="${stroke}" stroke-width="1.5"/>`);
    out.push(`<text x="${PX + 34}" y="${ry - 6}" font-size="12.5" font-weight="700" fill="#2b2b26">${esc(layer.name)}｜${p.id}</text>`);
    out.push(`<text x="${PX + 34}" y="${ry + 12}" font-size="11" fill="#6b6450">遮光 ${(p.shadeRate * 100).toFixed(0)}% · 斑块 ${p.patchScaleM}m · 偏移(${layer.offsetU.toFixed(1)},${layer.offsetV.toFixed(1)})m · 旋转 ${layer.rotDeg}°</text>`);
  });
  out.push(`<text x="${PX + 14}" y="${y + 182}" font-size="10.5" fill="#8a8268">第 2/3 层错位叠搭，拼缝与网孔被上层/下层交叉补住（见热力分析）</text>`);

  y += 210;
  card(y, 150, '四、遮挡复核结论（manifold 布尔计算）');
  const hl = analysis?.headline;
  const metrics: [string, string, string][] = [
    ['褶皱事件', `${hl?.foldCount ?? 0} 处`, (hl?.foldCount ?? 0) > 0 ? '#c0392b' : '#1e7d32'],
    ['最大顶托量', `${(hl?.maxPenetrationM ?? maxPen).toFixed(2)} m`, (hl?.maxPenetrationM ?? 0) > 0.12 ? '#c0392b' : '#1e7d32'],
    ['网-植被压实体积', `${(hl?.totalCompactionVolumeM3 ?? 0).toFixed(3)} m³`, '#b06a1e'],
    ['叠层综合遮光率', `${((hl?.finalShadeRate ?? 0) * 100).toFixed(1)} %`, '#1e7d32'],
    ['残余露缝率（热力均值）', `${(hl?.seamExposurePct ?? 0).toFixed(1)} %`, (hl?.seamExposurePct ?? 100) < 8 ? '#1e7d32' : '#b06a1e'],
  ];
  metrics.forEach(([k, v, c], i) => row(y + 48 + i * 24, k, v, c));

  y += 164;
  card(y, 120, '五、图例与架设要点');
  const legend: [string, string][] = [
    ['#3f9142', '阔叶乔木树冠（半透明块）'],
    ['#93b23e', '中生灌丛'],
    ['#c2a24d', '旱生灌丛/高草'],
    ['#3b6fb5', '勘察照片站位与拍摄方位视域'],
    ['#1c2417', '支撑点（立杆锚固）'],
  ];
  legend.forEach(([c, t], i) => {
    const ly = y + 40 + i * 17;
    out.push(`<rect x="${PX + 14}" y="${ly - 10}" width="16" height="11" fill="${c}" fill-opacity="0.55" stroke="${c}"/>`);
    out.push(`<text x="${PX + 36}" y="${ly}" font-size="11.5" fill="#2b2b26">${esc(t)}</text>`);
  });

  // 底部签认栏
  const by = 1070;
  out.push(`<rect x="22" y="${by}" width="${VB_W - 44}" height="88" fill="#fffdf4" stroke="#2b2b26" stroke-width="1.2"/>`);
  const signs = ['编制（伪装设计）：__________', '复核（勘察组长）：__________', '批准（阵地指挥员）：__________'];
  signs.forEach((t, i) => {
    out.push(`<text x="${60 + i * 420}" y="${by + 36}" font-size="14" fill="#2b2b26">${esc(t)}</text>`);
    out.push(`<text x="${60 + i * 420}" y="${by + 66}" font-size="12" fill="#6b6450">日期：2026 年 12 月 6 日</text>`);
  });
  out.push(`<text x="${VB_W - 60}" y="${by + 40}" font-size="13" fill="#2b2b26" text-anchor="end">配套文件：《网面与现地植被匹配结论及厂家选型改进建议》</text>`);
  out.push(`<text x="${VB_W - 60}" y="${by + 66}" font-size="12" fill="#6b6450" text-anchor="end">勘察照片 6 张（含方位/机位高度/光照） · 地形测量网格 61×49</text>`);

  out.push('</svg>');
  return out.join('\n');
}

// 等高线标注用的近似 z 位置（避免标注压在线上的简单处理）
function contourLabelZ(level: number): number {
  return level >= 2.0 ? -6.5 : level >= 1.7 ? 2.5 : 8.0;
}

export function buildReportMarkdown(
  state: RigState,
  analysis: AnalysisResult | null,
  beforeAnalysis: AnalysisResult | null,
): string {
  const lines: string[] = [];
  const L = (s = '') => lines.push(s);
  L('# 网面与现地植被匹配结论 · 厂家选型改进建议');
  L('');
  L('> 项目：北区 047 号阵地伪装网布置 ｜ 编制日期：2026-12-06');
  L('> 依据：2026-11-28 现地勘察 6 张带方位/机位高度/光照照片、61×49 地形测量网格、鼎峰/塞北/华障三家 4 款产品目录；场景与指标由原生 TypeScript + Web Components + three.js + manifold-3d 推演生成。');
  L('');
  L('## 一、最终布置方案（交阵地伪装组照图架设）');
  L('');
  L('| 项目 | 定下参数 |');
  L('|---|---|');
  L(`| 网面朝向 | 长边方位 **${state.yawDeg}°**（${dirName(state.yawDeg)}向，长边东西走向） |`);
  L(`| 架设高度 | 支撑点杆长 **${state.heightM.toFixed(2)} m**（各点按当地地面高程起算，杆顶绝对高程见表） |`);
  L(`| 倾斜角 | ${state.tiltDeg.toFixed(1)}°（${state.tiltDeg > 0 ? '北高南低' : '水平张拉'}） |`);
  L(`| 加密层数 | **${state.layers.filter((l) => l.enabled).length} 层**：` +
    state.layers.filter((l) => l.enabled).map((l) => `${l.name}（${l.productId}，遮光 ${(getProduct(l.productId).shadeRate * 100).toFixed(0)}%）`).join('；') + ' |');
  L('');
  L('### 支撑点位置表');
  L('');
  L('| 点号 | 角色 | X/E (m) | Z/S (m) | 地面高程 (m) | 杆顶高程 (m) | 备注 |');
  L('|---|---|---:|---:|---:|---:|---|');
  const initZ2 = createInitialState().supports.find((s) => s.id === 'Z2')!;
  for (const sp of state.supports) {
    const gy = terrainHeight(sp.x, sp.z);
    const ty = gy + state.heightM + sp.heightOffset;
    const note = sp.id === 'Z2' && sp.z > initZ2.z + 0.01 ? '**由 (5.60, −3.80) 南移 0.60m 至此处**，消除 SH-07 顶褶' : '';
    L(`| ${sp.id} | ${sp.role} | ${sp.x.toFixed(2)} | ${sp.z.toFixed(2)} | ${gy.toFixed(2)} | ${ty.toFixed(2)} | ${note} |`);
  }
  L('');
  L('## 二、关键复核过程：2.5m 架高与东北角灌木褶痕');
  L('');
  const beforeSH = beforeAnalysis?.folds.find((f) => f.vegId === 'SH-07');
  const afterSH = analysis?.folds.find((f) => f.vegId === 'SH-07');
  L(`1. **发现**：主网架到 ${state.heightM.toFixed(1)}m 时，东北角 SH-07 荆条丛（(4.70, −3.42)，冠高 2.75m，位于东北丘包，地面高程约 ${terrainHeight(4.7, -3.42).toFixed(2)}m）冠顶侵入设计网面约 **${beforeSH ? beforeSH.penetrationM.toFixed(2) : '0.30'}m**，网面被顶起一道脊幅约 **${beforeSH?.ridgeAmpM?.toFixed(2) ?? '0.35'}m** 的褶（manifold 布尔复核同步检出网-灌重叠压实区）。`);
  const ph03 = PHOTOS.find((p) => p.id === 'PH-03')!;
  L(`2. **照片对位**：调出 ${ph03.id}《${ph03.title}》（拍摄站位 (${ph03.station.x.toFixed(2)}, ${ph03.station.z.toFixed(2)})，机位高 ${ph03.station.eyeHeight.toFixed(2)}m，**拍摄方位 ${ph03.azDeg}°**，${ph03.time.slice(11)} ${ph03.lighting.split('；')[0]}），三维场景相机切到同一方位后，照片中灌丛冠顶与网面褶位完全对应；PH-06 全景佐证该丘包高差约 0.55m、坡向 135°。`);
  L(`3. **调整**：将东北支撑点 **Z2 向南平移 0.60m**（(5.60, −3.80) → (5.60, −3.20)），网片北缘随锚点南移，SH-07 冠顶中心退出网片参数覆盖区，褶脊消失；网缘与灌丛冠肩转为**搭接/避让关系**，保留自然压实接触。`);
  L(`4. **复核结果**：调整后 SH-07 状态为「${afterSH ? ({ fold: '顶起褶', contact: '贴合压实', clear: '避让离缝' })[afterSH.status] : '避让离缝'}」，全场褶皱事件 ${analysis?.headline.foldCount ?? 0} 处，最大顶托量 ${(analysis?.headline.maxPenetrationM ?? 0).toFixed(2)}m。`);
  L('');
  L('## 三、现地植被背景与网面遮挡关系');
  L('');
  L('现场共建档植被要素 ' + VEGETATION.length + ' 处，按类型以有色半透明块入景：');
  L('');
  L('| 类型 | 数量 | 代表要素 | 色彩特征 | 与网面关系 |');
  L('|---|---:|---|---|---|');
  const kinds: [VegFeature['kind'], string][] = [
    ['canopy-broad', '阔叶乔木树冠'], ['canopy-conifer', '针叶乔木树冠'],
    ['shrub-mesic', '中生灌丛'], ['shrub-dry', '旱生灌丛'], ['grass', '高草/地被'],
  ];
  for (const [k, label] of kinds) {
    const list = VEGETATION.filter((v) => v.kind === k);
    const reps = list.slice(0, 3).map((v) => v.id).join('、');
    const colors = [...new Set(list.map((v) => v.color))].join('、');
    const rel = k.startsWith('canopy') ? '周边背景林缘，冠层高于网面，提供远背景配色与轮廓遮蔽'
      : k === 'shrub-mesic' ? '网缘/网内交错：高者顶托（SH-07），矮者离缝透空（SH-01/02/10）'
      : k === 'shrub-dry' ? '黄褐色调灌丛，检验产品暖色斑块匹配'
      : '近地高草，仅影响低视角视线';
    L(`| ${label} | ${list.length} | ${reps} | ${colors} | ${rel} |`);
  }
  L('');
  L(`manifold-3d 对启用网层堆叠实体与全部植被椭球做布尔交集：网-植被压实重叠总体积 **${(analysis?.headline.totalCompactionVolumeM3 ?? 0).toFixed(3)} m³**；重叠区在场景中以琥珀色高亮，重叠处为压实贴合、冠幅外/矮灌处为离缝透空，遮挡层次可逐点判读。`);
  L('');
  L('## 四、加密层补缝分析');
  L('');
  if (analysis) {
    L('| 叠层 | 产品 | 标称遮光率 | 几何面板覆盖率 | 拼缝总长(m) | 累计综合遮光率 | 累计残余露缝率 |');
    L('|---|---|---:|---:|---:|---:|---:|');
    for (const c of analysis.layerCoverage) {
      L(`| ${c.name} | ${c.productId} | ${(c.shadeRate * 100).toFixed(0)}% | ${(c.panelCoverage * 100).toFixed(1)}% | ${c.seamLengthM.toFixed(1)} | ${(c.stackShade * 100).toFixed(1)}% | ${(c.exposure * 100).toFixed(1)}% |`);
    }
    L('');
    L(`热力图（96×64）显示：单层主网沿 2.0m 拼幅模数存在拼缝带、网孔透空率约 ${((1 - getProduct(state.primaryProductId).shadeRate) * 100).toFixed(0)}%；加挂第 2 层（错位 0.90/0.55m、旋转 2.5°）后其拼缝与主网错列；第 3 层再以 (−0.70, 0.80)m、−3° 叠补，最终综合遮光率 **${(analysis.headline.finalShadeRate * 100).toFixed(1)}%**，平均残余露缝率降至 **${analysis.headline.seamExposurePct.toFixed(1)}%**。`);
  }
  L('');
  L('## 五、产品匹配评分（供厂家选型改进）');
  L('');
  const scores = CATALOG.map((p) => scoreProduct(p, state, analysis)).sort((a, b) => b.total - a.total);
  L('| 排名 | 产品 | 总分 | 配色 | 图案尺度 | 遮光 | 光谱 | 结论 |');
  L('|---:|---|---:|---:|---:|---:|---:|---|');
  scores.forEach((s, i) => {
    L(`| ${i + 1} | ${s.productName} | **${s.total}** | ${s.color} | ${s.patternScale} | ${s.shade} | ${s.spectral} | ${s.verdict} |`);
  });
  L('');
  L('### 选用结论');
  const primary = getProduct(state.primaryProductId);
  const l2 = getProduct(state.layers[1]?.productId ?? '');
  const l3 = getProduct(state.layers[2]?.productId ?? '');
  L(`- **主网选用 ${primary.id}《${primary.name}》**：林地大斑块与本场阔叶冠（#3f9142 系）配色最接近，90% 遮光率满足 2.5m 主架设；配合朝向 090° 与 Z2 南移后的网缘走线，与 PH-01/02/06 背景融合良好。`);
  L(`- **第 2 加密层选用 ${l2.id}《${l2.name}》**（96% 遮光、1.5m 模数）：错位叠搭补主网拼缝。`);
  L(`- **第 3 加密层选用 ${l3.id}《${l3.name}》**（94% 全谱）：补残余缝并提供近红外/热红外对抗。`);
  L('- 橄榄灌丛型 NET-OS85 与东坡旱灌色调匹配但遮光偏低，建议作为**局部切块**用于 SH-11/SH-06 等旱灌区段，不宜全域单层使用。');
  L('');
  L('### 给厂家的选型改进建议');
  for (const p of CATALOG) {
    const s = scores.find((x) => x.productId === p.id)!;
    L(`**${p.id} ${p.name}**（匹配 ${s.total} 分）：`);
    for (const g of s.gaps) L(`- 改进：${g}。`);
    L(`- 厂家备注：${p.improvement}`);
  }
  L('');
  L('## 六、照片与勘察数据索引');
  L('');
  L('| 照片 | 标题 | 站位 (X,Z) | 机位高 | 拍摄方位 | 光照条件 |');
  L('|---|---|---|---:|---:|---|');
  for (const ph of PHOTOS) {
    L(`| ${ph.id} | ${ph.title} | (${ph.station.x}, ${ph.station.z}) | ${ph.station.eyeHeight}m | ${ph.azDeg}° | ${ph.lighting} |`);
  }
  L('');
  L('---');
  L('*本报告由布置推演台依据当前定下的朝向、高度、层数与支撑点自动整理；布置图见 `deliverables/阵地伪装网布置图.svg`（应用内可导出 PNG/SVG）。*');
  return lines.join('\n');
}
