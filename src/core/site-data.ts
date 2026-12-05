// 现地勘察数据 + 厂家产品目录（本题环境未随附原始照片/目录，
// 以下为按任务设定构造的一套自洽勘察成果：照片由 scripts/gen-assets.ts
// 依据同一地形/植被数据程序化渲染为 PNG，方位与机位与本文件一致）。

import type { NetProduct, PhotoRecord, RigState, VegFeature } from './types';

export const VEG_COLORS: Record<VegFeature['kind'], { label: string; color: string }> = {
  'canopy-broad': { label: '阔叶乔木树冠', color: '#3f9142' },
  'canopy-conifer': { label: '针叶乔木树冠', color: '#27634f' },
  'shrub-mesic': { label: '中生灌丛（荆条/酸枣）', color: '#93b23e' },
  'shrub-dry': { label: '旱生灌丛（柠条/蒿类）', color: '#c2a24d' },
  grass: { label: '高草/地被', color: '#7fa64e' },
};

export const VEGETATION: VegFeature[] = [
  // —— 东北关键灌木：2.5m 架高时冠顶顶起网面一道褶 ——
  {
    id: 'SH-07', name: '东北角灌木（荆条丛）', kind: 'shrub-mesic',
    x: 4.7, z: -3.42, height: 2.75, canopyBase: 0, rx: 1.05, rz: 0.95,
    color: '#93b23e', opacity: 0.46, photoIds: ['PH-03', 'PH-06'],
    note: '位于东北丘包前缘，灌丛顶高约 2.75m（地面高程约 2.14m），冠幅约 2.1×1.9m；PH-03 方位正对。',
    key: true,
  },
  // —— 网内/网缘其它植被：制造“重叠压实 / 离缝透空”关系 ——
  {
    id: 'SH-01', name: '中部西灌丛', kind: 'shrub-mesic',
    x: -3.2, z: 1.7, height: 1.5, canopyBase: 0, rx: 1.15, rz: 0.95,
    color: '#93b23e', opacity: 0.4, photoIds: ['PH-06'],
    note: '高约 1.5m，网面下方净空充足，属离缝透空区。',
  },
  {
    id: 'SH-02', name: '中东南灌丛', kind: 'shrub-mesic',
    x: 1.9, z: 2.7, height: 2.25, canopyBase: 0, rx: 1.2, rz: 1.0,
    color: '#8aa83c', opacity: 0.4, photoIds: ['PH-05', 'PH-06'],
    note: '高约 2.25m，冠梢与网面轻度搭接，形成正常压实接触（无褶）。',
  },
  {
    id: 'SH-03', name: '阵地南侧矮灌', kind: 'shrub-dry',
    x: -0.9, z: -1.3, height: 1.15, canopyBase: 0, rx: 0.9, rz: 0.75,
    color: '#c2a24d', opacity: 0.42, photoIds: ['PH-06'],
    note: '工事侧后方旱生矮灌，对网面无顶托。',
  },
  {
    id: 'GR-01', name: '中央高草片', kind: 'grass',
    x: 2.7, z: -0.7, height: 0.7, canopyBase: 0, rx: 2.1, rz: 1.5,
    color: '#7fa64e', opacity: 0.3, photoIds: ['PH-06'],
    note: '高草片，仅影响近地视线，不接触网面。',
  },
  {
    id: 'GR-02', name: '西侧高草片', kind: 'grass',
    x: -2.7, z: -0.5, height: 0.62, canopyBase: 0, rx: 1.8, rz: 1.4,
    color: '#7fa64e', opacity: 0.28, photoIds: ['PH-01', 'PH-06'],
    note: '高草/枯草地被。',
  },
  {
    id: 'SH-04', name: '东缘灌丛群', kind: 'shrub-mesic',
    x: 6.35, z: -2.1, height: 2.2, canopyBase: 0, rx: 1.35, rz: 1.1,
    color: '#93b23e', opacity: 0.44, photoIds: ['PH-04', 'PH-03'],
    note: '紧贴东缘支撑线外侧，冠梢与网缘轻度搭接，形成正常压实。',
  },
  {
    id: 'SH-05', name: '北缘灌丛带', kind: 'shrub-mesic',
    x: 1.1, z: -4.7, height: 2.05, canopyBase: 0, rx: 1.5, rz: 1.0,
    color: '#8aa83c', opacity: 0.42, photoIds: ['PH-02', 'PH-06'],
    note: '北缘外侧连续灌丛带，是网缘向北过渡的天然背景。',
  },
  {
    id: 'SH-06', name: '西北拐角灌丛', kind: 'shrub-dry',
    x: -6.3, z: -4.5, height: 2.3, canopyBase: 0, rx: 1.25, rz: 1.05,
    color: '#c2a24d', opacity: 0.44, photoIds: ['PH-02', 'PH-06'],
    note: 'Z1 支撑点旁旱生灌丛，杆基与灌丛交错。',
  },
  {
    id: 'SH-08', name: '东南缘灌丛', kind: 'shrub-mesic',
    x: 4.7, z: 4.7, height: 1.9, canopyBase: 0, rx: 1.2, rz: 1.0,
    color: '#93b23e', opacity: 0.4, photoIds: ['PH-05'],
    note: 'Z3 东南支撑点外侧。',
  },
  {
    id: 'SH-09', name: '西南缘灌丛', kind: 'shrub-dry',
    x: -4.9, z: 4.6, height: 1.7, canopyBase: 0, rx: 1.15, rz: 0.95,
    color: '#c2a24d', opacity: 0.4, photoIds: ['PH-05', 'PH-06'],
    note: 'Z4 西南支撑点外侧旱生灌丛。',
  },
  {
    id: 'SH-10', name: '中南矮灌', kind: 'shrub-mesic',
    x: -1.6, z: 2.9, height: 1.35, canopyBase: 0, rx: 1.0, rz: 0.85,
    color: '#8aa83c', opacity: 0.38, photoIds: ['PH-06'],
    note: '网内矮灌，顶部离网面约 1m，典型离缝透空。',
  },
  {
    id: 'SH-14', name: '西北网缘灌丛', kind: 'shrub-mesic',
    x: -3.6, z: -2.4, height: 2.6, canopyBase: 0, rx: 1.0, rz: 0.9,
    color: '#8fae3e', opacity: 0.44, photoIds: ['PH-02', 'PH-06'],
    note: 'Z1 内侧灌丛，冠顶与网面设计高差约 0.08m，网面顺势轻压冠面，属健康压实搭接。',
  },
  {
    id: 'SH-11', name: '东坡旱灌', kind: 'shrub-dry',
    x: 7.4, z: 2.7, height: 1.6, canopyBase: 0, rx: 1.2, rz: 1.0,
    color: '#c2a24d', opacity: 0.42, photoIds: ['PH-04'],
    note: '东侧坡面柠条灌丛，黄褐色调。',
  },
  {
    id: 'SH-12', name: '西坡旱灌', kind: 'shrub-dry',
    x: -7.5, z: -1.1, height: 1.5, canopyBase: 0, rx: 1.15, rz: 0.95,
    color: '#b59a4a', opacity: 0.42, photoIds: ['PH-01'],
    note: '西侧通道旁旱生灌丛。',
  },
  // —— 周边乔木：树冠作为背景遮挡与配色比对 ——
  {
    id: 'T-01', name: '西北大乔木（杨/榆）', kind: 'canopy-broad',
    x: -8.6, z: -6.2, height: 7.5, canopyBase: 3.0, rx: 3.0, rz: 2.8,
    color: '#3f9142', opacity: 0.34, photoIds: ['PH-02', 'PH-06'],
    note: '阵地西北侧背景大树，冠层深绿，是主网林地色的主要比对对象。',
  },
  {
    id: 'T-02', name: '西侧乔木', kind: 'canopy-broad',
    x: -9.6, z: 1.8, height: 6.4, canopyBase: 2.8, rx: 2.8, rz: 2.6,
    color: '#3a8a3e', opacity: 0.34, photoIds: ['PH-01'],
    note: 'PH-01 东向照片主体背景树。',
  },
  {
    id: 'T-03', name: '东南乔木', kind: 'canopy-broad',
    x: 8.6, z: 6.2, height: 6.8, canopyBase: 3.0, rx: 2.9, rz: 2.7,
    color: '#4a9c46', opacity: 0.34, photoIds: ['PH-05'],
    note: '东南坡下部乔木，PH-05 西北望画面右侧。',
  },
  {
    id: 'T-04', name: '东北远树（针叶）', kind: 'canopy-conifer',
    x: 10.8, z: -8.6, height: 8.2, canopyBase: 3.4, rx: 3.2, rz: 3.0,
    color: '#27634f', opacity: 0.32, photoIds: ['PH-03'],
    note: '东北方位远景针叶树，深墨绿色，构成 PH-03 背景。',
  },
  {
    id: 'T-05', name: '北侧林缘乔木', kind: 'canopy-broad',
    x: -1.2, z: -9.8, height: 7.0, canopyBase: 3.0, rx: 3.0, rz: 2.8,
    color: '#357f3a', opacity: 0.34, photoIds: ['PH-02'],
    note: '北侧林缘，PH-02 南向照片的框景树。',
  },
  {
    id: 'T-07', name: '东侧乔木', kind: 'canopy-broad',
    x: 9.8, z: -0.6, height: 6.0, canopyBase: 2.6, rx: 2.6, rz: 2.4,
    color: '#43913f', opacity: 0.34, photoIds: ['PH-04'],
    note: '东侧近景乔木。',
  },
  {
    id: 'T-08', name: '西南乔木', kind: 'canopy-broad',
    x: -8.8, z: 7.6, height: 6.6, canopyBase: 2.8, rx: 2.8, rz: 2.6,
    color: '#3c8740', opacity: 0.32, photoIds: ['PH-05', 'PH-06'],
    note: '西南侧背景树。',
  },
  {
    id: 'T-09', name: '南侧乔木', kind: 'canopy-broad',
    x: 1.5, z: 9.6, height: 7.2, canopyBase: 3.0, rx: 3.0, rz: 2.8,
    color: '#46964a', opacity: 0.32, photoIds: ['PH-05'],
    note: '南侧坡下乔木。',
  },
];

