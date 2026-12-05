import { Container, Graphics, Text } from 'pixi.js';
import type { BodyType, FitResult, PoseKind, Rack } from '../domain/types';
import { buildPosePoints } from '../domain/fit';
import { COLORS, WorldTransform, drawBench, drawFigure, drawRack } from './draw';

export const THUMB_W = 210;
export const THUMB_H = 250;
const PAD = 12;

/**
 * 绘制单张配合姿态缩略图,返回其根容器(由调用方挂到网格画布上)。
 * 红框:档位对不上或握持不可达。
 */
export function renderThumbnail(
  body: BodyType,
  pose: PoseKind,
  rack: Rack,
  fit: FitResult,
): Container {
  const root = new Container();
  const g = new Graphics();
  root.addChild(g);

  // 背景卡片
  g.rect(0, 0, THUMB_W, THUMB_H).fill(COLORS.panel).stroke({ width: 1, color: COLORS.grid });

  const worldMaxY = Math.max(
    rack.minHoleHeight + (rack.holeCount - 1) * rack.holeSpacing,
    body.shoulderHeight + 0.2,
  );
  const scale = (THUMB_H - 58) / worldMaxY;
  const tf = new WorldTransform(PAD + 6, THUMB_H - 34, scale);

  if (pose === 'seated') {
    const seat = { x: rack.gripReach + 0.25, y: rack.benchHeight };
    drawBench(g, seat, tf);
  }
  drawRack(g, rack, tf, { activeLevel: fit.nearestLevel });
  const points = buildPosePoints(body, pose, rack, fit.nearestLevel);
  const redFrame = !fit.fits;
  drawFigure(g, points, tf, {
    redFrame,
    box: { x: 4, y: 4, w: THUMB_W - 8, h: THUMB_H - 8 },
  });

  // 标题与偏差标注
  const title = new Text({
    text: body.label,
    style: { fontSize: 12, fill: COLORS.text, fontWeight: 'bold' },
  });
  title.position.set(8, 6);
  root.addChild(title);

  const status = new Text({
    text: fit.fits
      ? `✓ 适配 · 第${fit.nearestLevel + 1}档`
      : `✗ 偏差 ${(fit.absDeviation * 1000).toFixed(0)}mm`,
    style: {
      fontSize: 11,
      fill: fit.fits ? 0x059669 : COLORS.red,
      fontWeight: 'bold',
    },
  });
  status.position.set(8, THUMB_H - 24);
  root.addChild(status);

  const levelInfo = new Text({
    text: `${pose === 'standing' ? '站姿' : '坐姿'} · ${(fit.nearestLevelHeight * 1000).toFixed(0)}mm`,
    style: { fontSize: 10, fill: COLORS.textLight },
  });
  levelInfo.position.set(8, THUMB_H - 12);
  root.addChild(levelInfo);

  root.eventMode = 'static';
  root.cursor = 'pointer';
  return root;
}

/** 大尺寸姿态图(详情弹窗 / 并排对比共用) */
export function renderLargePose(
  body: BodyType,
  pose: PoseKind,
  rack: Rack,
  level: number,
  width: number,
  height: number,
): Container {
  const root = new Container();
  const g = new Graphics();
  root.addChild(g);
  g.rect(0, 0, width, height).fill(COLORS.bg).stroke({ width: 1, color: COLORS.grid });

  const worldMaxY = Math.max(
    rack.minHoleHeight + (rack.holeCount - 1) * rack.holeSpacing,
    body.shoulderHeight + 0.25,
  );
  const scale = (height - 40) / worldMaxY;
  const tf = new WorldTransform(28, height - 24, scale);

  if (pose === 'seated') {
    drawBench(g, { x: rack.gripReach + 0.25, y: rack.benchHeight }, tf);
  }
  drawRack(g, rack, tf, { activeLevel: level });
  const points = buildPosePoints(body, pose, rack, level);
  drawFigure(g, points, tf, { redFrame: false });

  // 标注关节名称
  const labels: Array<[string, { x: number; y: number }]> = [
    ['肩', points.shoulder],
    ['肘', points.elbow],
    ['腕', points.wrist],
    ['握把', points.grip],
    ['理想点', points.targetGrip],
  ];
  for (const [name, pt] of labels) {
    const sp = tf.toScreen(pt.x, pt.y);
    const t = new Text({ text: name, style: { fontSize: 10, fill: COLORS.textLight } });
    t.position.set(sp.x + 6, sp.y - 14);
    root.addChild(t);
  }
  return root;
}
