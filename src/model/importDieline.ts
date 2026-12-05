import type { BoxDims, DielineModel, FaceGeom, FaceId, LineSeg, PolyCut } from './types';
import { DEFAULT_DIMS } from './dieline';

interface RawSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dash: boolean;
  creaseHint: boolean;
}

interface ParsedSvg {
  cuts: PolyCut[];
  segs: RawSeg[];
  width: number;
  height: number;
}

/** 解析 SVG 刀线：提取 line/rect/polygon/polyline/path 的几何与折线线索 */
export function parseDielineSvg(text: string, name: string): DielineModel {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) throw new Error('SVG 解析失败：文件不是有效的 SVG');

  const svg = doc.querySelector('svg');
  if (!svg) throw new Error('未找到 SVG 根节点');

  const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  const width = parseLen(svg.getAttribute('width')) || vb[2] || 400;
  const height = parseLen(svg.getAttribute('height')) || vb[3] || 300;

  const cuts: PolyCut[] = [];
  const segs: RawSeg[] = [];
  let cutIdx = 0;

  const isCreaseStyled = (el: Element): { dash: boolean; hint: boolean } => {
    const style = (el.getAttribute('style') || '') + ' ' + (el.getAttribute('stroke-dasharray') || '');
    const dashAttr = el.getAttribute('stroke-dasharray');
    const dash = !!dashAttr && dashAttr !== 'none' && !/^\s*$/.test(dashAttr) || /stroke-dasharray\s*:/.test(style);
    const idCls = `${el.getAttribute('id') || ''} ${el.getAttribute('class') || ''} ${el.getAttribute('data-layer') || ''}`.toLowerCase();
    const hint =
      /crease|fold|score|压痕|折线|折痕|虚线/.test(idCls) ||
      /#?[0-9a-f]{0,6}(1f6feb|2563eb|0066cc|0000ff|3b82f6)/i.test(el.getAttribute('stroke') || '') ||
      /stroke\s*:\s*(blue|#?[0-9a-f]*[0-9a-f]{2}6feb)/i.test(style);
    return { dash, hint };
  };

  const pushPoly = (points: Array<[number, number]>, el: Element) => {
    if (points.length < 2) return;
    const { dash, hint } = isCreaseStyled(el);
    // 折线样式的长线段同时进入 segs；闭合多边形按刀线处理
    cuts.push({ id: `import-cut-${cutIdx++}`, points });
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]];
      segs.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], dash, creaseHint: hint });
    }
  };

  svg.querySelectorAll('line').forEach((el) => {
    const x1 = num(el.getAttribute('x1'));
    const y1 = num(el.getAttribute('y1'));
    const x2 = num(el.getAttribute('x2'));
    const y2 = num(el.getAttribute('y2'));
    const { dash, hint } = isCreaseStyled(el);
    segs.push({ x1, y1, x2, y2, dash, creaseHint: hint });
  });

  svg.querySelectorAll('rect').forEach((el) => {
    const x = num(el.getAttribute('x')) || 0;
    const y = num(el.getAttribute('y')) || 0;
    const w = num(el.getAttribute('width'));
    const h = num(el.getAttribute('height'));
    if (!w || !h) return;
    // 跳过满版背景矩形（无描边且覆盖 viewBox 绝大部分）
    const stroke = (el.getAttribute('stroke') || '').trim();
    const style = el.getAttribute('style') || '';
    const hasStroke = stroke && stroke !== 'none' && stroke !== 'transparent' || /stroke\s*:/.test(style) && !/stroke\s*:\s*none/.test(style);
    const vbW = vb[2] || width;
    const vbH = vb[3] || height;
    const coversAll = w >= vbW * 0.95 && h >= vbH * 0.95 && x <= 1 && y <= 1;
    if (!hasStroke && coversAll) return;
    pushPoly(
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
        [x, y],
      ],
      el,
    );
  });

  svg.querySelectorAll('polygon, polyline').forEach((el) => {
    const pts = (el.getAttribute('points') || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => !Number.isNaN(n));
    const pairs: Array<[number, number]> = [];
    for (let i = 0; i + 1 < pts.length; i += 2) pairs.push([pts[i], pts[i + 1]]);
    if (el.tagName.toLowerCase() === 'polygon' && pairs.length) pairs.push(pairs[0]);
    pushPoly(pairs, el);
  });

  svg.querySelectorAll('path').forEach((el) => {
    const d = el.getAttribute('d') || '';
    const pts = flattenPath(d);
    if (pts.length >= 2) pushPoly(pts, el);
  });

  if (segs.length === 0) throw new Error('SVG 中没有可识别的刀线矢量图形（请导入含 line/path/rect 的 SVG）');

  // 归一化到原点（保留 10mm 内边距）
  const minX = Math.min(...segs.flatMap((s) => [s.x1, s.x2]));
  const minY = Math.min(...segs.flatMap((s) => [s.y1, s.y2]));
  const PAD = 10;
  const tx = -minX + PAD;
  const ty = -minY + PAD;
  const move = (p: Array<[number, number]>) => p.map(([x, y]) => [x + tx, y + ty] as [number, number]);
  const normCuts = cuts.map((c) => ({ ...c, points: move(c.points) }));
  const normSegs = segs.map((s) => ({ ...s, x1: s.x1 + tx, x2: s.x2 + tx, y1: s.y1 + ty, y2: s.y2 + ty }));

  const detected = detectFaces(normSegs);
  const sheetW = Math.max(...normSegs.flatMap((s) => [s.x1, s.x2])) + PAD;
  const sheetH = Math.max(...normSegs.flatMap((s) => [s.y1, s.y2])) + PAD;

  const dims: BoxDims = detected.dims ?? { ...DEFAULT_DIMS };
  const model: DielineModel = {
    dims,
    sheetW,
    sheetH,
    ox: 0,
    oy: 0,
    cuts: normCuts,
    lines: detected.lines,
    faces: detected.faces,
    foldGroups: detected.foldGroups,
    imported: true,
    sourceName: name,
  };
  return model;
}