export const PHOTOS: PhotoRecord[] = [
  {
    id: 'PH-01', file: 'photos/PH-01.png', title: 'P01 西侧通道 · 东望',
    station: { x: -12.5, z: 0.5, eyeHeight: 1.65 }, azDeg: 92, pitchDeg: -3,
    time: '2026-11-28 09:52', weather: '晴间多云，微风',
    lighting: '上午侧光，太阳方位 158°、高度角 30°；西坡灌丛受光均匀，树冠明暗分明',
    sunAzDeg: 158, sunElDeg: 30, features: ['T-02', 'SH-12', 'GR-02'],
    caption: '西侧通道向东拍摄：T-02 乔木冠层与 SH-12 旱生灌丛沿坡分布，坡向东南。',
  },
  {
    id: 'PH-02', file: 'photos/PH-02.png', title: 'P02 北侧林缘 · 南望',
    station: { x: 0.5, z: -13.2, eyeHeight: 1.7 }, azDeg: 178, pitchDeg: -2,
    time: '2026-11-28 10:05', weather: '晴间多云',
    lighting: '接近顶侧光，太阳方位 162°、高度角 32°；林缘树冠顶部亮、林下暗',
    sunAzDeg: 162, sunElDeg: 32, features: ['T-05', 'T-01', 'SH-05', 'SH-06'],
    caption: '北侧林缘向南拍摄：T-05 等乔木形成林缘线，SH-05/SH-06 灌丛带接网区北缘。',
  },
  {
    id: 'PH-03', file: 'photos/PH-03.png', title: 'P03 南侧 · 北望东北灌丛',
    station: { x: 0.8, z: 8.6, eyeHeight: 1.7 }, azDeg: 18, pitchDeg: -3.5,
    time: '2026-11-28 10:42', weather: '晴，能见度良好',
    lighting: '顺侧光，太阳方位 168°、高度角 34°；SH-07 迎光面呈黄绿、背光面深绿，冠顶轮廓清晰',
    sunAzDeg: 168, sunElDeg: 34, features: ['SH-07', 'SH-04', 'T-04'],
    caption: '★ 褶皱复核照片：方位 018° 正对东北角 SH-07 荆条丛。2.5m 架高时灌顶高出网面，网面被顶起一道褶。',
    key: true,
  },
  {
    id: 'PH-04', file: 'photos/PH-04.png', title: 'P04 东侧 · 西望',
    station: { x: 12.6, z: -1.5, eyeHeight: 1.6 }, azDeg: 272, pitchDeg: -3,
    time: '2026-11-28 11:05', weather: '晴',
    lighting: '西侧顺光偏侧（太阳在左后方），太阳方位 172°、高度角 36°；东侧灌丛色块饱和',
    sunAzDeg: 172, sunElDeg: 36, features: ['T-07', 'SH-04', 'SH-11'],
    caption: '东侧向西拍摄：T-07 乔木与 SH-04 东缘灌丛、SH-11 东坡旱灌的层次关系。',
  },
  {
    id: 'PH-05', file: 'photos/PH-05.png', title: 'P05 东南坡 · 西北望',
    station: { x: 9.5, z: 9.8, eyeHeight: 1.8 }, azDeg: 315, pitchDeg: -5,
    time: '2026-11-28 11:20', weather: '晴',
    lighting: '顺光，太阳方位 178°、高度角 38°；坡面起伏与坡向（东南）阴影清楚',
    sunAzDeg: 178, sunElDeg: 38, features: ['T-03', 'SH-08', 'SH-09', 'T-08'],
    caption: '东南坡向西北俯拍：地形高差与坡向直观，T-03 及东南缘灌丛为网面下坡侧背景。',
  },
  {
    id: 'PH-06', file: 'photos/PH-06.png', title: 'P06 西北制高点 · 阵地全景',
    station: { x: -12.5, z: -10.5, eyeHeight: 2.2 }, azDeg: 130, pitchDeg: -6,
    time: '2026-11-28 11:35', weather: '晴间多云',
    lighting: '高位顺侧光，太阳方位 182°、高度角 39°；全场植被色块与地形关系一览',
    sunAzDeg: 182, sunElDeg: 39,
    features: ['SH-07', 'T-01', 'T-05', 'T-03', 'SH-01', 'GR-01'],
    caption: '西北制高点全景：阵地、四角支撑线与周边树冠/灌丛/坡面的整体配置。',
    key: true,
  },
];

