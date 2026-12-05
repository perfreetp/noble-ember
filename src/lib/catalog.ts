// 灯具目录与配光曲线库
import type { CatalogModel, PhotometricCurve, CurveId, Lamp, ProjectState } from './types';
import { DECK, BENT_X, COLUMN_Z, COLUMN_HALF } from './geometry';

export const CURVES: Record<CurveId, PhotometricCurve> = {
  narrow: {
    id: 'narrow',
    name: '窄光束 聚光型',
    short: '窄光',
    defaultBeam: 24,
    desc: '光束集中、中心强度高，适合桥墩立面投光与远距离照射。',
    // u = θ / (光束全角/2)；u=1 即 50% 光强的光束边缘
    profile: [
      { u: 0, rel: 1 }, { u: 0.2, rel: 0.98 }, { u: 0.4, rel: 0.9 },
      { u: 0.6, rel: 0.72 }, { u: 0.8, rel: 0.58 }, { u: 1.0, rel: 0.5 },
      { u: 1.2, rel: 0.3 }, { u: 1.4, rel: 0.13 }, { u: 1.7, rel: 0.03 }, { u: 2.2, rel: 0 }
    ]
  },
  medium: {
    id: 'medium',
    name: '中光束 泛光型',
    short: '中光',
    defaultBeam: 45,
    desc: '均匀泛光，桥底常规照明主力配光。',
    profile: [
      { u: 0, rel: 1 }, { u: 0.2, rel: 0.98 }, { u: 0.4, rel: 0.9 },
      { u: 0.6, rel: 0.74 }, { u: 0.8, rel: 0.6 }, { u: 1.0, rel: 0.5 },
      { u: 1.2, rel: 0.32 }, { u: 1.5, rel: 0.12 }, { u: 1.8, rel: 0.03 }, { u: 2.3, rel: 0 }
    ]
  },
  wide: {
    id: 'wide',
    name: '宽光束 均匀型',
    short: '宽光',
    defaultBeam: 80,
    desc: '大角度铺光，覆盖面积大、中心与边缘落差小，适合球场与车位。',
    profile: [
      { u: 0, rel: 1 }, { u: 0.25, rel: 0.97 }, { u: 0.5, rel: 0.88 },
      { u: 0.75, rel: 0.72 }, { u: 1.0, rel: 0.5 }, { u: 1.25, rel: 0.3 },
      { u: 1.5, rel: 0.12 }, { u: 1.8, rel: 0.04 }, { u: 2.3, rel: 0 }
    ]
  },
  batwing: {
    id: 'batwing',
    name: '蝙蝠翼 道路型',
    short: '蝙蝠翼',
    defaultBeam: 110,
    desc: '峰值偏离光轴的蝙蝠翼配光，沿车道/车位带形成均匀光带，控制眩光。',
    profile: [
      { u: 0, rel: 0.52 }, { u: 0.2, rel: 0.66 }, { u: 0.4, rel: 0.86 },
      { u: 0.6, rel: 0.98 }, { u: 0.72, rel: 1 }, { u: 0.85, rel: 0.9 },
      { u: 1.0, rel: 0.5 }, { u: 1.2, rel: 0.22 }, { u: 1.5, rel: 0.06 },
      { u: 1.8, rel: 0.015 }, { u: 2.3, rel: 0 }
    ]
  },
  asymmetric: {
    id: 'asymmetric',
    name: '非对称 偏配光',
    short: '非对称',
    defaultBeam: 60,
    desc: '单侧截断的非对称配光，贴桥墩/桥边安装时把光投向场地内侧，减少溢散与眩光。',
    profile: [
      { u: 0, rel: 0.9 }, { u: 0.2, rel: 1 }, { u: 0.4, rel: 0.96 },
      { u: 0.6, rel: 0.8 }, { u: 0.8, rel: 0.62 }, { u: 1.0, rel: 0.5 },
      { u: 1.2, rel: 0.28 }, { u: 1.5, rel: 0.1 }, { u: 1.8, rel: 0.02 }, { u: 2.3, rel: 0 }
    ]
  }
};

