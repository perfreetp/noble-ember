import type { Vec2 } from './types';

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * 二维两骨逆运动学解算(肩→肘→腕)。
 *
 * @param shoulder 肩关节位置
 * @param target   腕部目标位置
 * @param l1       上臂长
 * @param l2       前臂长
 * @param bendSign 肘部弯曲方向:1 为肘低于肩-腕连线(自然下垂抓握),-1 为肘高于连线(上举)
 * @returns 肘、腕关键点;目标不可及时腕停在最大伸展方向上
 */
export function solveTwoBoneIK(
  shoulder: Vec2,
  target: Vec2,
  l1: number,
  l2: number,
  bendSign: 1 | -1 = 1,
): { elbow: Vec2; wrist: Vec2; reachable: boolean } {
  const maxReach = l1 + l2;
  const d = dist(shoulder, target);

  let wrist: Vec2;
  let reachable = true;
  if (d >= maxReach) {
    // 不可达:沿目标方向完全伸直,留 1mm 余量避免余弦定律数值越界
    reachable = false;
    const clamped = maxReach - 0.001;
    const ux = d === 0 ? 1 : (target.x - shoulder.x) / d;
    const uy = d === 0 ? 0 : (target.y - shoulder.y) / d;
    wrist = { x: shoulder.x + ux * clamped, y: shoulder.y + uy * clamped };
  } else if (d <= Math.abs(l1 - l2)) {
    // 目标过近:折叠到最短
    const minReach = Math.abs(l1 - l2) + 0.001;
    const ux = d === 0 ? 1 : (target.x - shoulder.x) / d;
    const uy = d === 0 ? 0 : (target.y - shoulder.y) / d;
    wrist = { x: shoulder.x + ux * minReach, y: shoulder.y + uy * minReach };
  } else {
    wrist = { ...target };
  }

  // 余弦定律求肩处内角,再按基准方向旋转得到肘部
  const dd = dist(shoulder, wrist);
  const cosAngle = (l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd);
  const angle = Math.acos(Math.max(-1, Math.min(1, cosAngle)));
  const baseAngle = Math.atan2(wrist.y - shoulder.y, wrist.x - shoulder.x);
  // bendSign=1:肘部相对肩-腕基准方向向下偏(屏幕/世界 y 向上,向下即角度取负)
  const elbowAngle = baseAngle - bendSign * angle;

  const elbow: Vec2 = {
    x: shoulder.x + Math.cos(elbowAngle) * l1,
    y: shoulder.y + Math.sin(elbowAngle) * l1,
  };
  return { elbow, wrist, reachable };
}

/** 点到点距离(m) */
export function pointDistance(a: Vec2, b: Vec2): number {
  return dist(a, b);
}