export const CATALOG: NetProduct[] = [
  {
    id: 'NET-WD90', brand: '鼎峰伪装材料厂', name: 'GF-Ⅲ 林地型多波段伪装网',
    category: '主网', patternKey: 'woodland',
    palette: ['#2e4023', '#3d5a2c', '#5c7433', '#8a6f3d', '#6b7f3a'],
    baseColor: '#46592e', shadeRate: 0.9, moduleM: 2.0, widthM: 6.0, lengthM: 12.0,
    weightGsm: 420, spectralBands: ['可见光', '近红外', '热红外（低发射）'],
    patchScaleM: 1.6,
    description: '林地大斑块图案，标称遮光率 90%，幅宽 6m，2m 模数拼幅，网孔带切边。',
    improvement: '主图案绿色占比与本场阔叶冠接近，但黄绿斑块（#93b23e 类）占比偏低；建议增加 10% 中黄绿斑块并把斑块尺度向 1.2~1.4m 收敛，以匹配 SH-07 等中生灌丛的细碎冠面。',
  },
  {
    id: 'NET-WD96', brand: '鼎峰伪装材料厂', name: 'GF-Ⅳ 林地加密型伪装网',
    category: '加密层', patternKey: 'woodland-dense',
    palette: ['#26361d', '#334a24', '#4a612c', '#77603a', '#586e30'],
    baseColor: '#3a4d27', shadeRate: 0.96, moduleM: 1.5, widthM: 6.0, lengthM: 12.0,
    weightGsm: 560, spectralBands: ['可见光', '近红外', '热红外'],
    patchScaleM: 1.1,
    description: '加密叠层专用，双层织构 + 加密切花，标称遮光率 96%，1.5m 拼幅模数。',
    improvement: '加密层遮光能力充足，叠搭 0.6~0.9m 偏移后可盖住主网拼缝；建议出厂增加 0.3m 宽搭接边并标注搭接方向。',
  },
  {
    id: 'NET-OS85', brand: '塞北防护器材公司', name: 'GF-Ⅱ 橄榄灌丛型伪装网',
    category: '主网', patternKey: 'olive-scrub',
    palette: ['#5c5a2e', '#7a7438', '#9c8a45', '#6e5a30', '#8f9448'],
    baseColor: '#6b6a38', shadeRate: 0.85, moduleM: 2.0, widthM: 5.5, lengthM: 11.0,
    weightGsm: 380, spectralBands: ['可见光', '近红外'],
    patchScaleM: 0.9,
    description: '橄榄-黄褐色细碎灌丛图案，遮光率 85%，对旱生灌丛（SH-03/06/11/12）配色更接近。',
    improvement: '黄褐色调与东坡旱灌匹配好，但整体偏亮、遮光率偏低，单独使用在 2.5m 高度露缝明显；建议提高深色底占比至 55% 并升级近红外反射率一致性。',
  },
  {
    id: 'NET-MS94', brand: '华障科技', name: 'GF-Ⅴ 全谱多光谱加密网',
    category: '加密层', patternKey: 'multispectral',
    palette: ['#1f2a1c', '#2c3a26', '#3d4f33', '#4d5c3a', '#232d20'],
    baseColor: '#2c3a26', shadeRate: 0.94, moduleM: 1.5, widthM: 6.0, lengthM: 12.0,
    weightGsm: 610, spectralBands: ['可见光', '近红外', '短波红外', '热红外'],
    patchScaleM: 1.3,
    description: '全谱段加密网，深绿低可见度图案，遮光率 94%，用于第三层补缝与多光谱对抗。',
    improvement: '深色调与针叶树 T-04 背景匹配好；但对黄绿中生灌丛偏暗，建议提供“林地-灌丛双面”或在第三层局部加挂黄绿切花块。',
  },
];

