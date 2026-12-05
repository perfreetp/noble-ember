import { describe, expect, it } from 'vitest'
import { solveTwoBoneIK } from '../src/domain/ik';

describe('两骨 IK', () => {
  const shoulder = { x: 0.5, y: 1.5 };
  const l1 = 0.3;
  const l2 = 0.27;

  it('可达目标:两段骨长精确,肘在连线下方(bendSign=1)', () => {
    const target = { x: 0.5, y: 1.0 };
    const { elbow, wrist, reachable } = solveTwoBoneIK(shoulder, target, l1, l2, 1);
    expect(reachable).toBe(true);
    expect(wrist).toEqual(target);
    expect(Math.hypot(elbow.x - shoulder.x, elbow.y - shoulder.y)).toBeCloseTo(l1, 6);
    expect(Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y)).toBeCloseTo(l2, 6);
    expect(elbow.y).toBeLessThan(shoulder.y);
  });

  it('不可达目标:手臂完全伸直并标记 unreachable', () => {
    const target = { x: 0.5, y: 0.1 };
    const { elbow, wrist, reachable } = solveTwoBoneIK(shoulder, target, l1, l2);
    expect(reachable).toBe(false);
    const total = Math.hypot(wrist.x - shoulder.x, wrist.y - shoulder.y);
    expect(total).toBeCloseTo(l1 + l2, 1);
    // 完全伸直时肩肘腕近似共线
    expect(Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y)).toBeCloseTo(l2, 1);
  });

  it('上举目标:肘部弯向与下垂相反的一侧', () => {
    const target = { x: 0.5, y: 1.9 };
    const up = solveTwoBoneIK(shoulder, target, l1, l2, -1);
    const down = solveTwoBoneIK(shoulder, target, l1, l2, 1);
    expect(up.reachable).toBe(true);
    expect(down.reachable).toBe(true);
    // 两种弯曲方向的肘部分居肩-腕连线两侧
    expect(Math.sign(up.elbow.x - shoulder.x)).toBe(-Math.sign(down.elbow.x - shoulder.x));
    // 上举时肘高于肩
    expect(up.elbow.y).toBeGreaterThan(shoulder.y);
  });
});
