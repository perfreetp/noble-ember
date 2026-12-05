// 标线布置图 SVG 导出（feature 9）：按里程出图，标注线宽、间距、箭头位置，
// 附带图例、规范限值与超限桩号清单。
import {
  projectBounds, laneGeometry, arrowPolygon, hatchBoundary, markStatus, violationMap
} from './model.js';
import { hatchSegments, fmtStation, fmtRange, polygonBounds, offsetPointAt } from './geo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function download(filename, content, mime = 'image/svg+xml') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 400);
}

export function downloadSvg(p, violations, opts = {}) {
  const svg = buildLayoutSvg(p, violations, opts);
  const segTag = opts.segmentOnly && opts.segmentId ? `_${opts.segmentId}` : '_全段';
  download(`匝道标线布置图${segTag}.svg`, svg, 'image/svg+xml');
}

export function buildLayoutSvg(p, violations, opts = {}) {
  const K = 6;                 // 导出像素 / 米
  const M = 64;                // 图面边距 px
  const PANEL_W = 470;         // 右侧信息栏
  const TITLE_H = 132;         // 底部标题栏
  const vmap = violationMap(violations);

  // 计算取景范围
  let b;
  if (opts.segmentOnly && opts.segmentId) {
    const seg = p.alignment.segments.find((s) => s.id === opts.segmentId);
    if (seg) {
      const pts = p.alignment.points.slice(seg.i0, seg.i1 + 1);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      pts.forEach((q) => { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y); });
      b = { minX: minX - 22, minY: minY - 22, maxX: maxX + 22, maxY: maxY + 22 };
    } else b = projectBounds(p);
  } else {
    b = projectBounds(p);
  }
  const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
  const W = Math.ceil(M * 2 + bw * K + PANEL_W);
  const H = Math.ceil(M * 2 + bh * K + TITLE_H);
  const X = (x) => M + (x - b.minX) * K;
  const Y = (y) => M + (y - b.minY) * K;
  const S = (wM) => Math.max(0.6, wM * K); // 线宽（米 -> px，保底下限）

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Microsoft YaHei, PingFang SC, Segoe UI, sans-serif">`);
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  // 定义箭头标记不需要（直接画多边形）；定义斜线图案备选——直接画线

  /* ---------- 世界图面裁剪 ---------- */
  out.push(`<g clip-path="url(#clipWorld)">`);
  out.push(`<defs><clipPath id="clipWorld"><rect x="${M}" y="${M}" width="${bw * K}" height="${bh * K}"/></clipPath></defs>`);

  // 网格 10m
  const grid = [];
  for (let gx = Math.floor(b.minX / 10) * 10; gx <= b.maxX; gx += 10) {
    grid.push(`<line x1="${X(gx)}" y1="${Y(b.minY)}" x2="${X(gx)}" y2="${Y(b.maxY)}" stroke="#eef2f7" stroke-width="1"/>`);
  }
  for (let gy = Math.floor(b.minY / 10) * 10; gy <= b.maxY; gy += 10) {
    grid.push(`<line x1="${X(b.minX)}" y1="${Y(gy)}" x2="${X(b.maxX)}" y2="${Y(gy)}" stroke="#eef2f7" stroke-width="1"/>`);
  }
  out.push(grid.join(''));

  // 路面铺装带（左右路缘围成）
  const left = p.curbLeft.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`);
  const right = p.curbRight.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).reverse();
  out.push(`<polygon points="${[...left, ...right].join(' ')}" fill="#39414f" stroke="#222831" stroke-width="2"/>`);
  // 路缘线
  out.push(`<polyline points="${p.curbLeft.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#c7cedb" stroke-width="${S(0.16)}"/>`);
  out.push(`<polyline points="${p.curbRight.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#c7cedb" stroke-width="${S(0.16)}"/>`);

  // 中心线（琥珀色点划）
  out.push(`<polyline points="${p.alignment.points.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#f59e0b" stroke-width="${S(0.12)}" stroke-dasharray="${1.4 * K} ${1.2 * K}" opacity="0.9"/>`);

  // 桩号刻度与里程标注（每 25m 刻度，每 50m 注记）
  const tickMarks = [];
  for (let s = 0; s <= p.alignment.total + 0.1; s += 25) {
    const q = offsetPointAt(p.alignment, s, 0);
    const n = { x: -Math.sin(q.angle), y: Math.cos(q.angle) };
    const t1 = { x: q.x + n.x * 0.9, y: q.y + n.y * 0.9 };
    const t2 = { x: q.x - n.x * 0.9, y: q.y - n.y * 0.9 };
    tickMarks.push(`<line x1="${X(t1.x)}" y1="${Y(t1.y)}" x2="${X(t2.x)}" y2="${Y(t2.y)}" stroke="#fbbf24" stroke-width="1.4"/>`);
    if (Math.round(s / 50) * 50 === s) {
      const lq = offsetPointAt(p.alignment, s, -6.4);
      tickMarks.push(`<text x="${X(lq.x)}" y="${Y(lq.y)}" font-size="12" fill="#475569" text-anchor="middle" style="paint-order:stroke;stroke:#ffffff;stroke-width:3px">${esc(fmtStation(s))}</text>`);
    }
  }
  out.push(tickMarks.join(''));

  // 桩号段分界 + 段名
  p.alignment.segments.forEach((seg) => {
    const q = offsetPointAt(p.alignment, seg.s0, 0);
    const n = { x: -Math.sin(q.angle), y: Math.cos(q.angle) };
    out.push(`<line x1="${X(q.x + n.x * 4.6)}" y1="${Y(q.y + n.y * 4.6)}" x2="${X(q.x - n.x * 4.6)}" y2="${Y(q.y - n.y * 4.6)}" stroke="#38bdf8" stroke-width="2"/>`);
    const mid = (seg.s0 + seg.s1) / 2;
    const mq = offsetPointAt(p.alignment, mid, 6.6);
    let rot = q.angle * 180 / Math.PI;
    if (rot > 90) rot -= 180; if (rot < -90) rot += 180;
    out.push(`<text x="${X(mq.x)}" y="${Y(mq.y)}" font-size="13" font-weight="700" fill="#0f172a" text-anchor="middle" transform="rotate(${rot.toFixed(1)} ${X(mq.x)} ${Y(mq.y)})" style="paint-order:stroke;stroke:#f4f6f9;stroke-width:4px">${esc(seg.name)}<tspan font-size="11" font-weight="400"> ${esc(fmtRange(seg.s0, seg.s1))}</tspan></text>`);
  });

  /* ---------- 车道线 + 标注 ---------- */
  const pills = [];
  for (const m of p.laneMarks) {
    if (opts.segmentOnly && opts.segmentId && m.segmentId !== opts.segmentId) continue;
    const geom = laneGeometry(p, m, 1.2);
    const pts = geom.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ');
    const st = markStatus(m.id, vmap);
    const col = st === 'error' ? '#ff3b30' : st === 'warn' ? '#f59e0b' : m.color;
    if (st !== 'ok') {
      out.push(`<polyline points="${pts}" fill="none" stroke="#ff3b30" stroke-width="${S(m.width + 0.22)}" opacity="0.35" stroke-linecap="round"/>`);
    }
    const dash = m.lineType === 'dashed' ? ` stroke-dasharray="${m.dashLen * K} ${m.gapLen * K}"` : '';
    out.push(`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${S(m.width)}" stroke-linecap="butt"${dash}/>`);

    // 标注：线宽 / 虚实规格
    const mid = geom[Math.floor(geom.length / 2)];
    const prev = geom[Math.max(0, Math.floor(geom.length / 2) - 1)];
    const ang = Math.atan2(mid.y - prev.y, mid.x - prev.x);
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    const lx = mid.x + nx * 1.5, ly = mid.y + ny * 1.5;
    const label = m.lineType === 'dashed'
      ? `线宽${m.width.toFixed(2)} 虚${m.dashLen.toFixed(1)}/${m.gapLen.toFixed(1)}`
      : `线宽${m.width.toFixed(2)}`;
    pills.push(pill(X(lx), Y(ly), label, st === 'ok' ? '#0f172a' : '#b91c1c', st === 'ok' ? '#ffffff' : '#fee2e2', 11));
  }

  /* ---------- 导流线 ---------- */
  for (const h of p.hatchAreas) {
    const bnd = hatchBoundary(h);
    const segs = hatchSegments(bnd, h.angle, h.spacing);
    const st = markStatus(h.id, vmap);
    const col = st === 'error' ? '#ff3b30' : st === 'warn' ? '#f59e0b' : h.color;
    const hp = segs.map((s) => `<line x1="${X(s.x1)}" y1="${Y(s.y1)}" x2="${X(s.x2)}" y2="${Y(s.y2)}" stroke="${col}" stroke-width="${S(h.lineWidth)}"/>`).join('');
    out.push(hp);
    out.push(`<polygon points="${bnd.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ')}" fill="none" stroke="${st === 'ok' ? '#94a3b8' : col}" stroke-width="1.6" stroke-dasharray="6 4"/>`);
    const cb = polygonBounds(bnd);
    pills.push(pill(X(cb.cx), Y(cb.cy),
      `${esc(h.name)} α=${h.angle}° 间距${h.spacing.toFixed(2)} 宽${h.lineWidth.toFixed(2)}`,
      st === 'ok' ? '#0f172a' : '#b91c1c', st === 'ok' ? '#ffffff' : '#fee2e2', 12));
  }

  /* ---------- 箭头 + 位置标注 ---------- */
  for (const a of p.arrows) {
    if (opts.segmentOnly && opts.segmentId) {
      const seg = p.alignment.segments.find((s) => s.id === opts.segmentId);
      if (seg && (a.s < seg.s0 - 6 || a.s > seg.s1 + 6)) continue;
    }
    const poly = arrowPolygon(p, a);
    const st = markStatus(a.id, vmap);
    const col = st === 'error' ? '#ff3b30' : st === 'warn' ? '#f59e0b' : a.color;
    out.push(`<polygon points="${poly.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ')}" fill="${col}" stroke="#0b0f16" stroke-width="0.8"/>`);
    const base = offsetPointAt(p.alignment, a.s, a.offset);
    const n = { x: -Math.sin(base.angle), y: Math.cos(base.angle) };
    const lx = base.x + n.x * (a.length / 2 + 1.6) + (a.dx || 0);
    const ly = base.y + n.y * (a.length / 2 + 1.6) + (a.dy || 0);
    pills.push(pill(X(lx), Y(ly), `箭头 ${fmtStation(a.s)} 横偏${a.offset >= 0 ? '+' : ''}${a.offset.toFixed(2)}`, '#0f172a', '#ffffff', 11));
  }

  out.push(pills.join(''));
  out.push(`</g>`); // clip

  /* ---------- 图框 / 标题栏 ---------- */
  const panelX = M + bw * K + M * 0.6;
  out.push(`<rect x="${M - 10}" y="${M - 10}" width="${bw * K + 20}" height="${bh * K + 20}" fill="none" stroke="#1f2937" stroke-width="2"/>`);

  // 右侧信息栏
  const px = panelX + 10, py = M - 10, pw = PANEL_W - 30;
  out.push(`<rect x="${px}" y="${py}" width="${pw}" height="${bh * K + 20}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5" rx="6"/>`);
  let yy = py + 34;
  out.push(`<text x="${px + 18}" y="${yy}" font-size="22" font-weight="800" fill="#0f172a">立交匝道标线布置图</text>`);
  yy += 30;
  out.push(`<text x="${px + 18}" y="${yy}" font-size="14" fill="#475569">${esc(p.name)}${opts.segmentOnly && opts.segmentId ? '（分段出图）' : '（全线）'}</text>`);
  yy += 26;
  out.push(sectionTitle(px + 18, yy, '图例')); yy += 14;
  const legend = [
    ['solid', '车行道边缘线 / 实线'],
    ['dash', '车道分界线（虚线）'],
    ['hatch', '导流线斜纹'],
    ['arrow', '导向箭头（切线方向）'],
    ['red', '超出规范限值（描红）']
  ];
  for (const [kind, label] of legend) {
    out.push(legendSwatch(px + 22, yy + 6, kind));
    out.push(`<text x="${px + 52}" y="${yy + 10}" font-size="13" fill="#1f2937">${esc(label)}</text>`);
    yy += 26;
  }
  yy += 8;
  out.push(sectionTitle(px + 18, yy, '主要规范限值')); yy += 14;
  const sp = p.spec;
  const specRows = [
    `标线宽度  ${sp.laneWidthMin.toFixed(2)} ~ ${sp.laneWidthMax.toFixed(2)} m`,
    `虚线线段  ${sp.dashLenMin.toFixed(1)} ~ ${sp.dashLenMax.toFixed(1)} m`,
    `虚线间隔  ${sp.gapLenMin.toFixed(1)} ~ ${sp.gapLenMax.toFixed(1)} m`,
    `斜纹间距  ${sp.hatchSpacingMin.toFixed(2)} ~ ${sp.hatchSpacingMax.toFixed(2)} m`,
    `斜纹倾角  ${sp.hatchAngleMin}° ~ ${sp.hatchAngleMax}°`,
    `箭头长度  ${sp.arrowLengthMin.toFixed(1)} ~ ${sp.arrowLengthMax.toFixed(1)} m`,
    `车道宽度  ≥ ${sp.laneSpacingMin.toFixed(2)} m`
  ];
  for (const r of specRows) {
    out.push(`<text x="${px + 22}" y="${yy + 10}" font-size="12.5" fill="#334155" font-family="Consolas, monospace">${esc(r)}</text>`);
    yy += 22;
  }
  yy += 10;
  out.push(sectionTitle(px + 18, yy, `超限清单（${violations.length} 项）`)); yy += 16;
  if (violations.length === 0) {
    out.push(`<text x="${px + 22}" y="${yy + 10}" font-size="13" fill="#15803d">✓ 全部标线满足规范限值</text>`);
  } else {
    violations.slice(0, 14).forEach((v) => {
      const col = v.level === 'error' ? '#dc2626' : '#d97706';
      const msg = `${v.stationText}  ${v.message}`;
      out.push(`<circle cx="${px + 26}" cy="${yy + 6}" r="4" fill="${col}"/>`);
      out.push(`<text x="${px + 38}" y="${yy + 10}" font-size="11.5" fill="#7f1d1d">${esc(wrapText(msg, 30)[0] || msg)}</text>`);
      const lines = wrapText(msg, 30);
      if (lines[1]) out.push(`<text x="${px + 38}" y="${yy + 25}" font-size="11.5" fill="#7f1d1d">${esc(lines[1])}</text>`);
      yy += lines.length > 1 ? 40 : 26;
    });
  }

  // 底部标题栏
  const ty = M + bh * K + M * 0.35 + 10;
  out.push(`<rect x="${M - 10}" y="${ty}" width="${W - 2 * (M - 10)}" height="${TITLE_H - 30}" fill="#0f172a" rx="6"/>`);
  out.push(`<text x="${M + 10}" y="${ty + 40}" font-size="20" font-weight="800" fill="#ffffff">立交匝道标线布置图</text>`);
  out.push(`<text x="${M + 10}" y="${ty + 70}" font-size="13" fill="#cbd5e1">工程：${esc(p.name)}　｜　桩号范围：${esc(fmtRange(0, p.alignment.total))}　｜　单位：m　｜　导出时间：${new Date().toLocaleString('zh-CN')}</text>`);
  out.push(`<text x="${M + 10}" y="${ty + 98}" font-size="12" fill="#94a3b8">注：图中白线为标线实际宽度（按米建模），红色为实时校验超限段落；斜纹角度/间距、箭头桩号与切线方向均随模型参数联动。</text>`);

  out.push('</svg>');
  return out.join('\n');
}

