import type {
  BodyType,
  FitResult,
  LevelCoverage,
  PoseKind,
  PosePoints,
  Rack,
  Vec2,
} from './types';
import { levelHeight, nearestLevel } from './rack';
import { solveTwoBoneIK } from './ik';

/** 肩峰相对握持平面的水平靠后距离(m),侧面观手臂向前伸 */
const SHOULDER_GAP = 0.2;

/** 某体型某姿态下的理想握持高度(m) */
export function targetGripHeight(body: BodyType, pose: PoseKind, rack: Rack): number {
  if (pose === 'standing') {
    // 站姿划船类动作:握把约在髋部上方 3cm
    return body.hipHeight + 0.03;
  }
  // 坐姿划船:握把约在凳面以上、坐姿肩高的 45% 处(胸腹之间)
  return rack.benchHeight + body.seatedShoulderHeight * 0.45;
}

/** 单个体型 × 姿态 × 器械的配合计算 */
export function evaluateFit(body: BodyType, pose: PoseKind, rack: Rack): FitResult {
  const target = targetGripHeight(body, pose, rack);
  const nearest = nearestLevel(rack, target);
  const deviation = nearest.height - target;

  const shoulderX = rack.gripReach + SHOULDER_GAP;
  const shoulderY =
    pose === 'standing' ? body.shoulderHeight : rack.benchHeight + body.seatedShoulderHeight;
  const grip: Vec2 = { x: rack.gripReach, y: nearest.height };
  const reach = Math.hypot(shoulderX - grip.x, shoulderY - grip.y);
  const armTotal = body.upperArm + body.forearm + body.hand;
  const reachable = reach <= armTotal;

  const fits = Math.abs(deviation) <= rack.tolerance && reachable;
  const reason: FitResult['reason'] = !reachable
    ? 'unreachable'
    : Math.abs(deviation) > rack.tolerance
      ? 'out-of-tolerance'
      : null;

  return {
    bodyIndex: body.index,
    pose,
    targetGripHeight: target,
    targetReach: SHOULDER_GAP,
    nearestLevel: nearest.level,
    nearestLevelHeight: nearest.height,
    deviation,
    absDeviation: Math.abs(deviation),
    fits,
    reachable,
    reason,
    suggestedLevel: nearest.level,
    suggestedLevelHeight: nearest.height,
  };
}

/** 全量配合矩阵:外层为体型,内层按 [standing, seated] 排列 */
export function computeAllFits(bodies: BodyType[], rack: Rack): FitResult[][] {
  return bodies.map((body) => [
    evaluateFit(body, 'standing', rack),
    evaluateFit(body, 'seated', rack),
  ]);
}

/**
 * 构建姿态绘制关键点(米制世界坐标)。
 * x:距立柱的水平距离(向使用者方向为正);y:离地高度。
 */
export function buildPosePoints(body: BodyType, pose: PoseKind, rack: Rack, level: number): PosePoints {
  const gripY = levelHeight(rack, level);
  const grip: Vec2 = { x: rack.gripReach, y: gripY };
  const targetGrip: Vec2 = { x: rack.gripReach, y: targetGripHeight(body, pose, rack) };

  const sx = rack.gripReach + SHOULDER_GAP;
  let shoulderY: number;
  let hip: Vec2;
  let knee: Vec2;
  let ankle: Vec2;
  let seatTop: Vec2 | undefined;

  if (pose === 'standing') {
    shoulderY = body.shoulderHeight;
    hip = { x: sx, y: body.hipHeight };
    knee = { x: sx - 0.04, y: body.hipHeight * 0.52 };
    ankle = { x: sx - 0.02, y: 0.08 };
  } else {
    shoulderY = rack.benchHeight + body.seatedShoulderHeight;
    hip = { x: sx, y: rack.benchHeight + 0.05 };
    knee = { x: sx - 0.2, y: rack.benchHeight + 0.04 };
    ankle = { x: sx - 0.24, y: 0.08 };
    seatTop = { x: sx + 0.05, y: rack.benchHeight };
  }

  const shoulder: Vec2 = { x: sx, y: shoulderY };
  const head: Vec2 = { x: sx + 0.02, y: shoulderY + 0.16 };

  // 手部握持中心沿肩→握把方向回退一个手长,作为前臂 IK 的终点
  const dx = grip.x - shoulder.x;
  const dy = grip.y - shoulder.y;
  const d = Math.hypot(dx, dy) || 1;
  const handTarget: Vec2 = { x: grip.x - (dx / d) * body.hand, y: grip.y - (dy / d) * body.hand };
  const bend: 1 | -1 = grip.y >= shoulder.y ? -1 : 1;
  const ik = solveTwoBoneIK(shoulder, handTarget, body.upperArm, body.forearm, bend);

  return {
    shoulder,
    elbow: ik.elbow,
    wrist: ik.wrist,
    grip,
    targetGrip,
    hip,
    knee,
    ankle,
    head,
    seatTop,
  };
}

/** 每个档位被多少体型(分姿态)覆盖 */
export function computeCoverage(bodies: BodyType[], rack: Rack): LevelCoverage[] {
  const fits = computeAllFits(bodies, rack);
  const rows: LevelCoverage[] = [];
  for (let level = 0; level < rack.holeCount; level++) {
    let standing = 0;
    let seated = 0;
    for (const pair of fits) {
      if (pair[0].fits && pair[0].nearestLevel === level) standing++;
      if (pair[1].fits && pair[1].nearestLevel === level) seated++;
    }
    rows.push({
      level,
      height: levelHeight(rack, level),
      standing,
      seated,
      total: standing + seated,
    });
  }
  return rows;
}

/** 建议调节档位列表:按与目标高度的偏差从小到大排列 */
export function suggestLevels(
  rack: Rack,
  targetHeight: number,
  count = 3,
): { level: number; height: number; deviation: number }[] {
  const all = Array.from({ length: rack.holeCount }, (_, level) => {
    const height = levelHeight(rack, level);
    return { level, height, deviation: height - targetHeight };
  });
  all.sort((a, b) => Math.abs(a.deviation) - Math.abs(b.deviation));
  return all.slice(0, count);
}
