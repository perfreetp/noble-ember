/** 文字块自动摆放(功能2)与避让让位(功能6) */

import type { Vec } from '../model/types';
import {
  dist, inflateRect, rectCenter, rectContainsRect, rectsOverlap, type Rect,
} from './geometry';
import type { OccupancyGrid, WhitespaceRegion } from './whitespace';
import { markRectOccupied } from './whitespace';

export interface PlacementResult {
  pos: Vec;            // 文字块中心
  displacedFrom: Vec | null;  // 发生让位时的原始位置
}

/**
 * 在空白区中为文字块找最近可放位置:
 * 1. 先找能完整容纳文字块、且中心离锚点最近的空白区;
 * 2. 放不下整块时退而求其次,取面积最大空白区内靠锚点一侧的位置;
 * 3. 与已放文字块重叠时,后放的沿让位方向外移(功能6)。
 */
export function placeBlock(
  anchor: Vec,
  size: { w: number; h: number },
  regions: WhitespaceRegion[],
  placed: Rect[],
  frame: Rect,
): PlacementResult {
  const margin = 6;
  let best: { pos: Vec; score: number } | null = null;

  for (const reg of regions) {
    const inner = inflateRect(reg.rect, -margin);
    if (inner.w < size.w || inner.h < size.h) continue;
    // 候选中心:空白区内离锚点最近的点
    const cx = Math.max(inner.x + size.w / 2, Math.min(anchor.x, inner.x + inner.w - size.w / 2));
    const cy = Math.max(inner.y + size.h / 2, Math.min(anchor.y, inner.y + inner.h - size.h / 2));
    const score = dist(anchor, { x: cx, y: cy });
    if (!best || score < best.score) best = { pos: { x: cx, y: cy }, score };
  }

  if (!best) {
    // 没有能容纳的空白区:放在最大空白区边缘,朝帧外方向偏移
    const biggest = regions[0];
    const c = biggest ? rectCenter(biggest.rect) : rectCenter(frame);
    const dir = { x: anchor.x - c.x, y: anchor.y - c.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    best = {
      pos: {
        x: anchor.x + (dir.x / len) * (size.w + 40),
        y: anchor.y + (dir.y / len) * (size.h + 40),
      },
      score: Infinity,
    };
  }

  // 限制在帧内
  best.pos.x = Math.max(frame.x + size.w / 2, Math.min(best.pos.x, frame.x + frame.w - size.w / 2));
  best.pos.y = Math.max(frame.y + size.h / 2, Math.min(best.pos.y, frame.y + frame.h - size.h / 2));

  // 功能6:与已放文字块冲突时,后放的往外让
  let pos = best.pos;
  let displacedFrom: Vec | null = null;
  let rect = centerToRect(pos, size);
  for (let iter = 0; iter < 24; iter++) {
    const hit = placed.find(p => rectsOverlap(inflateRect(p, margin), rect));
    if (!hit) break;
    if (!displacedFrom) displacedFrom = { ...pos };
    // 让位方向:从被挤块中心指向自己,向外让出一个身位
    const hc = rectCenter(hit);
    let dir = { x: pos.x - hc.x, y: pos.y - hc.y };
    if (Math.hypot(dir.x, dir.y) < 1) dir = { x: anchor.x - hc.x, y: anchor.y - hc.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    pos = {
      x: pos.x + (dir.x / len) * (size.w * 0.6 + margin),
      y: pos.y + (dir.y / len) * (size.h * 0.6 + margin),
    };
    pos.x = Math.max(frame.x + size.w / 2, Math.min(pos.x, frame.x + frame.w - size.w / 2));
    pos.y = Math.max(frame.y + size.h / 2, Math.min(pos.y, frame.y + frame.h - size.h / 2));
    rect = centerToRect(pos, size);
  }

  return { pos, displacedFrom };
}

export function centerToRect(center: Vec, size: { w: number; h: number }): Rect {
  return { x: center.x - size.w / 2, y: center.y - size.h / 2, w: size.w, h: size.h };
}

/** 把已放文字块标记进占用栅格,后续引线/摆放都会避开 */
export function occupyPlaced(grid: OccupancyGrid, placed: Rect[], margin = 4): void {
  for (const r of placed) markRectOccupied(grid, inflateRect(r, margin));
}

/** 检查文字块是否压到部件轮廓(供音位列换行判断,功能4) */
export function blockFitsInRegion(
  center: Vec,
  size: { w: number; h: number },
  region: WhitespaceRegion,
): boolean {
  return rectContainsRect(region.rect, centerToRect(center, size));
}