function detectFaces(segs: RawSeg[]): {
  dims: BoxDims | null;
  lines: LineSeg[];
  faces: FaceGeom[];
  foldGroups: DielineModel['foldGroups'];
} {
  const axisV = segs.filter((s) => Math.abs(s.x1 - s.x2) < 0.6 && Math.abs(s.y1 - s.y2) > 8);
  const axisH = segs.filter((s) => Math.abs(s.y1 - s.y2) < 0.6 && Math.abs(s.x1 - s.x2) > 8);

  const creaseOf = (s: RawSeg) => s.dash || s.creaseHint;

  const cluster = (vals: number[], tol = 2.5): number[] => {
    const sorted = [...vals].sort((a, b) => a - b);
    const clusters: number[] = [];
    for (const v of sorted) {
      const last = clusters[clusters.length - 1];
      if (last !== undefined && Math.abs(v - last) <= tol) {
        clusters[clusters.length - 1] = (last + v) / 2;
      } else clusters.push(v);
    }
    return clusters;
  };

  // 竖边界簇（全部长竖线）与竖折线簇
  const vAll = cluster(axisV.map((s) => (s.x1 + s.x2) / 2));
  const vCrease = cluster(axisV.filter(creaseOf).map((s) => (s.x1 + s.x2) / 2));
  const hAll = cluster(axisH.map((s) => (s.y1 + s.y2) / 2));
  const hCrease = cluster(axisH.filter(creaseOf).map((s) => (s.y1 + s.y2) / 2));

  // 找横向 strip 上下边界：两条相距最远、且被多条线段共用的水平簇
  let stripTop = hAll[0];
  let stripBottom = hAll[hAll.length - 1];
  if (hCrease.length >= 2) {
    // 折线簇中取覆盖竖线范围最广的两条
    const spanOf = (yy: number) =>
      axisH.filter((s) => Math.abs((s.y1 + s.y2) / 2 - yy) < 2.5).reduce((m, s) => Math.max(m, Math.abs(s.x2 - s.x1)), 0);
    const ranked = [...hCrease].sort((a, b) => spanOf(b) - spanOf(a));
    if (ranked.length >= 2) {
      const pair = [ranked[0], ranked[1]].sort((a, b) => a - b);
      stripTop = pair[0];
      stripBottom = pair[1];
    }
  }
  const H = stripBottom - stripTop;

  // 竖边界中落在 strip 高度范围内、且跨度接近 H 的
  const vBounds = vAll
    .map((xx) => {
      const near = axisV.filter((s) => Math.abs((s.x1 + s.x2) / 2 - xx) < 2.5);
      const yLo = Math.min(...near.map((s) => Math.min(s.y1, s.y2)));
      const yHi = Math.max(...near.map((s) => Math.max(s.y1, s.y2)));
      return { xx, yLo, yHi, span: yHi - yLo };
    })
    .filter((b) => b.span > H * 0.55)
    .map((b) => b.xx)
    .sort((a, b) => a - b);

  // 期望 5 条竖边界 -> 4 个 strip 面板（左/正/右/背）
  const faces: FaceGeom[] = [];
  const lines: LineSeg[] = [];
  const foldGroups: DielineModel['foldGroups'] = [];

  const isCreaseX = (xx: number) => vCrease.some((c) => Math.abs(c - xx) < 3);
  const mkLine = (id: string, x1: number, y1: number, x2: number, y2: number, step: number, label: string): LineSeg => ({
    id,
    x1,
    y1,
    x2,
    y2,
    kind: 'crease',
    step,
    label,
  });

  if (vBounds.length >= 5 && H > 20) {
    // 取最符合 [D,W,D,W] 节奏的连续 5 簇
    const bounds = pickStripBounds(vBounds);
    const widths = bounds.slice(1).map((x, i) => x - bounds[i]);
    // 模式 [D, W, D, W]：第 1、3 窄（侧面 D），第 2、4 宽（正/背 W）
    const wCandidates = [widths[1] ?? widths[0], widths[3] ?? widths[widths.length - 1]];
    const W = Math.max(...wCandidates);
    const D = Math.min(widths[0] ?? W / 2, widths[2] ?? W / 2);
    const dims: BoxDims = { ...DEFAULT_DIMS, W: round1(W), H: round1(H), D: round1(D) };

    const v0 = bounds[0];
    const xs = bounds.slice(0, 4);
    const ids: FaceId[] = ['left', 'front', 'right', 'back'];
    const steps = [1, 1, 1, 2];
    const labels = ['左侧面', '正面', '右侧面', '背面'];
    const order = ['①', '基准', '①', '②'];
    for (let i = 0; i < 4; i++) {
      const rect = { x: xs[i], y: stripTop, w: widths[i], h: H };
      faces.push({ id: ids[i], name: labels[i], main: true, rect, foldStep: steps[i], orderLabel: order[i] });
      // 相邻面板分界线：仅当该边界带折线样式（虚线/命名 crease）时记录为折线
      if (isCreaseX(xs[i + 1])) {
        const step = i === 2 ? 2 : 1;
        lines.push(mkLine(`imp-crease-v-${i}`, xs[i + 1], stripTop, xs[i + 1], stripBottom, step, `${labels[i]}·${labels[i + 1]}`));
      }
    }
    // 粘口：v0 左侧若有几何空间，补一个 glue 面
    if (v0 > 18) {
      faces.push({
        id: 'glue',
        name: '粘口襟',
        main: false,
        rect: { x: Math.max(0, v0 - DEFAULT_DIMS.G), y: stripTop, w: Math.min(DEFAULT_DIMS.G, v0), h: H },
        foldStep: 3,
        orderLabel: '③',
      });
      lines.push(mkLine('imp-crease-glue', v0, stripTop, v0, stripBottom, 3, '粘口折线'));
    }

    // 顶/底面：在正面 x 范围上方/下方寻找水平延伸面板
    const front = faces[1];
    const topY = findFaceEdge(axisH, front.rect.x, front.rect.x + front.rect.w, stripTop, true);
    const botY = findFaceEdge(axisH, front.rect.x, front.rect.x + front.rect.w, stripBottom, false);
    const Dtop = topY !== null ? stripTop - topY : D;
    const Dbot = botY !== null ? botY - stripBottom : D;
    const DD = round1(Math.max(20, Math.min(Dtop, Dbot) || D));
    if (topY !== null && topY < stripTop - 8) {
      faces.push({
        id: 'top',
        name: '顶面',
        main: true,
        rect: { x: front.rect.x, y: topY, w: front.rect.w, h: stripTop - topY },
        foldStep: 5,
        orderLabel: '⑤',
      });
      lines.push(mkLine('imp-crease-top', front.rect.x, stripTop, front.rect.x + front.rect.w, stripTop, 5, '正面顶折线'));
    }
    if (botY !== null && botY > stripBottom + 8) {
      faces.push({
        id: 'bottom',
        name: '底面',
        main: true,
        rect: { x: front.rect.x, y: stripBottom, w: front.rect.w, h: botY - stripBottom },
        foldStep: 5,
        orderLabel: '⑤',
      });
      lines.push(mkLine('imp-crease-bottom', front.rect.x, stripBottom, front.rect.x + front.rect.w, stripBottom, 5, '正面底折线'));
    }

    foldGroups.push(
      { step: 1, title: '折左右侧面', desc: '按竖折线折起左右侧面', lineIds: ['imp-crease-v-0', 'imp-crease-v-1', 'imp-crease-v-2'] },
      { step: 2, title: '折背面围筒', desc: '折出背面围成筒状', lineIds: ['imp-crease-v-2'] },
      { step: 3, title: '粘合粘口襟', desc: '粘口襟涂胶压合', lineIds: ['imp-crease-glue'] },
      { step: 5, title: '折顶底面', desc: '折合顶面与底面', lineIds: ['imp-crease-top', 'imp-crease-bottom'].filter((id) => lines.some((l) => l.id === id)) },
    );
    return { dims, lines, faces, foldGroups: foldGroups.filter((g) => g.lineIds.length > 0) };
  }

  // 检测失败：把整张图当作单一正面，保证仍可编辑
  const fallbackW = Math.max(...segs.flatMap((s) => [s.x1, s.x2]));
  const fallbackH = Math.max(...segs.flatMap((s) => [s.y1, s.y2]));
  faces.push({ id: 'front', name: '正面（未自动分面）', main: true, rect: { x: 0, y: 0, w: fallbackW, h: fallbackH }, foldStep: 0, orderLabel: '基准' });
  return { dims: null, lines, faces, foldGroups };
}

