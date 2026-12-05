// 阵地伪装网布置推演台 —— 领域类型定义
// 坐标约定（全场统一）：x = 东，y = 高程（米），z = 南（故正北为 -z）。
// 方位角 azimuth：自正北顺时针量取，0°=北，90°=东，180°=南，270°=西。

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 地形测量网格（现地地形测量数据） */
export interface TerrainSurvey {
  siteName: string;
  surveyDate: string;
  surveyTeam: string;
  instrument: string;
  grid: { x0: number; z0: number; dx: number; dz: number; nx: number; nz: number };
  /** heights[iz][ix]：高程 y（米） */
  heights: number[][];
  datumY: number;
  slope: {
    aspectDeg: number;
    avgSlopeDeg: number;
    maxSlopeDeg: number;
    note: string;
  };
  closureErrorMm: number;
}

export type VegKind =
  | 'canopy-broad' // 阔叶乔木树冠
  | 'canopy-conifer' // 针叶乔木树冠
  | 'shrub-mesic' // 中生灌木（荆条/酸枣类）
  | 'shrub-dry' // 旱生灌木（柠条/蒿类）
  | 'grass'; // 高草/地被

/** 现地植被要素：在场景中以有色半透明体积块表达 */
export interface VegFeature {
  id: string;
  name: string;
  kind: VegKind;
  x: number;
  z: number;
  /** 冠顶距所在地面的高度（米） */
  height: number;
  /** 冠层下缘距地面高度（乔木有树干；灌木为 0） */
  canopyBase: number;
  /** 冠幅水平半径（米） */
  rx: number;
  rz: number;
  /** 半透明块颜色（CSS hex） */
  color: string;
  opacity: number;
  /** 关联勘察照片 id */
  photoIds: string[];
  note: string;
  /** 关键叙事对象（东北角褶皱诱因 SH-07） */
  key?: boolean;
}

/** 现地勘察照片记录（含拍摄方位、机位高度、光照条件） */
export interface PhotoRecord {
  id: string;
  file: string;
  title: string;
  station: { x: number; z: number; eyeHeight: number };
  /** 镜头朝向方位角（度，自正北顺时针） */
  azDeg: number;
  pitchDeg: number;
  time: string;
  weather: string;
  lighting: string;
  sunAzDeg: number;
  sunElDeg: number;
  /** 照片中可见的植被要素 id */
  features: string[];
  caption: string;
  /** 流程关键对照照片 */
  key?: boolean;
}

/** 厂家产品目录中的伪装网产品 */
export interface NetProduct {
  id: string;
  brand: string;
  name: string;
  category: '主网' | '加密层';
  /** 图案生成器 key */
  patternKey: 'woodland' | 'woodland-dense' | 'olive-scrub' | 'multispectral';
  /** 图案色块调色板（由产品带进来） */
  palette: string[];
  baseColor: string;
  /** 遮光率 0~1（产品标称） */
  shadeRate: number;
  /** 拼幅模数（米），决定拼缝网格 */
  moduleM: number;
  widthM: number;
  lengthM: number;
  weightGsm: number;
  spectralBands: string[];
  /** 斑块特征尺度（米），用于与现地植被比对 */
  patchScaleM: number;
  /** 网孔开孔率（= 1 - 遮光率 的织物几何近似） */
  description: string;
  /** 厂家选型改进备注（匹配结论用） */
  improvement: string;
}

/** 支撑点（网面锚固点 / 立杆位） */
export interface SupportPoint {
  id: string;
  name: string;
  role: 'NW' | 'NE' | 'SE' | 'SW';
  /** 在网面参数网格中的位置（u: 西→东, v: 北→南） */
  u: number;
  v: number;
  x: number;
  z: number;
  /** 杆顶相对“架设高度”基准的修正（米），用于逐点调高 */
  heightOffset: number;
}

/** 加密层（一叠一层） */
export interface LayerState {
  id: string;
  name: string;
  productId: string;
  enabled: boolean;
  /** 相对主网沿网面 U/V 向的叠搭偏移（米） */
  offsetU: number;
  offsetV: number;
  /** 层间旋转（度） */
  rotDeg: number;
  /** 显示不透明度 */
  opacity: number;
  /** 叠层顺序（1 为主网） */
  order: number;
}

/** 推演台全部可调状态 */
export interface RigState {
  heightM: number;
  tiltDeg: number;
  /** 网面长边（U 向）方位角 */
  yawDeg: number;
  widthM: number;
  depthM: number;
  drapeM: number;
  supports: SupportPoint[];
  primaryProductId: string;
  layers: LayerState[];
  // 显示开关
  showVegBlocks: boolean;
  showAnalysis: boolean;
  showHeatmap: boolean;
  showPhotoFrustums: boolean;
  showGrid: boolean;
  showTerrain: boolean;
  foldAccent: boolean;
  // 交互/流程
  activePhotoId: string | null;
  cameraView: 'persp' | 'top' | 'photo';
  workflowStep: number;
  /** 场景版本号：每次参数变化递增，驱动场景重建 */
  rev: number;
}

/** 单个植被要素的碰撞/褶皱评估结果 */
export interface FoldEvent {
  vegId: string;
  vegName: string;
  x: number;
  z: number;
  /** 冠顶相对设计网面的侵入量（米，>0 表示顶网） */
  penetrationM: number;
  /** 褶皱脊幅（米） */
  ridgeAmpM: number;
  /** 褶皱脊方向（水平面单位向量） */
  ridgeDir: { x: number; z: number };
  /** 网面是否覆盖该要素平面位置 */
  covered: boolean;
  /** 状态：fold=顶起褶 / contact=正常贴合压实 / clear=避让离缝 */
  status: 'fold' | 'contact' | 'clear';
}

/** manifold 布尔分析得到的网-植被重叠（压实）结果 */
export interface CompactionResult {
  vegId: string;
  overlapVolumeM3: number;
  contactAreaM2: number;
  /** 交集网格（用于场景高亮压实区），位置为 world xyz */
  positions: Float32Array | null;
  indices: Uint32Array | null;
}

/** 叠层补缝分析结果 */
export interface LayerCoverage {
  layerId: string;
  name: string;
  productId: string;
  shadeRate: number;
  /** 几何面板覆盖率（不含网孔） */
  panelCoverage: number;
  /** 该层拼缝总长（米） */
  seamLengthM: number;
  /** 叠到该层后的综合有效遮光率 */
  stackShade: number;
  /** 残余露缝率（热力图均值，0~1） */
  exposure: number;
}

export interface AnalysisResult {
  ready: boolean;
  computeMs: number;
  folds: FoldEvent[];
  compactions: CompactionResult[];
  layerCoverage: LayerCoverage[];
  /** 露缝热力图：行=v(0..1) 列=u(0..1)，值=残余透空率 0..1 */
  heat: { nu: number; nv: number; values: Float32Array };
  /** 关键叙事指标 */
  headline: {
    foldCount: number;
    maxPenetrationM: number;
    totalCompactionVolumeM3: number;
    finalShadeRate: number;
    seamExposurePct: number;
  };
}
