/** 分层导出(功能8):每个镜头导出一个 SVG,文字块与引线各成一组,交给合成 */

import type { Store } from '../model/store';
import type { Shot } from '../model/types';
import { cameraAt } from '../geom/camera';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 导出单个镜头为分层 SVG:<g id="leaders"> 引线组,<g id="texts"> 文字组,<g id="pitch"> 音位组 */
export function exportShotSVG(store: Store, shot: Shot, t: number): string {
  const cam = cameraAt(shot.camera, t);
  const W = shot.frameWidth, H = shot.frameHeight;
  const { w: bw, h: bh } = store.blockSize;
  const lines: string[] = [];

  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  lines.push(`  <g id="shot-${esc(shot.name)}" data-camera-zoom="${cam.zoom.toFixed(3)}">`);

  // 引线组
  lines.push(`    <g id="leaders" fill="none" stroke="#e8a33d" stroke-width="1.5">`);
  for (const ann of shot.annotations) {
    if (ann.leader.length < 2) continue;
    const d = ann.leader.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    lines.push(`      <path id="leader-${ann.id}" d="${d}"/>`);
    const end = ann.leader[ann.leader.length - 1];
    lines.push(`      <circle cx="${end.x.toFixed(1)}" cy="${end.y.toFixed(1)}" r="3" fill="#e8a33d" stroke="none"/>`);
  }
  lines.push(`    </g>`);

  // 文字块组
  lines.push(`    <g id="texts" font-family="sans-serif" text-anchor="middle">`);
  for (const ann of shot.annotations) {
    const { title, sub } = store.annotationText(ann);
    const x = ann.pos.x, y = ann.pos.y;
    lines.push(`      <g id="text-${ann.id}" data-part="${esc(ann.partId)}">`);
    lines.push(`        <rect x="${(x - bw / 2).toFixed(1)}" y="${(y - bh / 2).toFixed(1)}" width="${bw}" height="${bh}" rx="6" fill="#10141b" stroke="#1f6feb" stroke-width="1.5"/>`);
    lines.push(`        <text x="${x.toFixed(1)}" y="${(y - 2).toFixed(1)}" font-size="15" font-weight="bold" fill="#e8ecf3">${esc(title)}</text>`);
    if (sub) lines.push(`        <text x="${x.toFixed(1)}" y="${(y + 15).toFixed(1)}" font-size="11" fill="#9aa7bd">${esc(sub)}</text>`);
    lines.push(`      </g>`);
  }
  lines.push(`    </g>`);

  // 音位组(字号随缩放联动)
  if (shot.pitchNotes.length) {
    const fontSize = store.pitchFontBase * cam.zoom;
    lines.push(`    <g id="pitch" font-family="sans-serif" font-size="${fontSize.toFixed(1)}" fill="#8fd3ff">`);
    for (const n of shot.pitchNotes) {
      lines.push(`      <text id="pitch-${n.id}" x="${n.pos.x.toFixed(1)}" y="${n.pos.y.toFixed(1)}">${esc(`${n.stringIndex}弦 ${n.degree}  ${n.text}`)}</text>`);
    }
    lines.push(`    </g>`);
  }

  lines.push(`  </g>`);
  lines.push(`</svg>`);
  return lines.join('\n');
}

/** 导出全部镜头:返回 {文件名, 内容} 列表,并触发逐个下载 */
export function exportAllShots(store: Store): { name: string; svg: string }[] {
  return store.shots.map(shot => ({
    name: `${shot.name || shot.id}_t${store.cameraT.toFixed(2)}.svg`,
    svg: exportShotSVG(store, shot, store.cameraT),
  }));
}

export function downloadText(filename: string, content: string, mime = 'image/svg+xml'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