/** 在指定 x 范围内、基准线外侧找最近的水平边簇 */
function findFaceEdge(hs: RawSeg[], xa: number, xb: number, baseY: number, above: boolean): number | null {
  const cand = hs
    .filter((s) => {
      const y = (s.y1 + s.y2) / 2;
      const sx0 = Math.min(s.x1, s.x2);
      const sx1 = Math.max(s.x1, s.x2);
      const overlap = Math.min(sx1, xb) - Math.max(sx0, xa);
      return overlap > (xb - xa) * 0.5 && (above ? y < baseY - 6 : y > baseY + 6);
    })
    .map((s) => (s.y1 + s.y2) / 2);
  if (!cand.length) return null;
  return above ? Math.max(...cand) : Math.min(...cand);
}

/** 从多于 5 条竖簇中挑出最符合 [D,W,D,W] 节奏的连续 5 条 */
function pickStripBounds(bounds: number[]): number[] {
  let best = bounds.slice(0, 5);
  let bestScore = -Infinity;
  for (let i = 0; i + 4 < bounds.length; i++) {
    const win = bounds.slice(i, i + 5);
    const w = win.slice(1).map((x, k) => x - win[k]);
    // 期望 w1、w3 为大面且相近，w0、w2 为小面且相近
    const big = (w[1] + w[3]) / 2;
    const small = (w[0] + w[2]) / 2;
    if (small <= 0) continue;
    const score = big / small - (Math.abs(w[1] - w[3]) / big) * 2 - (Math.abs(w[0] - w[2]) / small) * 2;
    if (score > bestScore) {
      bestScore = score;
      best = win;
    }
  }
  return best;
}

