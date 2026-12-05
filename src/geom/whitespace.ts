/** 空白区域计算(功能1):占用栅格 + 最大空闲矩形分解 */

import type { Vec, WhitespaceRegion } from '../model/types';
import { pointInPolygon, type Rect } from './geometry';

export type { WhitespaceRegion };

export interface OccupancyGrid {
  cols: number;
  rows: number;
  cell: number;          // 单元边长(世界坐标)
  origin: Vec;
  occupied: Uint8Array;  // 1 = 被部件轮廓占用
}

export function buildOccupancy(
  outlines: Vec[][],
  bounds: Rect,
  cell = 12,
): OccupancyGrid {
  const cols = Math.max(1, Math.ceil(bounds.w / cell));
  const rows = Math.max(1, Math.ceil(bounds.h / cell));
  const occupied = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = {
        x: bounds.x + (c + 0.5) * cell,
        y: bounds.y + (r + 0.5) * cell,
      };
      for (const poly of outlines) {
        if (pointInPolygon(p, poly)) { occupied[r * cols + c] = 1; break; }
      }
    }
  }
  return { cols, rows, cell, origin: { x: bounds.x, y: bounds.y }, occupied };
}

export function markRectOccupied(grid: OccupancyGrid, rect: Rect): void {
  const c0 = Math.max(0, Math.floor((rect.x - grid.origin.x) / grid.cell));
  const r0 = Math.max(0, Math.floor((rect.y - grid.origin.y) / grid.cell));
  const c1 = Math.min(grid.cols - 1, Math.floor((rect.x + rect.w - grid.origin.x) / grid.cell));
  const r1 = Math.min(grid.rows - 1, Math.floor((rect.y + rect.h - grid.origin.y) / grid.cell));
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) grid.occupied[r * grid.cols + c] = 1;
}

/** 最大空闲矩形分解(直方图最大矩形法的逐行版本),返回按面积降序的空白区 */
export function findWhitespace(grid: OccupancyGrid, minArea = 0): WhitespaceRegion[] {
  const { cols, rows, cell, origin, occupied } = grid;
  const heights = new Array<number>(cols).fill(0);
  const regions: WhitespaceRegion[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      heights[c] = occupied[r * cols + c] ? 0 : heights[c] + 1;
    }
    // 当前行作为底边的最大矩形集合(单调栈,栈内保存矩形左边界与高度)
    const stack: { idx: number; h: number }[] = [];
    for (let c = 0; c <= cols; c++) {
      const h = c < cols ? heights[c] : 0;
      let start = c;
      while (stack.length && stack[stack.length - 1].h > h) {
        const top = stack.pop()!;
        start = top.idx;
        regions.push({
          rect: {
            x: origin.x + top.idx * cell,
            y: origin.y + (r - top.h + 1) * cell,
            w: (c - top.idx) * cell,
            h: top.h * cell,
          },
          area: (c - top.idx) * top.h * cell * cell,
        });
      }
      if (c < cols && (stack.length === 0 || stack[stack.length - 1].h < h)) {
        stack.push({ idx: start, h });
      }
    }
  }

  // 去重:被更大区域完全包含的小区域丢弃
  regions.sort((a, b) => b.area - a.area);
  const kept: WhitespaceRegion[] = [];
  for (const reg of regions) {
    if (reg.area < minArea) continue;
    const dup = kept.some(k =>
      reg.rect.x >= k.rect.x && reg.rect.y >= k.rect.y &&
      reg.rect.x + reg.rect.w <= k.rect.x + k.rect.w &&
      reg.rect.y + reg.rect.h <= k.rect.y + k.rect.h);
    if (!dup) kept.push(reg);
  }
  return kept;
}
