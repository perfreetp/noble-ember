// 核心领域类型：灯具目录、灯具实例、工程状态、仿真结果

export type CurveId = 'narrow' | 'medium' | 'wide' | 'batwing' | 'asymmetric';

/** 配光曲线形状采样点：u = θ / (光束角/2)，rel = 相对峰值光强 0..1 */
export interface CurveProfilePoint {
  u: number;
  rel: number;
}

export interface PhotometricCurve {
  id: CurveId;
  name: string;
  short: string;
  /** 配光曲线形状（按归一化角度） */
  profile: CurveProfilePoint[];
  /** 目录默认光束角（Full beam angle, 度） */
  defaultBeam: number;
  /** 曲线说明 */
  desc: string;
}

export interface CatalogModel {
  id: string;
  name: string;
  brand: string;
  /** 额定功率 W */
  powerW: number;
  /** 光效 lm/W */
  efficacy: number;
  /** 相关色温 K */
  cct: number;
  curveId: CurveId;
  beamAngle: number;
  /** 发光面面积 m²（眩光近似用） */
  lensArea: number;
  /** 参考单价 元（采购清单用） */
  price: number;
  /** 外壳 / 标识色 */
  bodyColor: string;
  desc: string;
}

export type MountType = 'deck' | 'pier';

export interface Lamp {
  id: string;
  /** 施工编号，如 L-01 */
  code: string;
  modelId: string;
  /** 灯具中心世界坐标（米），y 即安装高度 */
  x: number;
  y: number;
  z: number;
  mount: MountType;
  /** 所在桥墩 / 安装面标识 */
  mountLabel: string;
  powerW: number;
  /** 光束角（全角，度） */
  beamAngle: number;
  curveId: CurveId;
  cct: number;
  efficacy: number;
  lensArea: number;
  /** 瞄准方位角（度），0 = +Z 方向，顺时针朝 +X */
  aimAz: number;
  /** 俯仰角（度），0 = 垂直向下，90 = 水平 */
  aimTilt: number;
  enabled: boolean;
}

export interface ProjectState {
  name: string;
  lamps: Lamp[];
  /** 工程版本，用于仿真序号 */
  rev: number;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface SurfaceHit extends Vec3Like {
  /** 命中的安装面类型 */
  mount: MountType;
  /** 面标识 */
  mountLabel: string;
  /** 命中面法线（世界） */
  nx: number;
  ny: number;
  nz: number;
}

/** 仿真网格（地面照度场） */
export interface IllumGrid {
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
  /** 长度 nx*nz，lux */
  e: Float32Array;
}

export interface Hotspot {
  x: number;
  z: number;
  /** 眩光指数 0..1 */
  score: number;
}

export interface LampSimStat {
  /** 该灯在网格上的峰值照度贡献 lux */
  peakE: number;
  /** 平均照度贡献 lux */
  avgE: number;
  /** 该灯的眩光峰值指数 0..1 */
  glare: number;
  /** 有效照射格子数 */
  litCells: number;
}

export interface RegionStat {
  name: string;
  avg: number;
  min: number;
  max: number;
  /** 最小/平均 均匀度 U0 */
  u0: number;
  /** 最小/最大 均匀度 U1 */
  u1: number;
  cells: number;
}

export interface SimResult {
  grid: IllumGrid;
  /** 粗粒度眩光网格（2m） */
  glareGrid: { x0: number; z0: number; step: number; nx: number; nz: number; g: Float32Array };
  maxE: number;
  avgE: number;
  court: RegionStat;
  parking: RegionStat;
  overall: RegionStat;
  glareMax: number;
  glareHotspots: Hotspot[];
  lampStats: Record<string, LampSimStat>;
  totalPowerW: number;
  /** 达到各目标照度的面积占比等 */
  courtReadable: boolean;
  parkingReadable: boolean;
  glareOk: boolean;
  version: number;
}

export interface ToastMsg {
  id: number;
  kind: 'info' | 'success' | 'warn' | 'error';
  text: string;
}