function flattenPath(d: string): Array<[number, number]> {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const pts: Array<[number, number]> = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[a-zA-Z]/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'M' || cmd === 'm') {
        const x = num();
        const y = num();
        const rel = cmd === 'm';
        cx = rel ? cx + x : x;
        cy = rel ? cy + y : y;
        sx = cx;
        sy = cy;
        pts.push([cx, cy]);
        cmd = rel ? 'l' : 'L';
      } else if (cmd === 'L' || cmd === 'l') {
        const x = num();
        const y = num();
        cx = cmd === 'l' ? cx + x : x;
        cy = cmd === 'l' ? cy + y : y;
        pts.push([cx, cy]);
      } else if (cmd === 'H' || cmd === 'h') {
        const x = num();
        cx = cmd === 'h' ? cx + x : x;
        pts.push([cx, cy]);
      } else if (cmd === 'V' || cmd === 'v') {
        const y = num();
        cy = cmd === 'v' ? cy + y : y;
        pts.push([cx, cy]);
      } else if (cmd === 'C' || cmd === 'c') {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        const x = num();
        const y = num();
        const rel = cmd === 'c';
        const p0: [number, number] = [cx, cy];
        const c1: [number, number] = [rel ? cx + x1 : x1, rel ? cy + y1 : y1];
        const c2: [number, number] = [rel ? cx + x2 : x2, rel ? cy + y2 : y2];
        const p1: [number, number] = [rel ? cx + x : x, rel ? cy + y : y];
        for (let k = 1; k <= 10; k++) {
          const tt = k / 10;
          const mt = 1 - tt;
          pts.push([
            mt ** 3 * p0[0] + 3 * mt * mt * tt * c1[0] + 3 * mt * tt * tt * c2[0] + tt ** 3 * p1[0],
            mt ** 3 * p0[1] + 3 * mt * mt * tt * c1[1] + 3 * mt * tt * tt * c2[1] + tt ** 3 * p1[1],
          ]);
        }
        cx = p1[0];
        cy = p1[1];
      } else if (cmd === 'Q' || cmd === 'q') {
        const x1 = num();
        const y1 = num();
        const x = num();
        const y = num();
        const rel = cmd === 'q';
        const p0: [number, number] = [cx, cy];
        const c: [number, number] = [rel ? cx + x1 : x1, rel ? cy + y1 : y1];
        const p1: [number, number] = [rel ? cx + x : x, rel ? cy + y : y];
        for (let k = 1; k <= 8; k++) {
          const tt = k / 8;
          const mt = 1 - tt;
          pts.push([mt * mt * p0[0] + 2 * mt * tt * c[0] + tt * tt * p1[0], mt * mt * p0[1] + 2 * mt * tt * c[1] + tt * tt * p1[1]]);
        }
        cx = p1[0];
        cy = p1[1];
      } else if (cmd === 'Z' || cmd === 'z') {
        pts.push([sx, sy]);
        cx = sx;
        cy = sy;
      } else {
        i++;
      }
    } else {
      i++;
    }
  }
  return pts;
}

function num(v: string | null): number {
  const n = parseFloat(v ?? '');
  return Number.isNaN(n) ? 0 : n;
}

function parseLen(v: string | null): number | null {
  if (!v) return null;
  const n = parseFloat(v);
  return Number.isNaN(n) ? null : n;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
