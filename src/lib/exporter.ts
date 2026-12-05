// 施工清单导出：CSV（带 BOM，Excel 可直接打开）+ 工程 JSON
import type { ProjectState, SimResult } from './types';
import { CURVES, CATALOG_MAP } from './catalog';

function csvCell(v: string | number): string {
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function fmt(n: number, digits = 1): string {
  return n.toFixed(digits);
}

export function buildLampCsv(p: ProjectState, sim?: SimResult | null): string {
  const header = [
    '序号', '施工编号', '灯具型号', '品牌', '功率(W)', '光束角(°)', '配光曲线',
    '色温(K)', '安装高度(m)', '安装面/位置', 'X坐标(m)', 'Z坐标(m)',
    '瞄准方位角(°)', '俯仰角(°)', '数量', '参考单价(元)', '合价(元)',
    sim ? '该灯峰值照度(lx)' : '', sim ? '该灯眩光指数' : ''
  ].filter(Boolean);

  const rows: string[] = [header.map(csvCell).join(',')];

  const sorted = [...p.lamps].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  let totalQty = 0;
  let totalCost = 0;

  sorted.forEach((l, i) => {
    const model = CATALOG_MAP[l.modelId];
    const price = model?.price ?? 0;
    const qty = 1;
    totalQty += qty;
    totalCost += price * qty;
    const st = sim?.lampStats[l.id];
    const row = [
      i + 1,
      l.code,
      model?.name ?? l.modelId,
      model?.brand ?? '',
      l.powerW,
      l.beamAngle,
      CURVES[l.curveId]?.name ?? l.curveId,
      l.cct,
      fmt(l.y, 2),
      l.mountLabel,
      fmt(l.x, 2),
      fmt(l.z, 2),
      fmt(l.aimAz, 1),
      fmt(l.aimTilt, 1),
      qty,
      price,
      price * qty,
      st ? fmt(st.peakE, 0) : '',
      st ? fmt(st.glare * 100, 0) : ''
    ];
    rows.push(row.map(csvCell).join(','));
  });

  // 采购汇总（按型号聚合）
  rows.push('');
  rows.push(['采购汇总'].map(csvCell).join(','));
  rows.push(['灯具型号', '品牌', '功率(W)', '光束角(°)', '配光曲线', '色温(K)', '数量(盏)', '单价(元)', '合计(元)'].map(csvCell).join(','));
  const agg = new Map<string, { name: string; brand: string; power: number; beam: number; curve: string; cct: number; qty: number; price: number }>();
  for (const l of sorted) {
    const model = CATALOG_MAP[l.modelId];
    const key = l.modelId;
    const cur = agg.get(key);
    if (cur) cur.qty += 1;
    else agg.set(key, {
      name: model?.name ?? l.modelId,
      brand: model?.brand ?? '',
      power: l.powerW,
      beam: l.beamAngle,
      curve: CURVES[l.curveId]?.name ?? l.curveId,
      cct: l.cct,
      qty: 1,
      price: model?.price ?? 0
    });
  }
  for (const a of agg.values()) {
    rows.push([a.name, a.brand, a.power, a.beam, a.curve, a.cct, a.qty, a.price, a.qty * a.price].map(csvCell).join(','));
  }
  rows.push(['合计', '', '', '', '', '', totalQty, '', totalCost].map(csvCell).join(','));

  // 设计指标摘要
  if (sim) {
    rows.push('');
    rows.push(['设计校验摘要'].map(csvCell).join(','));
    rows.push(['篮球场平均照度(lx)', fmt(sim.court.avg, 0), '目标≥200', sim.courtReadable ? '达标' : '未达标'].map(csvCell).join(','));
    rows.push(['篮球场均匀度 U0', fmt(sim.court.u0, 2), '目标≥0.50', sim.court.u0 >= 0.5 ? '达标' : '未达标'].map(csvCell).join(','));
    rows.push(['停车位平均照度(lx)', fmt(sim.parking.avg, 0), '目标≥30', sim.parkingReadable ? '达标' : '未达标'].map(csvCell).join(','));
    rows.push(['停车位均匀度 U0', fmt(sim.parking.u0, 2), '目标≥0.40', sim.parking.u0 >= 0.4 ? '达标' : '未达标'].map(csvCell).join(','));
    rows.push(['最大眩光指数(0-100)', fmt(sim.glareMax * 100, 0), '阈值<55', sim.glareOk ? '可控' : '需调整'].map(csvCell).join(','));
    rows.push(['总安装功率(W)', sim.totalPowerW, '', ''].map(csvCell).join(','));
  }

  // BOM 头，Excel 中文不乱码
  return '﻿' + rows.join('\r\n');
}

export function buildJson(p: ProjectState): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), app: 'bridge-light-planner', project: p }, null, 2);
}

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function exportCsv(p: ProjectState, sim: SimResult | null): void {
  downloadText(`桥下灯具点位施工清单-${stamp()}.csv`, buildLampCsv(p, sim), 'text/csv;charset=utf-8');
}

export function exportJson(p: ProjectState): void {
  downloadText(`桥下照明工程-${stamp()}.json`, buildJson(p), 'application/json;charset=utf-8');
}
