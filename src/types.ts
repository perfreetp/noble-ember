// 池底喷头三维摆位系统 —— 核心数据类型

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 水池剖面控制点：x 为沿池长方向的坐标（米，池中心为 0），depth 为该处水深（米，向下为正） */
export interface ProfilePoint {
  x: number;
  depth: number;
}

/** 管沟（管道沟槽），path 为沟中心线 XZ 折线 */
export interface Trench {
  id: string;
  name: string;
  path: Vec2[];
  width: number; // 沟宽 m
  depth: number; // 沟深 m
  dn: number; // 管沟内主管公称口径 mm
}

/** 水型分区（轴对齐矩形区域） */
export interface Zone {
  id: string;
  name: string;
  waterType: string;
  color: string; // 分区主题色
  rect: { minX: number; maxX: number; minZ: number; maxZ: number };
  note?: string;
}

/** 水池定义：由剖面 + 管沟 + 分区生成池底三维平面 */
export interface PoolDef {
  id: string;
  name: string;
  length: number; // X 向总长 m
  width: number; // Z 向总宽 m
  profile: ProfilePoint[];
  trenches: Trench[];
  zones: Zone[];
}

/** 喷头目录型号 */
export interface NozzleModel {
  id: string;
  name: string;
  brand: string;
  dn: number; // 接管公称口径 mm（决定底座尺寸）
  range: number; // 额定射程 m（在 defaultElevation 下标定）
  defaultElevation: number; // 标定仰角 °
  flow: number; // 流量 m³/h
  color: string; // 本体颜色
  waterType: string; // 水型
  description: string;
}

/** 已摆位喷头 */
export interface Nozzle {
  id: string;
  code: string; // 安装编号，如 NZ-001
  modelId: string;
  zoneId: string;
  x: number; // 池底 X 坐标 m
  z: number; // 池底 Z 坐标 m
  heading: number; // 朝向角 °，0 = +X，90 = +Z，顺时针在 XZ 平面
  elevation: number; // 仰角 °（相对水平面）
}

/** 相邻水柱干涉对 */
export interface ConflictPair {
  aId: string;
  bId: string;
  minDistance: number; // 两条水柱中心线最小空中距离 m
  pointA: Vec3; // A 弧上最近点
  pointB: Vec3; // B 弧上最近点
}

/** 导入文件格式（水池剖面 + 管沟，可选带分区） */
export interface PoolImportFile {
  name?: string;
  length?: number;
  width?: number;
  profile?: ProfilePoint[];
  trenches?: Trench[];
  zones?: Zone[];
}