export function getProduct(id: string): NetProduct {
  return CATALOG.find((p) => p.id === id) ?? CATALOG[0];
}

/** 初始工况：H=2.5m、朝向 90°（长边东西向）、四层? 不——主网 + 两层未启用加密 */
export function createInitialState(): RigState {
  return {
    heightM: 2.5,
    tiltDeg: 0,
    yawDeg: 90,
    widthM: 11.2,
    depthM: 7.6,
    drapeM: 0.22,
    supports: [
      { id: 'Z1', name: 'Z1 西北支撑点', role: 'NW', u: 0, v: 0, x: -5.2, z: -3.6, heightOffset: 0 },
      { id: 'Z2', name: 'Z2 东北支撑点', role: 'NE', u: 1, v: 0, x: 5.6, z: -3.8, heightOffset: 0 },
      { id: 'Z3', name: 'Z3 东南支撑点', role: 'SE', u: 1, v: 1, x: 5.4, z: 3.8, heightOffset: 0 },
      { id: 'Z4', name: 'Z4 西南支撑点', role: 'SW', u: 0, v: 1, x: -5.4, z: 3.6, heightOffset: 0 },
    ],
    primaryProductId: 'NET-WD90',
    layers: [
      {
        id: 'L1', name: '第 1 层 · 主网', productId: 'NET-WD90', enabled: true,
        offsetU: 0, offsetV: 0, rotDeg: 0, opacity: 1, order: 1,
      },
      {
        id: 'L2', name: '第 2 层 · 林地加密', productId: 'NET-WD96', enabled: false,
        offsetU: 0.9, offsetV: 0.55, rotDeg: 2.5, opacity: 1, order: 2,
      },
      {
        id: 'L3', name: '第 3 层 · 全谱加密', productId: 'NET-MS94', enabled: false,
        offsetU: -0.7, offsetV: 0.8, rotDeg: -3, opacity: 1, order: 3,
      },
    ],
    showVegBlocks: true,
    showAnalysis: true,
    showHeatmap: false,
    showPhotoFrustums: true,
    showGrid: true,
    showTerrain: true,
    foldAccent: true,
    activePhotoId: null,
    cameraView: 'persp',
    workflowStep: 3,
    rev: 0,
  };
}

