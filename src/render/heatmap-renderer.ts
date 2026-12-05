import { Container, Graphics, Text } from 'pixi.js';
import type { LevelCoverage, Rack } from '../domain/types';
import { COLORS } from './draw';

export const HEATMAP_W = 760;
export const HEATMAP_H = 260;
const ROW_H = 58;
const LABEL_W = 70;

/** 覆盖数 0..max → 热力色(浅蓝→深蓝,越深覆盖越全) */
export function heatColor(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0xeef1f5;
  const t = value / max;
  // 在 #dbeafe(219,234,254) 与 #1e3a8a(30,58,138) 之间插值
  const r = Math.round(219 + (30 - 219) * t);
  const g = Math.round(234 + (58 - 234) * t);
  const b = Math.round(254 + (138 - 254) * t);
  return (r << 16) | (g << 8) | b;
}

/**
 * 档位覆盖热力图:每行一种姿态,每格一个档位。
 * 格内数字 = 覆盖的体型数;颜色越深覆盖越全。
 */
export function renderHeatmap(
  coverage: LevelCoverage[],
  rack: Rack,
  width = HEATMAP_W,
  height = HEATMAP_H,
): Container {
  const root = new Container();
  const g = new Graphics();
  root.addChild(g);
  g.rect(0, 0, width, height).fill(COLORS.panel).stroke({ width: 1, color: COLORS.grid });

  const maxCover = 5; // 每种姿态最多 5 个体型
  const cellW = (width - LABEL_W - 16) / rack.holeCount;

  const rows: Array<{ key: 'standing' | 'seated'; name: string; y: number }> = [
    { key: 'standing', name: '站姿', y: 18 },
    { key: 'seated', name: '坐姿', y: 18 + ROW_H },
  ];

  for (const row of rows) {
    const label = new Text({
      text: row.name,
      style: { fontSize: 13, fill: COLORS.text, fontWeight: 'bold' },
    });
    label.position.set(10, row.y + ROW_H / 2 - 8);
    root.addChild(label);

    coverage.forEach((c, level) => {
      const value = c[row.key];
      const x = LABEL_W + level * cellW;
      const color = heatColor(value, maxCover);
      g.rect(x + 1, row.y, cellW - 2, ROW_H - 8).fill(color);

      const txt = new Text({
        text: String(value),
        style: {
          fontSize: 12,
          fill: value >= 4 ? 0xffffff : COLORS.text,
          fontWeight: 'bold',
        },
      });
      txt.anchor.set(0.5, 0.5);
      txt.position.set(x + cellW / 2, row.y + (ROW_H - 8) / 2);
      root.addChild(txt);

      // 每 5 档标一次孔位高度
      if (level % 5 === 0 || level === rack.holeCount - 1) {
        const hLabel = new Text({
          text: `${(c.height * 1000).toFixed(0)}`,
          style: { fontSize: 9, fill: COLORS.textLight },
        });
        hLabel.anchor.set(0.5, 0);
        hLabel.position.set(x + cellW / 2, row.y + ROW_H - 6);
        root.addChild(hLabel);
      }
    });
  }

  const axis = new Text({
    text: `档位 →(数字为覆盖体型数,单位 mm 为孔位高度;孔距 ${rack.holeSpacing * 1000}mm)`,
    style: { fontSize: 11, fill: COLORS.textLight },
  });
  axis.position.set(10, height - 22);
  root.addChild(axis);

  return root;
}
