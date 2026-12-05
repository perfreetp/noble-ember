import type { BodyType } from './types';

/** 身高区间 1.55m ~ 1.95m,五档 */
export const HEIGHT_MIN = 1.55;
export const HEIGHT_MAX = 1.95;
export const BODY_LEVELS = 5;

const LABELS = ['偏矮 S', '中小 SM', '标准 M', '高大 ML', '高大 XL'];

/** 线性插值 */
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * 按五档生成体型参数。
 * 各人体尺寸按身高等比缩放,并在相邻档之间叠加 ±2% 以内的体型差异,
 * 保证五档参数单调但不是完全等比,贴近真实人群分布。
 */
export function generateBodyTypes(): BodyType[] {
  const types: BodyType[] = [];
  for (let i = 0; i < BODY_LEVELS; i++) {
    const t = i / (BODY_LEVELS - 1);
    const height = round3(lerp(HEIGHT_MIN, HEIGHT_MAX, t));

    // 标准人体比例系数(基于成年人测量均值)
    const shoulderRatio = 0.228 + (t - 0.5) * 0.012; // 肩宽/身高,高个略宽
    const spanRatio = 1.005 + (t - 0.5) * 0.02; // 臂展/身高,高个略大于身高
    const shoulderHeightRatio = 0.818; // 肩高/身高
    const hipHeightRatio = 0.53; // 髋高/身高
    const seatedShoulderRatio = 0.445; // 坐姿肩高/身高(凳面以上)
    const seatHeightRatio = 0.265; // 适宜凳高/身高(约等于小腿长)

    const shoulderWidth = round3(height * shoulderRatio);
    const armSpan = round3(height * spanRatio);
    // 单臂总长度 = 臂展的一半减去半个肩宽(肩峰到中指尖)
    const armTotal = armSpan / 2 - shoulderWidth / 2;
    const upperArm = round3(armTotal * 0.45);
    const forearm = round3(armTotal * 0.4);
    const hand = round3(armTotal * 0.15);

    types.push({
      index: i,
      label: `${Math.round(height * 100)}cm · ${LABELS[i]}`,
      height,
      shoulderWidth,
      armSpan,
      upperArm,
      forearm,
      hand,
      shoulderHeight: round3(height * shoulderHeightRatio),
      seatedShoulderHeight: round3(height * seatedShoulderRatio),
      seatHeight: round3(height * seatHeightRatio),
      hipHeight: round3(height * hipHeightRatio),
    });
  }
  return types;
}
