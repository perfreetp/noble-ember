/** 引线路由(功能3):栅格 A* 绕开部件轮廓与其他文字块,输出简化折线 */

import type { Vec } from '../model/types';
import { simplifyPolyline } from './geometry';
import type { OccupancyGrid } from './whitespace';

interface Node {
  c: number; r: number;
  g: number; f: number;
  parent: Node | null;
}

/**
 * 从文字块边缘到部件锚点求一条避障折线。
 * grid 中 1 = 障碍(部件轮廓膨胀 + 其他文字块)。
 * 起点终点若落在障碍格内,先拉到最近空格。
 */
export function routeLeader(grid: OccupancyGrid, from: Vec, to: Vec): Vec[] {
  const { cols, rows, cell, origin, occupied } = grid;
  const toCell = (p: Vec) => ({
    c: Math.max(0, Math.min(cols - 1, Math.floor((p.x - origin.x) / cell))),
    r: Math.max(0, Math.min(rows - 1, Math.floor((p.y - origin.y) / cell))),
  });
  const toWorld = (c: number, r: number): Vec => ({
    x: origin.x + (c + 0.5) * cell,
    y: origin.y + (r + 0.5) * cell,
  });
  const isFree = (c: number, r: number) =>
    c >= 0 && r >= 0 && c < cols && r < rows && occupied[r * cols + c] === 0;

  const nearestFree = (c: number, r: number): { c: number; r: number } => {
    if (isFree(c, r)) return { c, r };
    for (let rad = 1; rad < Math.max(cols, rows); rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          if (isFree(c + dc, r + dr)) return { c: c + dc, r: r + dr };
        }
      }
    }
    return { c, r };
  };

  const s = nearestFree(toCell(from).c, toCell(from).r);
  const t = nearestFree(toCell(to).c, toCell(to).r);

  // A*,8 邻接,斜向代价 √2,靠近障碍的格子加罚(让引线贴着留白中线走)
  const penalty = (c: number, r: number): number => {
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++)
        if (!isFree(c + dc, r + dr)) return 0.6;
    return 0;
  };

  const key = (c: number, r: number) => r * cols + c;
  const open: Node[] = [];
  const gScore = new Map<number, number>();
  const h = (c: number, r: number) => Math.hypot(c - t.c, r - t.r);
  const start: Node = { c: s.c, r: s.r, g: 0, f: h(s.c, s.r), parent: null };
  open.push(start);
  gScore.set(key(s.c, s.r), 0);
  const closed = new Set<number>();
  let end: Node | null = null;
  let guard = cols * rows * 4;

  while (open.length && guard-- > 0) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.c, cur.r);
    if (closed.has(ck)) continue;
    closed.add(ck);
    if (cur.c === t.c && cur.r === t.r) { end = cur; break; }
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dc && !dr) continue;
        const nc = cur.c + dc, nr = cur.r + dr;
        if (!isFree(nc, nr)) continue;
        // 禁止斜穿障碍角
        if (dc && dr && (!isFree(cur.c + dc, cur.r) || !isFree(cur.c, cur.r + dr))) continue;
        const step = (dc && dr ? Math.SQRT2 : 1) + penalty(nc, nr);
        const g = cur.g + step;
        const nk = key(nc, nr);
        if (g < (gScore.get(nk) ?? Infinity)) {
          gScore.set(nk, g);
          open.push({ c: nc, r: nr, g, f: g + h(nc, nr), parent: cur });
        }
      }
    }
  }

  let pts: Vec[];
  if (end) {
    const rev: Vec[] = [];
    for (let n: Node | null = end; n; n = n.parent) rev.push(toWorld(n.c, n.r));
    pts = rev.reverse();
  } else {
    pts = [from, to]; // 找不到路时直连兜底
  }

  pts[0] = from;
  pts[pts.length - 1] = to;
  return simplifyPolyline(pts, cell * 0.8);
}