function pill(cx, cy, text, fg, bg, fs) {
  const w = text.length * fs * 0.62 + 14;
  const h = fs + 10;
  return `<g><rect x="${(cx - w / 2).toFixed(1)}" y="${(cy - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h}" rx="4" fill="${bg}" opacity="0.92" stroke="${fg}" stroke-width="0.8"/><text x="${cx.toFixed(1)}" y="${(cy + fs * 0.36).toFixed(1)}" font-size="${fs}" fill="${fg}" text-anchor="middle" font-weight="600">${esc(text)}</text></g>`;
}
function sectionTitle(x, y, t) {
  return `<text x="${x}" y="${y}" font-size="15" font-weight="800" fill="#0f172a">${esc(t)}</text><line x1="${x}" y1="${y + 8}" x2="${x + 400}" y2="${y + 8}" stroke="#e2e8f0" stroke-width="1.5"/>`;
}
function legendSwatch(x, y, kind) {
  if (kind === 'solid') return `<line x1="${x}" y1="${y}" x2="${x + 26}" y2="${y}" stroke="#ffffff" stroke-width="5" stroke-linecap="butt"/><rect x="${x - 2}" y="${y - 7}" width="30" height="14" fill="#39414f" rx="2"/>`;
  if (kind === 'dash') return `<line x1="${x}" y1="${y}" x2="${x + 26}" y2="${y}" stroke="#39414f" stroke-width="5" stroke-dasharray="8 5"/>`;
  if (kind === 'hatch') return `<rect x="${x}" y="${y - 8}" width="26" height="16" fill="#39414f"/><line x1="${x + 2}" y1="${y + 6}" x2="${x + 12}" y2="${y - 6}" stroke="#fff" stroke-width="2"/><line x1="${x + 10}" y1="${y + 8}" x2="${x + 22}" y2="${y - 6}" stroke="#fff" stroke-width="2"/>`;
  if (kind === 'arrow') return `<polygon points="${x},${y - 5} ${x + 16},${y - 5} ${x + 16},${y - 9} ${x + 27},${y} ${x + 16},${y + 9} ${x + 16},${y + 5} ${x},${y + 5}" fill="#39414f"/>`;
  return `<line x1="${x}" y1="${y}" x2="${x + 26}" y2="${y}" stroke="#ff3b30" stroke-width="5"/>`;
}
function wrapText(text, maxChars) {
  const out = [];
  let s = text;
  while (s.length > maxChars) { out.push(s.slice(0, maxChars)); s = s.slice(maxChars); }
  out.push(s);
  return out;
}
