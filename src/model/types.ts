/** 基础数据模型:镜头 / 部件 / 标注 / 音位 / 相机关键点 */

export interface Vec {
  x: number;
  y: number;
}

/** 全局部件定义:同一部件可出现在多个镜头,名称改动全镜头同步(功能7) */
export interface PartDef {
  id: string;
  name: string;        // 部件名称,如「琴筒」
  dims: string;        // 尺寸说明,如「长 130mm × 宽 95mm」
  color: string;       // 轮廓显示色
}

/** 镜头内某个部件的实例:轮廓 + 锚点(世界坐标,即帧画面坐标) */
export interface ShotPart {
  id: string;
  partId: string;          // 指向 PartDef
  outline: Vec[];          // 多边形轮廓
  anchors: Anchor[];       // 标注锚点,绑定在部件上(功能5)
}

export interface Anchor {
  id: string;
  pos: Vec;                // 世界坐标
  label?: string;
}

/** 相机推拉关键点(功能5) */
export interface CameraKeyframe {
  t: number;               // 0..1 镜头时间
  zoom: number;            // 缩放倍率
  center: Vec;             // 取景中心(世界坐标)
}

export interface Shot {
  id: string;
  name: string;
  frameImage: string | null;  // dataURL,帧画面
  frameWidth: number;
  frameHeight: number;
  parts: ShotPart[];
  annotations: Annotation[];
  pitchNotes: PitchNote[];
  camera: CameraKeyframe[];   // 至少含 t=0 与 t=1
}

export type AnnotationKind = 'part' | 'note';

export interface Annotation {
  id: string;
  shotId: string;
  partId: string;            // 指向 PartDef
  anchorId: string;          // 引线终点锚点
  kind: AnnotationKind;
  /** 文字块中心(世界坐标)。由自动排版给出,可拖动 */
  pos: Vec;
  /** 手动拖动后置 true,镜头运动时仍参与避让重排 */
  manual: boolean;
  /** 让位提示:因避让从 displacedFrom 移到 pos(功能6) */
  displacedFrom: Vec | null;
  leader: Vec[];             // 引线折点(世界坐标),由路由算法生成
}

/** 音位说明:按弦位排成一列(功能4) */
export interface PitchNote {
  id: string;
  stringIndex: number;   // 第几弦(列内排序依据)
  degree: string;        // 音位,如「1(do)」
  text: string;          // 说明文字
  pos: Vec;              // 世界坐标(列内自动排布,可整列拖动)
}

export type ToolMode =
  | 'select'      // 选择/拖动文字块
  | 'outline'     // 勾勒部件轮廓
  | 'anchor'      // 添加锚点
  | 'annotate'    // 点击锚点放置标注
  | 'pan';        // 平移画布

export interface WhitespaceRegion {
  rect: { x: number; y: number; w: number; h: number };
  area: number;
}
