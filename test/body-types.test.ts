import { describe, expect, it } from 'vitest';
import { BODY_LEVELS, HEIGHT_MAX, HEIGHT_MIN, generateBodyTypes } from '../src/domain/body-types';

describe('generateBodyTypes', () => {
  const bodies = generateBodyTypes();

  it('生成五档体型', () => {
    expect(bodies).toHaveLength(BODY_LEVELS);
    bodies.forEach((b, i) => expect(b.index).toBe(i));
  });

  it('身高从 1.55 到 1.95 单调递增', () => {
    expect(bodies[0].height).toBe(HEIGHT_MIN);
    expect(bodies[4].height).toBe(HEIGHT_MAX);
    for (let i = 1; i < bodies.length; i++) {
      expect(bodies[i].height).toBeGreaterThan(bodies[i - 1].height);
    }
  });

  it('肩宽与臂展随身高单调递增且量纲合理', () => {
    for (let i = 1; i < bodies.length; i++) {
      expect(bodies[i].shoulderWidth).toBeGreaterThan(bodies[i - 1].shoulderWidth);
      expect(bodies[i].armSpan).toBeGreaterThan(bodies[i - 1].armSpan);
    }
    for (const b of bodies) {
      expect(b.shoulderWidth).toBeGreaterThan(0.3);
      expect(b.shoulderWidth).toBeLessThan(0.6);
      expect(b.armSpan).toBeCloseTo(b.height, 0);
      // 臂长三段之和约等于单侧臂长
      const armTotal = b.upperArm + b.forearm + b.hand;
      const expected = b.armSpan / 2 - b.shoulderWidth / 2;
      expect(armTotal).toBeCloseTo(expected, 2);
    }
  });
});
