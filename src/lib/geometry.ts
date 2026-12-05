// 场地几何常量：桥体、桥墩、球场、停车位、仿真区域、遮挡盒

export const SITE = {
  xMin: -42,
  xMax: 42,
  zMin: -28,
  zMax: 28
} as const;

/** 桥体（箱梁/桥面板）：沿 X 方向横跨，底面标高 DECK_BOTTOM */
export const DECK = {
  xMin: -40,
  xMax: 40,
  zMin: -9,
  zMax: 9,
  bottom: 8.6,
  thickness: 1.5
} as const;

export const DECK_TOP = DECK.bottom + DECK.thickness;

export interface BoxSpec {
  id: string;
  label: string;
  /** 中心 */
  cx: number;
  cy: number;
  cz: number;
  /** 半尺寸 */
  hx: number;
  hy: number;
  hz: number;
  kind: 'deck' | 'cap' | 'pier';
}

function boxFromBounds(
  id: string,
  label: string,
  kind: BoxSpec['kind'],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number
): BoxSpec {
  return {
    id,
    label,
    kind,
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
    cz: (z0 + z1) / 2,
    hx: (x1 - x0) / 2,
    hy: (y1 - y0) / 2,
    hz: (z1 - z0) / 2
  };
}

/** 桥墩排架位置（X） */
export const BENT_X = [-26, 0, 26] as const;
/** 每排架两根立柱的 Z 位置 */
export const COLUMN_Z = [-8.4, 8.4] as const;
export const COLUMN_HALF = 0.9; // 1.8m 见方
export const CAP_HEIGHT = 1.0;
export const CAP_BOTTOM = DECK.bottom - CAP_HEIGHT; // 7.6
export const COLUMN_TOP = CAP_BOTTOM;

/** 全部参与遮挡的盒体（桥体 + 盖梁 + 立柱） */
export const OCCLUDERS: BoxSpec[] = [
  boxFromBounds('deck', '桥体底面', 'deck', DECK.xMin, DECK.xMax, DECK.bottom, DECK_TOP, DECK.zMin, DECK.zMax)
];

for (const bx of BENT_X) {
  OCCLUDERS.push(
    boxFromBounds(
      `cap-${bx}`,
      `桥墩盖梁 ${bx >= 0 ? '+' : ''}${bx}m`,
      'cap',
      bx - 1.2,
      bx + 1.2,
      CAP_BOTTOM,
      DECK.bottom,
      -9.3,
      9.3
    )
  );
  for (const bz of COLUMN_Z) {
    OCCLUDERS.push(
      boxFromBounds(
        `col-${bx}-${bz}`,
        `桥墩立柱 (${bx}, ${bz})`,
        'pier',
        bx - COLUMN_HALF,
        bx + COLUMN_HALF,
        0,
        COLUMN_TOP,
        bz - COLUMN_HALF,
        bz + COLUMN_HALF
      )
    );
  }
}

/** 可放置灯具的表面（用于射线拾取）：桥底平面 + 各桥墩盒体 */
export interface PlaceableSurface {
  kind: 'deck-plane' | 'box';
  mount: 'deck' | 'pier';
  label: string;
  /** deck-plane: 固定 y；box: BoxSpec */
  y?: number;
  box?: BoxSpec;
}

export const PLACE_SURFACES: PlaceableSurface[] = [
  { kind: 'deck-plane', mount: 'deck', label: '桥体底面', y: DECK.bottom },
  ...OCCLUDERS.filter((b) => b.kind !== 'deck').map((b) => ({
    kind: 'box' as const,
    mount: 'pier' as const,
    label: b.label,
    box: b
  }))
];

/** 篮球场区域（沿 X 长 28m，沿 Z 宽 14m） */
export const COURT = { xMin: -14, xMax: 14, zMin: -7, zMax: 7, name: '篮球场' } as const;

/** 停车位区域：南北两排，每排 24 个 2.5×5m 车位 */
export const PARKING = {
  xMin: -30,
  xMax: 30,
  rows: [
    { zMin: -20, zMax: -15, side: '南侧' },
    { zMin: 15, zMax: 20, side: '北侧' }
  ],
  stallWidth: 2.5,
  stallDepth: 5,
  countPerRow: 24,
  name: '停车位'
} as const;

export interface RectRegion {
  name: string;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  /** 设计目标平均照度 lux */
  targetAvg: number;
  /** 均匀度目标 U0 */
  targetU0: number;
}

export const REGIONS: RectRegion[] = [
  { name: '篮球场', xMin: COURT.xMin, xMax: COURT.xMax, zMin: COURT.zMin, zMax: COURT.zMax, targetAvg: 200, targetU0: 0.5 },
  {
    name: '停车位',
    xMin: PARKING.xMin,
    xMax: PARKING.xMax,
    zMin: -20,
    zMax: 20,
    targetAvg: 30,
    targetU0: 0.4
  }
];

/** 仿真网格参数（1m 步长，热力纹理双线性放大，实时拖拽流畅） */
export const GRID = {
  xMin: -40,
  xMax: 40,
  zMin: -26,
  zMax: 26,
  step: 1.0
} as const;

export const GLARE_GRID_STEP = 2.0;
export const EYE_HEIGHT = 1.6;

/** 安装高度允许范围（米） */
export const HEIGHT_MIN = 2.2;
export const HEIGHT_MAX = DECK.bottom + 0.6;

/** 世界坐标 -> 地面贴图画布坐标（统一比例尺，居中） */
export function makeGroundMapper(canvasW: number, canvasH: number) {
  const worldW = SITE.xMax - SITE.xMin;
  const worldD = SITE.zMax - SITE.zMin;
  const scale = Math.min(canvasW / worldW, canvasH / worldD);
  const ox = (canvasW - worldW * scale) / 2;
  const oy = (canvasH - worldD * scale) / 2;
  return {
    scale,
    /** 世界 x -> 画布 px */
    px(x: number) {
      return ox + (x - SITE.xMin) * scale;
    },
    /** 世界 z -> 画布 px（z 增大朝画布下方） */
    pz(z: number) {
      return oy + (z - SITE.zMin) * scale;
    },
    /** 米 -> 像素 */
    m(v: number) {
      return v * scale;
    },
    canvasW,
    canvasH
  };
}

export type GroundMapper = ReturnType<typeof makeGroundMapper>;
