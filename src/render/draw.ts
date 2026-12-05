import { Container, Graphics } from 'pixi.js';
import type { BodyType, PosePoints, Rack } from '../domain/types';

/** 画布配色(集中管理,热力图与各画布共用) */
export const COLORS = {
  bg: 0xf7f8fa,
  panel: 0xffffff,
  ground: 0x9aa3af,
  post: 0x4b5563,
  hole: 0xd1d5db,
  holeActive: 0x2563eb,
  grip: 0xf59e0b,
  gripTarget: 0x10b981,
  limb: 0x1f2937,
  joint: 0x2563eb,
  bench: 0x7c5c3f,
  red: 0xdc2626,
  text: 0x374151,
  textLight: 0x6b7280,
  grid: 0xe5e7eb,
};

/** 世界坐标(米)到画布坐标(像素)的线性变换 */
export class WorldTransform {
  constructor(
    private originX: number,
    private originY: number,
    private scale: number,
  ) {}

  /** 世界 (x 前伸, y 离地) → 屏幕像素 */
  toScreen(x: number, y: number): { x: number; y: number } {
    return { x: this.originX + x * this.scale, y: this.originY - y * this.scale };
  }
}

function line(g: Graphics, a: { x: number; y: number }, b: { x: number; y: number }, width: number): void {
  g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color: COLORS.limb, cap: 'round' });
}

/** 画地面线与立柱(含孔位) */
export function drawRack(
  g: Graphics,
  rack: Rack,
  tf: WorldTransform,
  opts: { activeLevel?: number } = {},
): void {
  const ground = tf.toScreen(0, 0);
  const postTop = tf.toScreen(0, rack.minHoleHeight + (rack.holeCount - 1) * rack.holeSpacing + 0.1);
  const postBottom = tf.toScreen(0, 0);

  // 地面
  g.moveTo(ground.x - 8, ground.y).lineTo(ground.x + 260, ground.y).stroke({
    width: 2,
    color: COLORS.ground,
  });

  // 立柱
  g.rect(postTop.x - 4, postTop.y, 8, postBottom.y - postTop.y).fill(COLORS.post);

  // 孔位
  for (let level = 0; level < rack.holeCount; level++) {
    const h = rack.minHoleHeight + level * rack.holeSpacing;
    const p = tf.toScreen(0, h);
    const active = level === opts.activeLevel;
    g.circle(p.x, p.y, active ? 4 : 2.2).fill(active ? COLORS.holeActive : COLORS.hole);
    if (active) {
      g.circle(p.x, p.y, 6.5).stroke({ width: 1.5, color: COLORS.holeActive, alpha: 0.5 });
    }
  }
}

/** 画凳面(坐姿) */
export function drawBench(g: Graphics, seatTop: { x: number; y: number }, tf: WorldTransform): void {
  const left = tf.toScreen(-0.02, seatTop.y);
  const right = tf.toScreen(seatTop.x + 0.12, seatTop.y);
  g.rect(left.x, left.y - 5, right.x - left.x, 10).fill(COLORS.bench);
  // 凳腿
  const legTop = tf.toScreen(seatTop.x + 0.08, seatTop.y);
  const legBottom = tf.toScreen(seatTop.x + 0.08, 0);
  g.moveTo(legTop.x, legTop.y).lineTo(legBottom.x, legBottom.y).stroke({
    width: 3,
    color: COLORS.bench,
  });
}

/**
 * 画人形姿态:头、躯干、上下肢、关节点、握把对应标记。
 * redFrame=true 时整图套红框(档位对不上)。
 */
export function drawFigure(
  g: Graphics,
  points: PosePoints,
  tf: WorldTransform,
  opts: { redFrame?: boolean; box?: { x: number; y: number; w: number; h: number } } = {},
): void {
  const s = tf.toScreen(points.shoulder.x, points.shoulder.y);
  const e = tf.toScreen(points.elbow.x, points.elbow.y);
  const w = tf.toScreen(points.wrist.x, points.wrist.y);
  const hip = tf.toScreen(points.hip.x, points.hip.y);
  const knee = tf.toScreen(points.knee.x, points.knee.y);
  const ankle = tf.toScreen(points.ankle.x, points.ankle.y);
  const head = tf.toScreen(points.head.x, points.head.y);
  const grip = tf.toScreen(points.grip.x, points.grip.y);
  const targetGrip = tf.toScreen(points.targetGrip.x, points.targetGrip.y);

  // 下肢与躯干
  g.moveTo(hip.x, hip.y).lineTo(knee.x, knee.y).lineTo(ankle.x, ankle.y).stroke({
    width: 3,
    color: COLORS.limb,
    cap: 'round',
    join: 'round',
  });
  line(g, s, hip, 3.5);

  // 上臂 + 前臂
  g.moveTo(s.x, s.y).lineTo(e.x, e.y).lineTo(w.x, w.y).stroke({
    width: 3.5,
    color: COLORS.limb,
    cap: 'round',
    join: 'round',
  });

  // 头
  g.circle(head.x, head.y, 7).stroke({ width: 2.5, color: COLORS.limb });

  // 关节点(肩、肘、腕)
  for (const j of [s, e, w]) {
    g.circle(j.x, j.y, 3.2).fill(COLORS.joint);
  }

  // 实际握把(橙色方块)与理想握持点(绿色十字)
  g.rect(grip.x - 4, grip.y - 4, 8, 8).fill(COLORS.grip);
  g.moveTo(targetGrip.x - 5, targetGrip.y).lineTo(targetGrip.x + 5, targetGrip.y)
    .moveTo(targetGrip.x, targetGrip.y - 5).lineTo(targetGrip.x, targetGrip.y + 5)
    .stroke({ width: 1.8, color: COLORS.gripTarget });

  // 腕→握把的偏差连线
  g.moveTo(w.x, w.y).lineTo(grip.x, grip.y).stroke({
    width: 1.2,
    color: opts.redFrame ? COLORS.red : COLORS.textLight,
    alpha: 0.9,
  });

  if (opts.redFrame && opts.box) {
    const { x, y, w: bw, h: bh } = opts.box;
    g.rect(x, y, bw, bh).stroke({ width: 2.5, color: COLORS.red });
  }
}

/** 创建一个带白底的容器,作为单张缩略图/场景的根 */
export function makePanel(width: number, height: number): { container: Container; bg: Graphics } {
  const container = new Container();
  const bg = new Graphics();
  bg.rect(0, 0, width, height).fill(COLORS.panel);
  container.addChild(bg);
  return { container, bg };
}

/** 缩略图适配比例:把世界高度范围塞进给定像素高度 */
export function fitTransform(worldMaxY: number, pixelHeight: number, padding = 14): WorldTransform {
  const scale = (pixelHeight - padding * 2) / worldMaxY;
  return new WorldTransform(padding, pixelHeight - padding, scale);
}

export function bodyLabel(body: BodyType): string {
  return body.label;
}
