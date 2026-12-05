/** 全局共享类型 —— 长度单位一律为米(m),偏差在展示时换算为毫米(mm) */

export type PoseKind = 'standing' | 'seated';

/** 单个体型档位(共五档) */
export interface BodyType {
  /** 档位序号 0..4 */
  index: number;
  /** 展示名称,如 155 · 偏矮 */
  label: string;
  /** 身高 m */
  height: number;
  /** 肩宽(左右肩峰距离) m */
  shoulderWidth: number;
  /** 臂展(中指尖展距) m */
  armSpan: number;
  /** 上臂长(肩→肘) m */
  upperArm: number;
  /** 前臂长(肘→腕) m */
  forearm: number;
  /** 手长(腕→握持中心) m */
  hand: number;
  /** 肩高(地面→肩峰) m */
  shoulderHeight: number;
  /** 坐姿肩高(凳面→肩峰) m */
  seatedShoulderHeight: number;
  /** 适宜凳高 m */
  seatHeight: number;
  /** 髋高(地面→大转子) m */
  hipHeight: number;
}

/** 训练架定义 */
export interface Rack {
  id: string;
  name: string;
  /** 孔位间距 m,相邻调节孔中心距 */
  holeSpacing: number;
  /** 最低孔位离地高度 m */
  minHoleHeight: number;
  /** 最高孔位离地高度 m */
  holeCount: number;
  /** 握持点相对立柱的水平前伸距离 m */
  gripReach: number;
  /** 凳面高度 m(坐姿姿态使用) */
  benchHeight: number;
  /** 判定适配的容差 m,实际档位与目标握把高度差在此范围内视为适配 */
  tolerance: number;
}

/** 某个体型在某种姿态下与器械的一次配合计算结果 */
export interface FitResult {
  bodyIndex: number;
  pose: PoseKind;
  /** 目标握把高度 m(人体力学理想握持高度) */
  targetGripHeight: number;
  /** 目标握持点的水平前伸 m */
  targetReach: number;
  /** 选中/最近的档位序号(0-based) */
  nearestLevel: number;
  /** 最近档位的孔位高度 m */
  nearestLevelHeight: number;
  /** 偏差 = 孔位高度 - 目标高度,带符号 m */
  deviation: number;
  /** 绝对偏差 m */
  absDeviation: number;
  /** 是否在容差内(适配) */
  fits: boolean;
  /** 握持点是否在手臂可及范围内 */
  reachable: boolean;
  /** 不适配原因(fits 为 true 时为 null) */
  reason: 'out-of-tolerance' | 'unreachable' | null;
  /** 建议调节的档位序号(可能与 nearestLevel 不同:存在并列时取更接近使用者习惯的一档) */
  suggestedLevel: number;
  /** 建议档位高度 m */
  suggestedLevelHeight: number;
}

/** 姿态绘制所需的二维关键点(米制世界坐标,x 为水平前伸,y 为离地高度) */
export interface PosePoints {
  shoulder: Vec2;
  elbow: Vec2;
  wrist: Vec2;
  grip: Vec2;
  targetGrip: Vec2;
  hip: Vec2;
  knee: Vec2;
  ankle: Vec2;
  head: Vec2;
  seatTop?: Vec2;
}

export interface Vec2 {
  x: number;
  y: number;
}

/** 单个档位的覆盖统计(分姿态) */
export interface LevelCoverage {
  level: number;
  height: number;
  standing: number;
  seated: number;
  total: number;
}
