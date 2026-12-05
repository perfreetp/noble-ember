/** 相机推拉关键点插值(功能5) */

import type { CameraKeyframe, Vec } from '../model/types';

export interface CameraState {
  zoom: number;
  center: Vec;
}

/** 按时间 t(0..1)在关键点间线性插值,得到当前相机状态 */
export function cameraAt(keyframes: CameraKeyframe[], t: number): CameraState {
  if (!keyframes.length) return { zoom: 1, center: { x: 0, y: 0 } };
  const sorted = [...keyframes].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return { zoom: sorted[0].zoom, center: { ...sorted[0].center } };
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return { zoom: last.zoom, center: { ...last.center } };
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (t >= a.t && t <= b.t) {
      const k = (t - a.t) / (b.t - a.t || 1);
      const s = k * k * (3 - 2 * k); // smoothstep,推拉更顺滑
      return {
        zoom: a.zoom + (b.zoom - a.zoom) * s,
        center: {
          x: a.center.x + (b.center.x - a.center.x) * s,
          y: a.center.y + (b.center.y - a.center.y) * s,
        },
      };
    }
  }
  return { zoom: last.zoom, center: { ...last.center } };
}

/** 世界坐标 → 屏幕坐标 */
export function worldToScreen(p: Vec, cam: CameraState, viewW: number, viewH: number): Vec {
  return {
    x: (p.x - cam.center.x) * cam.zoom + viewW / 2,
    y: (p.y - cam.center.y) * cam.zoom + viewH / 2,
  };
}

/** 屏幕坐标 → 世界坐标 */
export function screenToWorld(p: Vec, cam: CameraState, viewW: number, viewH: number): Vec {
  return {
    x: (p.x - viewW / 2) / cam.zoom + cam.center.x,
    y: (p.y - viewH / 2) / cam.zoom + cam.center.y,
  };
}