export const CURVE_LIST: PhotometricCurve[] = Object.values(CURVES);

export const CATALOG: CatalogModel[] = [
  {
    id: 'fl-200-wide',
    name: '桥底LED泛光灯 FL-200W',
    brand: '光桥 OptiBridge',
    powerW: 200,
    efficacy: 130,
    cct: 5000,
    curveId: 'wide',
    beamAngle: 80,
    lensArea: 0.18,
    price: 1280,
    bodyColor: '#2b3138',
    desc: '200W 宽光束，桥底球场/广场主力灯，IP66。'
  },
  {
    id: 'fl-150-med',
    name: 'LED泛光灯 FL-150W',
    brand: '光桥 OptiBridge',
    powerW: 150,
    efficacy: 125,
    cct: 4500,
    curveId: 'medium',
    beamAngle: 45,
    lensArea: 0.14,
    price: 980,
    bodyColor: '#33393f',
    desc: '150W 中光束，通用桥底照明，性价比高。'
  },
  {
    id: 'sp-100-narrow',
    name: '桥墩投光射灯 SP-100W',
    brand: '耀石 LumaStone',
    powerW: 100,
    efficacy: 120,
    cct: 4000,
    curveId: 'narrow',
    beamAngle: 24,
    lensArea: 0.09,
    price: 860,
    bodyColor: '#23272d',
    desc: '100W 窄光束，桥墩立面与远距离补光。'
  },
  {
    id: 'rd-120-bat',
    name: '道路蝙蝠翼灯 RD-120W',
    brand: '恒路 RoadLux',
    powerW: 120,
    efficacy: 140,
    cct: 4000,
    curveId: 'batwing',
    beamAngle: 110,
    lensArea: 0.16,
    price: 760,
    bodyColor: '#2e343b',
    desc: '120W 蝙蝠翼配光，车位通道均匀光带、低眩光。'
  },
  {
    id: 'as-180-asym',
    name: '桥边非对称投光灯 AS-180W',
    brand: '光桥 OptiBridge',
    powerW: 180,
    efficacy: 132,
    cct: 5000,
    curveId: 'asymmetric',
    beamAngle: 60,
    lensArea: 0.16,
    price: 1120,
    bodyColor: '#2a2f36',
    desc: '180W 非对称偏配光，贴桥边/桥墩向场地内侧投光。'
  }
];

export const CATALOG_MAP: Record<string, CatalogModel> = Object.fromEntries(
  CATALOG.map((m) => [m.id, m])
);

export const CCT_COLORS: Record<number, string> = {
  3000: '#ffb46b',
  4000: '#ffe3b3',
  4500: '#fff0d6',
  5000: '#f4f8ff',
  5700: '#eaf2ff',
  6500: '#dce9ff'
};

export function cctToRgb(cct: number): [number, number, number] {
  // 近似黑体色温 -> sRGB
  const t = cct / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return [cl(r) / 255, cl(g) / 255, cl(b) / 255];
}

