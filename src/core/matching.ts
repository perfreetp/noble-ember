// 网面产品 × 现地植被匹配评估（供选型结论与厂家改进建议）。
import { VEGETATION, VEG_COLORS } from './site-data';
import type { AnalysisResult, NetProduct, RigState, VegFeature } from './types';

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}
function rgbToLabLike(r: number, g: number, b: number): [number, number, number] {
  // 简化的加权色差（足够用于配色匹配排序）
  return [0.299 * r + 0.587 * g + 0.114 * b, g, b];
}
function colorDist(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const [l1, ,] = rgbToLabLike(r1, g1, b1);
  const [l2, ,] = rgbToLabLike(r2, g2, b2);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2, (l1 - l2) * 0.4);
}

export interface MatchScore {
  productId: string;
  productName: string;
  total: number;
  color: number;
  patternScale: number;
  shade: number;
  spectral: number;
  verdict: string;
  strengths: string[];
  gaps: string[];
}

/** 现地植被主色板（按面积/数量加权） */
export function sitePalette(): { color: string; weight: number; kind: VegFeature['kind'] }[] {
  const acc = new Map<string, { weight: number; kind: VegFeature['kind'] }>();
  for (const v of VEGETATION) {
    const area = Math.PI * v.rx * v.rz * (v.kind.startsWith('canopy') ? 1.6 : 1);
    const cur = acc.get(v.color) ?? { weight: 0, kind: v.kind };
    cur.weight += area;
    acc.set(v.color, cur);
  }
  return [...acc.entries()].map(([color, v]) => ({ color, weight: v.weight, kind: v.kind }));
}

export function scoreProduct(p: NetProduct, state: RigState, analysis: AnalysisResult | null): MatchScore {
  const palette = sitePalette();
  const totalW = palette.reduce((a, x) => a + x.weight, 0);

  // 1) 配色匹配：产品调色板到现场植被色的加权最近距离
  let colorHit = 0;
  for (const pc of p.palette) {
    let best = Infinity;
    let bestW = 0;
    for (const sc of palette) {
      const d = colorDist(pc, sc.color);
      const score = Math.max(0, 1 - d / 190);
      if (score > best) {
        best = score;
        bestW = sc.weight / totalW;
      }
    }
    colorHit += best * (0.2 + bestW);
  }
  const color = Math.round(Math.min(100, (colorHit / p.palette.length) * 118));

  // 2) 图案尺度：现场冠层/灌丛特征尺度 0.9~3.0m，主关注灌丛碎冠 ~1.0~1.6m
  const targetScale = 1.4;
  const scaleErr = Math.abs(p.patchScaleM - targetScale) / targetScale;
  const patternScale = Math.round(Math.max(35, 100 - scaleErr * 70));

  // 3) 遮光率适配：2.5m 架高 + 周边 1.5~2.75m 灌丛，单层宜 ≥0.88；加密层宜 ≥0.94
  const isLayer = p.category === '加密层';
  const need = isLayer ? 0.94 : 0.88;
  const shade = Math.round(Math.max(40, Math.min(100, 60 + (p.shadeRate - need) * 260 + (p.shadeRate >= need ? 20 : 0))));

  // 4) 光谱：覆盖波段越多越好
  const bandCount = p.spectralBands.length;
  const spectral = Math.round(Math.min(100, 55 + bandCount * 12));

  const total = Math.round(color * 0.35 + patternScale * 0.2 + shade * 0.25 + spectral * 0.2);

  const strengths: string[] = [];
  const gaps: string[] = [];
  if (color >= 72) strengths.push('调色板与现场植被色板重合度高，远观融于林缘灌丛背景');
  else gaps.push('主色块与现场占比较高的黄绿/黄褐色灌丛色差偏大');
  if (patternScale >= 70) strengths.push(`斑块特征尺度 ${p.patchScaleM}m 与灌丛冠面尺度匹配`);
  else gaps.push(`斑块尺度 ${p.patchScaleM}m 偏大/偏小，与 SH-07 等灌丛细碎冠面（约 1.2~1.6m）不匹配`);
  if (p.shadeRate >= need) strengths.push(`标称遮光率 ${(p.shadeRate * 100).toFixed(0)}% 满足${isLayer ? '加密补缝' : '主网'}要求`);
  else gaps.push(`遮光率 ${(p.shadeRate * 100).toFixed(0)}% 偏低，单层在 2.5m 高度拼缝/网孔处露空明显`);
  if (bandCount >= 3) strengths.push(`光谱覆盖 ${p.spectralBands.join('、')}，具备多波段对抗基础`);
  else gaps.push('光谱波段覆盖不足，建议补充近红外/热红外一致性指标');

  const verdict =
    total >= 82 ? '推荐选用' : total >= 68 ? '可选（需按建议改进）' : '不建议单独使用';

  void state;
  void analysis;
  return { productId: p.id, productName: `${p.brand} ${p.name}`, total, color, patternScale, shade, spectral, verdict, strengths, gaps };
}
