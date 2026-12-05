import { describe, expect, it } from 'vitest';
import { generateBodyTypes } from '../src/domain/body-types';
import { RACK_PRESETS } from '../src/domain/rack';
import {
  buildPosePoints,
  computeAllFits,
  computeCoverage,
  evaluateFit,
  suggestLevels,
} from '../src/domain/fit';

const bodies = generateBodyTypes();

describe.each(RACK_PRESETS)('$name', (rack) => {
  it('每个体型 × 两种姿态都有配合结果,偏差等于孔位高减目标高', () => {
    const matrix = computeAllFits(bodies, rack);
    expect(matrix).toHaveLength(5);
    for (const pair of matrix) {
      expect(pair).toHaveLength(2);
      for (const fit of pair) {
        expect(fit.absDeviation).toBeCloseTo(Math.abs(fit.deviation), 9);
        expect(fit.nearestLevelHeight - fit.targetGripHeight).toBeCloseTo(fit.deviation, 9);
        expect(fit.nearestLevel).toBeGreaterThanOrEqual(0);
        expect(fit.nearestLevel).toBeLessThan(rack.holeCount);
        if (fit.fits) expect(fit.reason).toBeNull();
        else expect(fit.reason).not.toBeNull();
      }
    }
  });

  it('适配判定与容差/可达性一致', () => {
    for (const body of bodies) {
      for (const pose of ['standing', 'seated'] as const) {
        const fit = evaluateFit(body, pose, rack);
        expect(fit.fits).toBe(fit.absDeviation <= rack.tolerance && fit.reachable);
      }
    }
  });

  it('覆盖统计:每档计数不超过体型数,所有适配记录都被某档计数', () => {
    const coverage = computeCoverage(bodies, rack);
    expect(coverage).toHaveLength(rack.holeCount);
    const matrix = computeAllFits(bodies, rack);
    let fitCount = 0;
    for (const pair of matrix) {
      for (const fit of pair) if (fit.fits) fitCount++;
    }
    const coveredSum = coverage.reduce((s, c) => s + c.total, 0);
    expect(coveredSum).toBe(fitCount);
    for (const c of coverage) {
      expect(c.standing).toBeLessThanOrEqual(5);
      expect(c.seated).toBeLessThanOrEqual(5);
      expect(c.total).toBe(c.standing + c.seated);
    }
  });

  it('建议档位按偏差绝对值升序', () => {
    const suggestions = suggestLevels(rack, 1.0, 5);
    expect(suggestions).toHaveLength(5);
    for (let i = 1; i < suggestions.length; i++) {
      expect(Math.abs(suggestions[i].deviation)).toBeGreaterThanOrEqual(
        Math.abs(suggestions[i - 1].deviation),
      );
    }
  });

  it('姿态关键点完整且世界坐标为正', () => {
    const points = buildPosePoints(bodies[2], 'standing', rack, 10);
    for (const p of Object.values(points)) {
      if (p) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
      }
    }
    expect(points.grip.y).toBeGreaterThan(0);
  });
});
