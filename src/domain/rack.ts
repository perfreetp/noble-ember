import type { Rack } from './types';

/** 两款预置训练架:孔位间距/档位/容差各不相同,用于演示覆盖差异 */
export const RACK_PRESETS: Rack[] = [
  {
    id: 'rack-a',
    name: 'A 架 · 深蹲综合训练架(50mm 孔距)',
    holeSpacing: 0.05,
    minHoleHeight: 0.4,
    holeCount: 33, // 0.40m ~ 2.00m
    gripReach: 0.32,
    benchHeight: 0.45,
    tolerance: 0.02,
  },
  {
    id: 'rack-b',
    name: 'B 架 · 商用可调拉力架(75mm 孔距)',
    holeSpacing: 0.075,
    minHoleHeight: 0.35,
    holeCount: 21, // 0.35m ~ 1.85m
    gripReach: 0.28,
    benchHeight: 0.42,
    tolerance: 0.025,
  },
];

/** 返回第 level 档孔位的离地高度 */
export function levelHeight(rack: Rack, level: number): number {
  return rack.minHoleHeight + level * rack.holeSpacing;
}

export function maxLevelHeight(rack: Rack): number {
  return levelHeight(rack, rack.holeCount - 1);
}

/**
 * 找距离目标高度最近的档位。
 * 目标高度超出孔位范围时夹取到边界档,并通过返回值让调用方知道发生了越界。
 */
export function nearestLevel(
  rack: Rack,
  targetHeight: number,
): { level: number; height: number; clamped: boolean } {
  const raw = (targetHeight - rack.minHoleHeight) / rack.holeSpacing;
  const clampedRaw = Math.max(0, Math.min(rack.holeCount - 1, raw));
  const level = Math.round(clampedRaw);
  return {
    level,
    height: levelHeight(rack, level),
    clamped: raw < -0.5 || raw > rack.holeCount - 0.5,
  };
}