/** 引导推演的“事故工况”复位：Z2 在原始位置、只挂主网、H=2.5 */
export function createScenarioStartState(): RigState {
  const s = createInitialState();
  s.workflowStep = 3;
  s.layers = s.layers.map((l) => ({ ...l, enabled: l.order === 1 }));
  s.activePhotoId = null;
  s.cameraView = 'persp';
  s.showHeatmap = false;
  return s;
}

/** 规定动作：Z2 东北支撑点向南移动 0.6m（x 不变，z +0.6） */
export function applyZ2SouthShift(state: RigState, meters = 0.6): RigState {
  return {
    ...state,
    supports: state.supports.map((p) =>
      p.id === 'Z2' ? { ...p, z: p.z + meters } : p,
    ),
    rev: state.rev + 1,
  };
}

export const WORKFLOW_STEPS = [
  { id: 'survey', title: '勘察建模', desc: '照片方位/光照建档，地形与植被立起来' },
  { id: 'catalog', title: '选网入景', desc: '厂家目录选品，图案与遮光率随产品带入' },
  { id: 'rig', title: '挂设调参', desc: '支撑点挂网，拖高度、调倾角与朝向' },
  { id: 'fold', title: '遮挡复核', desc: 'H=2.5m 发现 NE 灌木顶起褶' },
  { id: 'photo', title: '照片对位', desc: '翻 PH-03（方位 050°）核对现场' },
  { id: 'shift', title: '支撑调整', desc: 'Z2 南移 0.6m 再看，褶痕消除' },
  { id: 'layers', title: '加密补缝', desc: '逐层加挂第 2、3 层，热力看补缝' },
  { id: 'deliver', title: '出图交付', desc: '落成布置图 + 植被匹配结论交厂家' },
] as const;
