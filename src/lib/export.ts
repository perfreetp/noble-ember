// 喷头坐标表：行模型、CSV 生成、文件下载
import type { Nozzle, PoolDef } from '../types';
import { MODEL_MAP } from '../data/catalog';
import { buildArc, floorYAt } from './arc';

export interface TableRow {
  index: number;
  code: string;
  modelName: string;
  waterType: string;
  zoneName: string;
  x: number;
  z: number;
  floorY: number; // 池底标高 m（水面 0）
  depth: number; // 水深 m
  dn: number;
  heading: number;
  elevation: number;
  range: number; // 实际射程 m
  peakHeight: number; // 相对出口峰高 m
  peakY: number; // 顶点绝对标高 m
}

export function buildTableRows(nozzles: Nozzle[], pool: PoolDef): TableRow[] {
  const zoneMap = new Map(pool.zones.map((z) => [z.id, z]));
  // 按分区顺序 + 编号排序，方便安装队按区施工
  const zoneOrder = new Map(pool.zones.map((z, i) => [z.id, i]));
  const sorted = [...nozzles].sort((a, b) => {
    const za = zoneOrder.get(a.zoneId) ?? 999;
    const zb = zoneOrder.get(b.zoneId) ?? 999;
    if (za !== zb) return za - zb;
    return a.code.localeCompare(b.code, 'zh-CN');
  });
  return sorted.map((n, i) => {
    const model = MODEL_MAP.get(n.modelId);
    const arc = model ? buildArc(n, model, pool) : null;
    const fy = floorYAt(pool, n.x);
    return {
      index: i + 1,
      code: n.code,
      modelName: model?.name ?? n.modelId,
      waterType: model?.waterType ?? '',
      zoneName: zoneMap.get(n.zoneId)?.name ?? n.zoneId,
      x: round3(n.x),
      z: round3(n.z),
      floorY: round3(fy),
      depth: round3(-fy),
      dn: model?.dn ?? 0,
      heading: Math.round(n.heading * 10) / 10,
      elevation: Math.round(n.elevation * 10) / 10,
      range: arc ? round2(arc.actualRange) : 0,
      peakHeight: arc ? round2(arc.peakHeight) : 0,
      peakY: arc ? round2(arc.peakY) : 0,
    };
  });
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}
function round3(v: number) {
  return Math.round(v * 1000) / 1000;
}

const CSV_HEADERS = [
  '序号',
  '喷头编号',
  '喷头型号',
  '水型',
  '所属分区',
  'X坐标(m)',
  'Z坐标(m)',
  '池底标高(m)',
  '水深(m)',
  '接管口径DN(mm)',
  '朝向角(°)',
  '仰角(°)',
  '实际射程(m)',
  '水柱峰高(m)',
  '顶点标高(m)',
];

export function rowsToCsv(rows: TableRow[]): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const r of rows) {
    const vals = [
      r.index,
      r.code,
      r.modelName,
      r.waterType,
      r.zoneName,
      r.x,
      r.z,
      r.floorY,
      r.depth,
      r.dn,
      r.heading,
      r.elevation,
      r.range,
      r.peakHeight,
      r.peakY,
    ].map((v) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    });
    lines.push(vals.join(','));
  }
  // BOM 让 Excel 正确识别 UTF-8 中文
  return '﻿' + lines.join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadCsv(nozzles: Nozzle[], pool: PoolDef) {
  const rows = buildTableRows(nozzles, pool);
  const stamp = new Date();
  const pad = (v: number) => String(v).padStart(2, '0');
  const name = `喷头坐标表_${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}_${pad(stamp.getHours())}${pad(stamp.getMinutes())}.csv`;
  downloadTextFile(name, rowsToCsv(rows), 'text/csv');
  return name;
}

export function downloadJsonLayout(nozzles: Nozzle[], pool: PoolDef) {
  const payload = {
    tool: 'pool-nozzle-layout',
    exportedAt: new Date().toISOString(),
    pool,
    nozzles,
  };
  downloadTextFile(`喷头摆位文件_${Date.now()}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

export async function copyCsv(nozzles: Nozzle[], pool: PoolDef): Promise<boolean> {
  const csv = rowsToCsv(buildTableRows(nozzles, pool));
  try {
    await navigator.clipboard.writeText(csv);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = csv;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}