let codeSeq = 0;
export function nextLampCode(lamps: Lamp[]): string {
  let max = 0;
  for (const l of lamps) {
    const m = /L-(\d+)/.exec(l.code);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  codeSeq = Math.max(codeSeq, max);
  codeSeq += 1;
  return `L-${String(codeSeq).padStart(2, '0')}`;
}

/** 由目录型号创建一盏灯，落在指定表面点 */
export function createLampFromModel(
  model: CatalogModel,
  hit: { x: number; y: number; z: number; mount: 'deck' | 'pier'; mountLabel: string; nx: number; ny: number; nz: number },
  lamps: Lamp[]
): Lamp {
  const code = nextLampCode(lamps);
  // 默认朝向：桥底灯垂直向下；桥墩灯沿面法线略微下俯
  let aimAz = 0;
  let aimTilt = 0;
  if (hit.mount === 'pier') {
    // 法线水平分量方向 -> 方位角（我们的约定 az: 0=+Z, 顺时针朝 +X）
    const nx = hit.nx;
    const nz = hit.nz;
    aimAz = (Math.atan2(nx, nz) * 180) / Math.PI;
    aimTilt = 25; // 向下俯 25°
  }
  return {
    id: `lamp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    code,
    modelId: model.id,
    x: hit.x,
    y: hit.y,
    z: hit.z,
    mount: hit.mount,
    mountLabel: hit.mountLabel,
    powerW: model.powerW,
    beamAngle: model.beamAngle,
    curveId: model.curveId,
    cct: model.cct,
    efficacy: model.efficacy,
    lensArea: model.lensArea,
    aimAz: ((aimAz % 360) + 360) % 360,
    aimTilt,
    enabled: true
  };
}

/** 初始示例工程：桥下球场 + 车位的一组已布灯具（粗调方案，留有可调优的眩光/均匀度问题） */
export function buildSeedProject(): ProjectState {
  const lamps: Lamp[] = [];
  let seq = 0;
  const add = (
    modelId: string,
    x: number,
    y: number,
    z: number,
    mount: 'deck' | 'pier',
    mountLabel: string,
    aimAz: number,
    aimTilt: number,
    override?: Partial<Lamp>
  ): Lamp => {
    seq += 1;
    const model = CATALOG_MAP[modelId];
    const lamp: Lamp = {
      id: `seed-L${String(seq).padStart(2, '0')}`,
      code: `L-${String(seq).padStart(2, '0')}`,
      modelId,
      x, y, z, mount, mountLabel,
      powerW: model.powerW,
      beamAngle: model.beamAngle,
      curveId: model.curveId,
      cct: model.cct,
      efficacy: model.efficacy,
      lensArea: model.lensArea,
      aimAz: ((aimAz % 360) + 360) % 360,
      aimTilt,
      enabled: true,
      ...override
    };
    lamps.push(lamp);
    return lamp;
  };

  // 篮球场上方 4 盏宽光 200W（桥底 y=8.35），方位指向球场中心、小俯角靠宽光束叠光
  const courtSpots: Array<[number, number]> = [
    [-9, -5], [9, -5], [-9, 5], [9, 5]
  ];
  for (const [x, z] of courtSpots) {
    const az = (Math.atan2(-x, -z) * 180) / Math.PI;
    add('fl-200-wide', x, DECK.bottom - 0.25, z, 'deck', '桥体底面', az, 12);
  }

  // 南北车位排各 3 盏蝙蝠翼 120W，沿桥底边缘布置；小俯角让蝙蝠翼偏峰扫向车位带
  const parkX = [-22, -4, 20];
  for (const x of parkX) {
    add('rd-120-bat', x, DECK.bottom - 0.3, -8.8, 'deck', '桥体底面(南侧边缘)', 180, 10);
  }
  for (const x of parkX) {
    add('rd-120-bat', x, DECK.bottom - 0.3, 8.8, 'deck', '桥体底面(北侧边缘)', 0, 10);
  }

  // 中间排架两根立柱内侧各一盏非对称灯（140W），向球场投光——是初始方案的主要眩光源
  add('as-180-asym', BENT_X[1], 5.2, COLUMN_Z[0] + COLUMN_HALF + 0.25, 'pier', '桥墩立柱 (0, -8.4) 内侧', 0, 32, {
    powerW: 140
  });
  add('as-180-asym', BENT_X[1], 5.2, COLUMN_Z[1] - COLUMN_HALF - 0.25, 'pier', '桥墩立柱 (0, 8.4) 内侧', 180, 32, {
    powerW: 140
  });

  return { name: '滨江桥下夜间照明 · 初始布点', lamps, rev: 1 };
}
