// 项目数据模型：示例匝道生成、控制点导入、标线几何派生、规范校验、接缝分析
import {
  P, dist, createAlignment, sampleLine, sampleArc, sampleClothoid,
  lanePolyline, offsetPointAt, pointAtStation, fmtRange, clamp,
  catmullRom, normalVec, angleOf, D2R, nearestStation
} from './geo.js';

let _seq = 0;
export const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${(_seq++).toString(36)}`;

export const LAYER_META = {
  lane: { key: 'lane', label: '车道线', color: '#ffffff' },
  guide: { key: 'guide', label: '导流线', color: '#ffffff' },
  arrow: { key: 'arrow', label: '导向箭头', color: '#ffffff' }
};

export const DEFAULT_SPEC = {
  laneWidthMin: 0.12,      // 车道线宽下限 m（常用 15cm）
  laneWidthMax: 0.20,      // 车道线宽上限 m
  dashLenMin: 1.5,         // 虚线线段长限值 m
  dashLenMax: 6.0,
  gapLenMin: 3.0,          // 虚线间隔限值 m
  gapLenMax: 9.0,
  hatchWidthMin: 0.10,
  hatchWidthMax: 0.25,
  hatchSpacingMin: 0.25,   // 斜纹间距限值 m
  hatchSpacingMax: 0.80,
  hatchAngleMin: 30,       // 斜纹倾角限值 °
  hatchAngleMax: 60,
  arrowLengthMin: 3.0,     // 箭头长度限值 m
  arrowLengthMax: 9.0,
  arrowWidthMin: 0.12,     // 箭头杆宽限值 m
  arrowWidthMax: 0.30,
  laneSpacingMin: 3.0       // 相邻车道线（车道宽度）下限 m
};

export const ROAD_HALF = 4.2; // 路缘（路面边缘）半宽 m

/* ================= 示例匝道 ================= */

function buildDemoAlignment() {
  // 走向：入口直行(向上) → 缓和曲线 → 圆曲线(右转约60°) → 缓和曲线 → 出口直行(向右)
  const A = P(150, 780);
  const B = P(150, 660);                 // ZH 直缓点，直线长 120
  const R = 120;
  const Ls = 70;                          // 缓和曲线长
  const th0 = -Math.PI / 2;              // 入口切线朝 -y（屏幕上方）
  const sp1 = sampleLine(A, B, 1.0);
  const thZH = th0;
  const sp2 = sampleClothoid(B, thZH, 0, 1 / R, Ls, 0.5); // ZH→HY
  const HY = sp2[sp2.length - 1];
  const sweep = 1.05;                     // 圆曲线转角 ≈60.16°
  const thHY = thZH + ((0 + 1 / R) / 2) * Ls;
  const sp3 = sampleArc(HY, thHY, R, +1, sweep, 1.0);    // HY→YH
  const YH = sp3[sp3.length - 1];
  const thYH = thHY + sweep;
  const sp4 = sampleClothoid(YH, thYH, 1 / R, 0, Ls, 0.5); // YH→HZ
  const HZ = sp4[sp4.length - 1];
  const thHZ = thYH + ((1 / R + 0) / 2) * Ls;
  const exitLen = 110;
  const E = P(HZ.x + Math.cos(thHZ) * exitLen, HZ.y + Math.sin(thHZ) * exitLen);
  const sp5 = sampleLine(HZ, E, 1.0);

  const al = createAlignment([
    { id: 'seg-entry', name: '入口直线段', kind: 'straight', points: sp1 },
    { id: 'seg-zh-hy', name: '第一缓和曲线 ZH–HY', kind: 'transition', points: sp2 },
    { id: 'seg-circle', name: '圆曲线段 HY–YH', kind: 'circle', points: sp3 },
    { id: 'seg-yh-hz', name: '第二缓和曲线 YH–HZ', kind: 'transition', points: sp4 },
    { id: 'seg-exit', name: '出口直线段', kind: 'straight', points: sp5 }
  ]);

  const controlPoints = [
    { x: A.x, y: A.y, name: '起点 BP' },
    { x: B.x, y: B.y, name: '直缓 ZH' },
    { x: HY.x, y: HY.y, name: '缓圆 HY' },
    { x: YH.x, y: YH.y, name: '圆缓 YH' },
    { x: HZ.x, y: HZ.y, name: '缓直 HZ' },
    { x: E.x, y: E.y, name: '终点 EP' }
  ];
  return { al, controlPoints };
}

function offPt(al, s, off) {
  const q = offsetPointAt(al, s, off);
  return { x: q.x, y: q.y };
}

export function createDemoProject() {
  const { al, controlPoints } = buildDemoAlignment();
  const T = al.total;

  // 路缘线（导入的路缘控制点按曲线等距生成的密集线）
  const curbLeft = lanePolyline(al, 0, T, -ROAD_HALF, 2);
  const curbRight = lanePolyline(al, 0, T, ROAD_HALF, 2);

  // ---- 车道线：每条逻辑线(chain)按桩号段逐段排布 ----
  const laneMarks = [];
  const chains = [
    { chainId: 'edge-L', label: '左侧车行道边缘线', offset: -3.5, type: 'solid', width: 0.15 },
    { chainId: 'divider', label: '车道分界线', offset: 0, type: 'dashed', width: 0.15, dashLen: 2.0, gapLen: 4.0 },
    { chainId: 'edge-R', label: '右侧车行道边缘线', offset: 3.5, type: 'solid', width: 0.15 }
  ];
  al.segments.forEach((seg, si) => {
    chains.forEach((c) => {
      const m = {
        id: `lane-${seg.id}-${c.chainId}`,
        kind: 'lane',
        layer: 'lane',
        chainId: c.chainId,
        chainLabel: c.label,
        segmentId: seg.id,
        segmentName: seg.name,
        name: `${c.label}·${seg.name}`,
        s0: +(seg.s0 + (si === 0 ? 0 : 0)).toFixed(2),
        s1: +seg.s1.toFixed(2),
        offset: c.offset,
        lineType: c.type,
        width: c.width,
        dashLen: c.dashLen || 2.0,
        gapLen: c.gapLen || 4.0,
        color: '#f8fafc',
        dx: 0, dy: 0
      };
      // 预置两处规范超限，便于演示实时描红与侧栏列表
      if (seg.id === 'seg-zh-hy' && c.chainId === 'edge-R') m.width = 0.09;          // 线宽不足
      if (seg.id === 'seg-circle' && c.chainId === 'divider') m.gapLen = 1.4;        // 虚线间隔过小
      laneMarks.push(m);
    });
  });

  // 预置圆曲线段整体微小平移错位：用于演示接缝叠看(功能6)与相邻接头自动补顺(功能7)
  for (const m of laneMarks) {
    if (m.segmentId === 'seg-circle') { m.dx = 0.9; m.dy = 0.35; }
  }

  // ---- 导流线（渠化区域 + 斜纹参数） ----
  const hatchAreas = [
    {
      id: 'hatch-gore-entry', kind: 'hatch', layer: 'guide',
      name: '入口分流渠化区 Q1',
      boundary: [offPt(al, 30, -ROAD_HALF), offPt(al, 120, -ROAD_HALF), offPt(al, 152, -9.6), offPt(al, 92, -9.6)],
      angle: 45, spacing: 0.40, lineWidth: 0.15, color: '#f8fafc', dx: 0, dy: 0
    },
    {
      id: 'hatch-inner-circle', kind: 'hatch', layer: 'guide',
      name: '圆曲线内侧渠化区 Q2',
      boundary: [offPt(al, 208, ROAD_HALF), offPt(al, 302, ROAD_HALF), offPt(al, 302, 9.2), offPt(al, 208, 9.2)],
      angle: 45, spacing: 1.10, lineWidth: 0.15, color: '#f8fafc', dx: 0, dy: 0 // 间距超限
    },
    {
      id: 'hatch-exit-gore', kind: 'hatch', layer: 'guide',
      name: '出口合流渠化区 Q3',
      boundary: [offPt(al, 330, -ROAD_HALF), offPt(al, 420, -ROAD_HALF), offPt(al, 452, -8.6), offPt(al, 362, -8.6)],
      angle: 70, spacing: 0.40, lineWidth: 0.15, color: '#f8fafc', dx: 0, dy: 0   // 倾角超限
    }
  ];

  // ---- 导向箭头（按桩号落在车道中心，方向取切线） ----
  const arrowDefs = [
    { s: 60, offset: -1.75 }, { s: 150, offset: 1.75 }, { s: 250, offset: -1.75 },
    { s: 288, offset: 1.75 }, { s: 352, offset: -1.75 }, { s: 432, offset: 1.75 }
  ];
  const arrows = arrowDefs.map((d, i) => ({
    id: `arrow-${i + 1}`, kind: 'arrow', layer: 'arrow',
    name: `导向箭头 A${i + 1}`,
    s: d.s, offset: d.offset, length: 4.6, width: 0.18,
    color: '#f8fafc',
    dx: (d.s >= 190 && d.s <= 316) ? 0.9 : 0, dy: (d.s >= 190 && d.s <= 316) ? 0.35 : 0
  }));

  return {
    name: '示例匝道 R1（右转匝道）',
    source: 'demo',
    unit: 'm',
    alignment: al,
    controlPoints,
    curbLeft, curbRight,
    spec: { ...DEFAULT_SPEC },
    laneMarks, hatchAreas, arrows
  };
}

/* ================= 控制点导入 ================= */

// 由控制点折线构造带桩号段的 Alignment：相邻控制点之间为一个桩号段
export function alignmentFromControlPoints(ctrl, samplesPerSpan = 16) {
  const pts = ctrl.map((p) => ({ x: p.x ?? p[0], y: p.y ?? p[1] }));
  const dense = catmullRom(pts, samplesPerSpan);
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + dist(dense[i - 1], dense[i]));
  const segments = [];
  const sps = samplesPerSpan;
  for (let i = 0; i < pts.length - 1; i++) {
    const i0 = i * sps;
    const i1 = i === pts.length - 2 ? dense.length - 1 : (i + 1) * sps;
    segments.push({
      id: `seg-imp-${i + 1}`,
      name: `控制点段 ${i + 1}（P${i + 1}→P${i + 2}）`,
      kind: 'import',
      s0: cum[i0], s1: cum[i1], i0, i1
    });
  }
  return { points: dense, cum, segments, total: cum[cum.length - 1] };
}

export function projectFromImport(json) {
  const ctrl = (json.controlPoints || json.points || json.centerline || []).map((p) =>
    Array.isArray(p) ? { x: p[0], y: p[1] } : { x: p.x, y: p.y });
  if (ctrl.length < 2) throw new Error('控制点至少需要 2 个点');
  const al = alignmentFromControlPoints(ctrl);
  const T = al.total;
  const curbLeft = json.curbs?.left
    ? json.curbs.left.map((p) => ({ x: p[0] ?? p.x, y: p[1] ?? p.y }))
    : lanePolyline(al, 0, T, -ROAD_HALF, 2);
  const curbRight = json.curbs?.right
    ? json.curbs.right.map((p) => ({ x: p[0] ?? p.x, y: p[1] ?? p.y }))
    : lanePolyline(al, 0, T, ROAD_HALF, 2);

  const spec = { ...DEFAULT_SPEC, ...(json.spec || {}) };
  const laneMarks = [];
  const chains = [
    { chainId: 'edge-L', label: '左侧车行道边缘线', offset: -3.5, type: 'solid', width: 0.15 },
    { chainId: 'divider', label: '车道分界线', offset: 0, type: 'dashed', width: 0.15, dashLen: 2.0, gapLen: 4.0 },
    { chainId: 'edge-R', label: '右侧车行道边缘线', offset: 3.5, type: 'solid', width: 0.15 }
  ];
  al.segments.forEach((seg) => {
    chains.forEach((c) => {
      laneMarks.push({
        id: uid('lane'), kind: 'lane', layer: 'lane',
        chainId: c.chainId, chainLabel: c.label,
        segmentId: seg.id, segmentName: seg.name,
        name: `${c.label}·${seg.name}`,
        s0: +seg.s0.toFixed(2), s1: +seg.s1.toFixed(2),
        offset: c.offset, lineType: c.type, width: c.width,
        dashLen: c.dashLen || 2, gapLen: c.gapLen || 4,
        color: '#f8fafc', dx: 0, dy: 0
      });
    });
  });
  const arrows = al.segments.map((seg, i) => ({
    id: uid('arrow'), kind: 'arrow', layer: 'arrow',
    name: `导向箭头 A${i + 1}`,
    s: +((seg.s0 + seg.s1) / 2).toFixed(2),
    offset: i % 2 === 0 ? -1.75 : 1.75,
    length: 4.6, width: 0.18, color: '#f8fafc', dx: 0, dy: 0
  }));
  return {
    name: json.name || '导入匝道工程',
    source: 'import',
    unit: 'm',
    alignment: al,
    controlPoints: ctrl,
    curbLeft, curbRight,
    spec, laneMarks, hatchAreas: [], arrows
  };
}

/* ================= 几何派生 ================= */

export function markShift(m) { return { x: m.dx || 0, y: m.dy || 0 }; }

export function laneGeometry(p, m, step = 1) {
  return lanePolyline(p.alignment, m.s0, m.s1, m.offset, step, markShift(m));
}

// 箭头世界坐标多边形（7 点箭头轮廓，沿切线旋转）
export function arrowPolygon(p, a) {
  const al = p.alignment;
  const base = offsetPointAt(al, a.s, a.offset);
  const c = { x: base.x + (a.dx || 0), y: base.y + (a.dy || 0) };
  const theta = base.angle;
  const L = a.length, w = a.width;
  const hw = w / 2;
  const hl = L * 0.34;
  const hh = w * 2.7;
  const local = [
    [-L / 2, -hw], [L / 2 - hl, -hw], [L / 2 - hl, -hh],
    [L / 2, 0],
    [L / 2 - hl, hh], [L / 2 - hl, hw], [-L / 2, hw]
  ];
  const cs = Math.cos(theta), sn = Math.sin(theta);
  return local.map(([lx, ly]) => ({
    x: c.x + lx * cs - ly * sn,
    y: c.y + lx * sn + ly * cs
  }));
}

// 导流区边界（含整体平移）
export function hatchBoundary(h) {
  const sh = markShift(h);
  return h.boundary.map((q) => ({ x: (q.x ?? q[0]) + sh.x, y: (q.y ?? q[1]) + sh.y }));
}

// 工程整体世界包围盒
export function projectBounds(p) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const eat = (q) => { if (!q) return; minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y); };
  p.alignment.points.forEach(eat);
  p.curbLeft.forEach(eat); p.curbRight.forEach(eat);
  p.hatchAreas.forEach((h) => h.boundary.forEach(eat));
  p.laneMarks.forEach((m) => laneGeometry(p, m, 4).forEach(eat));
  p.arrows.forEach((a) => arrowPolygon(p, a).forEach(eat));
  if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const pad = 18;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/* ================= 规范校验（实时） ================= */

export function checkProject(p) {
  const v = [];
  const sp = p.spec;
  const push = (o) => v.push({ id: uid('v'), level: 'error', ...o });

  for (const m of p.laneMarks) {
    const range = fmtRange(m.s0, m.s1);
    if (m.width < sp.laneWidthMin - 1e-9) {
      push({ markId: m.id, layer: 'lane', code: 'lane-width-low',
        message: `线宽 ${m.width.toFixed(2)}m 小于规范下限 ${sp.laneWidthMin.toFixed(2)}m`, stationText: range, s0: m.s0, s1: m.s1 });
    } else if (m.width > sp.laneWidthMax + 1e-9) {
      push({ markId: m.id, layer: 'lane', code: 'lane-width-high',
        message: `线宽 ${m.width.toFixed(2)}m 大于规范上限 ${sp.laneWidthMax.toFixed(2)}m`, stationText: range, s0: m.s0, s1: m.s1 });
    }
    if (m.lineType === 'dashed') {
      if (m.dashLen < sp.dashLenMin - 1e-9 || m.dashLen > sp.dashLenMax + 1e-9) {
        push({ markId: m.id, layer: 'lane', code: 'dash-len',
          message: `虚线线段长 ${m.dashLen.toFixed(2)}m 超出限值 [${sp.dashLenMin}, ${sp.dashLenMax}]m`, stationText: range, s0: m.s0, s1: m.s1 });
      }
      if (m.gapLen < sp.gapLenMin - 1e-9 || m.gapLen > sp.gapLenMax + 1e-9) {
        push({ markId: m.id, layer: 'lane', code: 'dash-gap',
          message: `虚线间隔 ${m.gapLen.toFixed(2)}m 超出限值 [${sp.gapLenMin}, ${sp.gapLenMax}]m`, stationText: range, s0: m.s0, s1: m.s1 });
      }
    }
  }

  // 相邻车道线横向间距（车道宽度），按桩号段检查
  for (const seg of p.alignment.segments) {
    const covering = p.laneMarks.filter((m) => m.segmentId === seg.id ||
      (m.s0 <= seg.s0 + 0.5 && m.s1 >= seg.s1 - 0.5));
    const offs = [...new Set(covering.map((m) => +m.offset.toFixed(3)))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < offs.length; i++) {
      const d = offs[i + 1] - offs[i];
      if (d < sp.laneSpacingMin - 1e-9) {
        const lower = covering.find((m) => Math.abs(m.offset - offs[i]) < 1e-6);
        push({ markId: lower ? lower.id : null, layer: 'lane', code: 'lane-spacing',
          level: 'error',
          message: `车道线间距 ${d.toFixed(2)}m 小于车道宽度下限 ${sp.laneSpacingMin.toFixed(2)}m（偏移 ${offs[i].toFixed(2)} / ${offs[i + 1].toFixed(2)}）`,
          stationText: fmtRange(seg.s0, seg.s1), s0: seg.s0, s1: seg.s1,
          offA: offs[i], offB: offs[i + 1] });
      }
    }
  }

  for (const h of p.hatchAreas) {
    const hs = h.boundary.map((q) => nearestStation(p.alignment, { x: q.x ?? q[0], y: q.y ?? q[1] }));
    const s0 = Math.min(...hs.map((x) => x.s)), s1 = Math.max(...hs.map((x) => x.s));
    const range = fmtRange(s0, s1);
    if (h.spacing < sp.hatchSpacingMin - 1e-9 || h.spacing > sp.hatchSpacingMax + 1e-9) {
      push({ markId: h.id, layer: 'guide', code: 'hatch-spacing',
        message: `斜纹间距 ${h.spacing.toFixed(2)}m 超出限值 [${sp.hatchSpacingMin}, ${sp.hatchSpacingMax}]m`, stationText: range, s0, s1 });
    }
    if (h.angle < sp.hatchAngleMin - 1e-9 || h.angle > sp.hatchAngleMax + 1e-9) {
      push({ markId: h.id, layer: 'guide', code: 'hatch-angle', level: 'warn',
        message: `斜纹倾角 ${h.angle.toFixed(0)}° 超出推荐范围 [${sp.hatchAngleMin}°, ${sp.hatchAngleMax}°]`, stationText: range, s0, s1 });
    }
    if (h.lineWidth < sp.hatchWidthMin - 1e-9 || h.lineWidth > sp.hatchWidthMax + 1e-9) {
      push({ markId: h.id, layer: 'guide', code: 'hatch-width',
        message: `导流线宽 ${h.lineWidth.toFixed(2)}m 超出限值 [${sp.hatchWidthMin}, ${sp.hatchWidthMax}]m`, stationText: range, s0, s1 });
    }
  }

  for (const a of p.arrows) {
    const range = fmtRange(a.s, a.s) + ' 附近';
    if (a.length < sp.arrowLengthMin - 1e-9 || a.length > sp.arrowLengthMax + 1e-9) {
      push({ markId: a.id, layer: 'arrow', code: 'arrow-length',
        message: `箭头长度 ${a.length.toFixed(2)}m 超出限值 [${sp.arrowLengthMin}, ${sp.arrowLengthMax}]m`, stationText: range, s0: a.s - 2, s1: a.s + 2 });
    }
    if (a.width < sp.arrowWidthMin - 1e-9 || a.width > sp.arrowWidthMax + 1e-9) {
      push({ markId: a.id, layer: 'arrow', code: 'arrow-width',
        message: `箭头杆宽 ${a.width.toFixed(2)}m 超出限值 [${sp.arrowWidthMin}, ${sp.arrowWidthMax}]m`, stationText: range, s0: a.s - 2, s1: a.s + 2 });
    }
  }
  return v;
}

export function violationMap(violations) {
  const map = new Map();
  for (const v of violations) {
    if (!v.markId) continue;
    if (!map.has(v.markId)) map.set(v.markId, []);
    map.get(v.markId).push(v);
  }
  return map;
}

export function markStatus(markId, vmap) {
  const list = vmap.get(markId);
  if (!list || !list.length) return 'ok';
  return list.some((v) => v.level === 'error') ? 'error' : 'warn';
}

/* ================= 接缝对照分析（feature 6） ================= */

export function seamReport(p) {
  const al = p.alignment;
  const rows = [];
  for (let j = 1; j < al.segments.length; j++) {
    const prev = al.segments[j - 1];
    const cur = al.segments[j];
    const sJ = cur.s0;
    const prevMarks = p.laneMarks.filter((m) => m.segmentId === prev.id);
    const curMarks = p.laneMarks.filter((m) => m.segmentId === cur.id);
    const chainIds = [...new Set(curMarks.map((m) => m.chainId))];
    for (const cid of chainIds) {
      const a = prevMarks.find((m) => m.chainId === cid);
      const b = curMarks.find((m) => m.chainId === cid);
      if (!a || !b) continue;
      const ga = laneGeometry(p, a, 0.5);
      const gb = laneGeometry(p, b, 0.5);
      const pa = ga[ga.length - 1]; // 上段终点（接缝处）
      const pb = gb[0];             // 下段起点（接缝处）
      const delta = dist(pa, pb);
      rows.push({
        junctionSegId: cur.id,
        junctionName: `${prev.name} → ${cur.name}`,
        station: sJ,
        chainId: cid,
        chainLabel: b.chainLabel,
        ax: pa.x, ay: pa.y, bx: pb.x, by: pb.y,
        dx: pb.x - pa.x, dy: pb.y - pa.y,
        delta,
        wPrev: a.width, wCur: b.width,
        widthDiff: Math.abs(a.width - b.width)
      });
    }
  }
  return rows;
}

// 链（同一逻辑车道线）相邻段接头，供画布自动补顺
export function chainJoints(p) {
  const chains = new Map();
  for (const m of p.laneMarks) {
    if (!chains.has(m.chainId)) chains.set(m.chainId, []);
    chains.get(m.chainId).push(m);
  }
  const joints = [];
  for (const [chainId, marks] of chains) {
    marks.sort((a, b) => a.s0 - b.s0);
    for (let i = 0; i + 1 < marks.length; i++) {
      const a = marks[i], b = marks[i + 1];
      const ga = laneGeometry(p, a, 0.6);
      const gb = laneGeometry(p, b, 0.6);
      const pA = ga[ga.length - 1];
      const pB = gb[0];
      const dirA = { x: ga[ga.length - 1].x - ga[ga.length - 2].x, y: ga[ga.length - 1].y - ga[ga.length - 2].y };
      const dirB = { x: gb[1].x - gb[0].x, y: gb[1].y - gb[0].y };
      joints.push({
        chainId, chainLabel: a.chainLabel,
        pA: { x: pA.x, y: pA.y }, pB: { x: pB.x, y: pB.y },
        dirA, dirB, wA: a.width, wB: b.width,
        gap: dist(pA, pB),
        widthDiff: Math.abs(a.width - b.width)
      });
    }
  }
  return joints;
}

export { clamp, angleOf, normalVec, D2R };
