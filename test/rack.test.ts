import { describe, expect, it } from 'vitest';
import { levelHeight, maxLevelHeight, nearestLevel, RACK_PRESETS } from '../src/domain/rack';

const rack = RACK_PRESETS[0];

describe('rack 档位', () => {
  it('孔位高度按间距递增', () => {
    expect(levelHeight(rack, 0)).toBe(rack.minHoleHeight);
    expect(levelHeight(rack, 1)).toBeCloseTo(rack.minHoleHeight + rack.holeSpacing, 6);
    expect(maxLevelHeight(rack)).toBeCloseTo(
      rack.minHoleHeight + (rack.holeCount - 1) * rack.holeSpacing,
      6,
    );
  });

  it('最近档位:孔位正中时精确命中', () => {
    const h = levelHeight(rack, 5);
    const r = nearestLevel(rack, h);
    expect(r.level).toBe(5);
    expect(r.clamped).toBe(false);
  });

  it('最近档位:两孔之间四舍五入', () => {
    const h = levelHeight(rack, 5) + rack.holeSpacing * 0.4;
    expect(nearestLevel(rack, h).level).toBe(5);
    const h2 = levelHeight(rack, 5) + rack.holeSpacing * 0.6;
    expect(nearestLevel(rack, h2).level).toBe(6);
  });

  it('目标高度超出范围时夹取到边界档并标记 clamped', () => {
    const low = nearestLevel(rack, 0.1);
    expect(low.level).toBe(0);
    expect(low.clamped).toBe(true);
    const high = nearestLevel(rack, 3);
    expect(high.level).toBe(rack.holeCount - 1);
    expect(high.clamped).toBe(true);
  });
});
