// PlayCanvas 三维场景封装：桥体/场地/灯具渲染、热力与眩光图层、
// 射线拾取、灯具移动/转向/升降操纵、轨道相机与预设视角。
import * as pc from 'playcanvas';
import type { Lamp, ProjectState, SimResult, SurfaceHit } from '../lib/types';
import { OCCLUDERS, DECK, SITE, HEIGHT_MIN, HEIGHT_MAX, GLARE_GRID_STEP, GRID } from '../lib/geometry';
import { aimDirection } from '../lib/photometry';
import { cctToRgb, CATALOG_MAP } from '../lib/catalog';
import { buildGroundCanvas } from './groundTexture';
import { luxColor, luxAlpha } from '../lib/simulation';

export interface LabelScreen {
  id: string;
  code: string;
  x: number;
  y: number;
  visible: boolean;
  selected: boolean;
  mount: string;
}

export interface SceneCallbacks {
  onSelect: (id: string | null) => void;
  onPatch: (id: string, patch: Partial<Lamp>) => void;
  onPlace: (modelId: string, hit: SurfaceHit) => void;
  onPlaceMiss?: () => void;
  onDragChange?: (dragging: boolean) => void;
}

interface LampView {
  id: string;
  anchor: pc.Entity;
  root: pc.Entity;
  bodyMat: pc.StandardMaterial;
  lensMat: pc.StandardMaterial;
  beamMat: pc.StandardMaterial;
  beam: pc.Entity;
  spot: pc.Entity;
  spotLight: pc.LightComponent;
  rod: pc.Entity;
  rodMat: pc.StandardMaterial;
  lensColor: pc.Color;
}

interface MarkerView {
  group: pc.Entity;
  ringMat: pc.StandardMaterial;
  discMat: pc.StandardMaterial;
  phase: number;
  base: number;
}

type DragMode = 'none' | 'orbit' | 'pan' | 'move' | 'height' | 'aim' | 'place';

const AIM_HANDLE_R = 2.5;
const HANDLE_HEIGHT = 1.9;

// ---------- 几何辅助 ----------

function makeXZPlaneMesh(device: pc.GraphicsDevice, width: number, depth: number): pc.Mesh {
  const w = width / 2;
  const d = depth / 2;
  const mesh = new pc.Mesh(device);
  mesh.setPositions([
    -w, 0, -d,
    w, 0, -d,
    w, 0, d,
    -w, 0, d
  ]);
  mesh.setNormals([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  mesh.setUvs(0, [0, 0, 1, 0, 1, 1, 0, 1]);
  mesh.setIndices([0, 2, 1, 0, 3, 2]);
  mesh.update();
  return mesh;
}

/** 环形（XZ 平面，外半径 1，内半径 inner） */
function makeRingMesh(device: pc.GraphicsDevice, inner: number, segments = 48): pc.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    positions.push(c * inner, 0, s * inner);
    positions.push(c, 0, s);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const mesh = new pc.Mesh(device);
  mesh.setPositions(positions);
  mesh.setNormals(positions.map((_, idx) => (idx % 3 === 1 ? 1 : 0)));
  mesh.setIndices(indices);
  mesh.update();
  return mesh;
}

/** 圆盘（XZ，半径 1） */
function makeDiscMesh(device: pc.GraphicsDevice, segments = 40): pc.Mesh {
  const positions = [0, 0, 0];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(a), 0, Math.sin(a));
  }
  for (let i = 1; i <= segments; i++) indices.push(0, i + 1, i);
  const mesh = new pc.Mesh(device);
  mesh.setPositions(positions);
  mesh.setNormals(positions.map((_, idx) => (idx % 3 === 1 ? 1 : 0)));
  mesh.setIndices(indices);
  mesh.update();
  return mesh;
}

/** 光束锥：顶点在原点，底面在 y=-1、半径 1（沿本地 -Y 发射） */
function makeBeamConeMesh(device: pc.GraphicsDevice, segments = 28): pc.Mesh {
  const positions = [0, 0, 0];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(a), -1, Math.sin(a));
  }
  for (let i = 1; i <= segments; i++) indices.push(0, i, i + 1);
  const mesh = new pc.Mesh(device);
  mesh.setPositions(positions);
  mesh.setIndices(indices);
  mesh.update();
  return mesh;
}

function raySphereT(ro: pc.Vec3, rd: pc.Vec3, c: pc.Vec3, r: number): number | null {
  const ox = ro.x - c.x, oy = ro.y - c.y, oz = ro.z - c.z;
  const b = ox * rd.x + oy * rd.y + oz * rd.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  return t >= 0 ? t : null;
}

interface BoxHit { t: number; nx: number; ny: number; nz: number; }

function rayBox(ro: pc.Vec3, rd: pc.Vec3, b: { cx: number; cy: number; cz: number; hx: number; hy: number; hz: number }): BoxHit | null {
  const mins = [b.cx - b.hx, b.cy - b.hy, b.cz - b.hz];
  const maxs = [b.cx + b.hx, b.cy + b.hy, b.cz + b.hz];
  const o = [ro.x, ro.y, ro.z];
  const d = [rd.x, rd.y, rd.z];
  let tmin = -Infinity;
  let tmax = Infinity;
  let entryAxis = -1;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-10) {
      if (o[k] < mins[k] || o[k] > maxs[k]) return null;
    } else {
      let t1 = (mins[k] - o[k]) / d[k];
      let t2 = (maxs[k] - o[k]) / d[k];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) { tmin = t1; entryAxis = k; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (tmax < 0 || tmin < 0) {
    // 起点在盒内：返回 0 且法线朝上近似
    if (tmin <= 0 && tmax >= 0) return { t: 0, nx: 0, ny: 1, nz: 0 };
    return null;
  }
  const n = [0, 0, 0];
  if (entryAxis >= 0) n[entryAxis] = d[entryAxis] > 0 ? -1 : 1;
  else n[1] = 1;
  return { t: tmin, nx: n[0], ny: n[1], nz: n[2] };
}

/** 构造把本地 +Y 映射到 worldDir 的旋转四元数（圆柱/箭头用） */
function quatFromYTo(dir: { x: number; y: number; z: number }): pc.Quat {
  const yaw = new pc.Vec3(dir.x, dir.y, dir.z).normalize();
  const ref = Math.abs(yaw.y) > 0.98 ? new pc.Vec3(1, 0, 0) : new pc.Vec3(0, 1, 0);
  const xw = new pc.Vec3().cross(yaw, ref).normalize();
  const zw = new pc.Vec3().cross(xw, yaw).normalize();
  const m = new pc.Mat4();
  // 列向量为基：m 的前 3 列分别是本地 X/Y/Z 的世界像
  m.data[0] = xw.x; m.data[1] = xw.y; m.data[2] = xw.z; m.data[3] = 0;
  m.data[4] = yaw.x; m.data[5] = yaw.y; m.data[6] = yaw.z; m.data[7] = 0;
  m.data[8] = zw.x; m.data[9] = zw.y; m.data[10] = zw.z; m.data[11] = 0;
  m.data[12] = 0; m.data[13] = 0; m.data[14] = 0; m.data[15] = 1;
  return new pc.Quat().setFromMat4(m);
}

/** 构造把本地 -Y（灯轴/镜头方向）映射到 aim d 的旋转 */
function quatFromDownTo(d: { x: number; y: number; z: number }): pc.Quat {
  return quatFromYTo({ x: -d.x, y: -d.y, z: -d.z });
}

// ---------- 主场景类 ----------

export class BridgeScene {
  private canvas: HTMLCanvasElement;
  private cb: SceneCallbacks;
  private app: pc.Application;
  private camera: pc.Entity;
  private camComp!: pc.CameraComponent;
  private ro: ResizeObserver;

  private project: ProjectState | null = null;
  private selectedId: string | null = null;
  private editMode = true;
  private placementModel: string | null = null;
  private glareOn = true;

  private lampViews = new Map<string, LampView>();
  private modelBodyMats = new Map<string, pc.StandardMaterial>();
  private ghostMats: pc.StandardMaterial[] = [];
  /** 「桥体透视」时隐藏的桥面板 / 防撞墙实体（保留桥墩排架） */
  private deckHideEntities: pc.Entity[] = [];

  // 热力 / 眩光图层
  private heatCanvas!: HTMLCanvasElement;
  private heatCtx!: CanvasRenderingContext2D;
  private heatImg!: ImageData;
  private heatTex!: pc.Texture;
  private heatMat!: pc.StandardMaterial;
  private heatEntity!: pc.Entity;
  private glareCanvas!: HTMLCanvasElement;
  private glareCtx!: CanvasRenderingContext2D;
  private glareImg!: ImageData;
  private glareTex!: pc.Texture;
  private glareMat!: pc.StandardMaterial;
  private glareEntity!: pc.Entity;
  private markerPool: MarkerView[] = [];

  // 选中 gizmo
  private gizmoRoot!: pc.Entity;
  private selRing!: pc.Entity;
  private selRingMat!: pc.StandardMaterial;
  private groundRing!: pc.Entity;
  private groundRingMat!: pc.StandardMaterial;
  private moveHandle!: pc.Entity;
  private heightHandle!: pc.Entity;
  private heightArrow!: pc.Entity;
  private aimHandle!: pc.Entity;
  private aimHandleMat!: pc.StandardMaterial;
  private aimLine!: pc.Entity;
  private aimLineMat!: pc.StandardMaterial;

  // 相机轨道状态（默认沿桥方向的低 3/4 视角：桥体纵深感 + 桥下热力同框）
  private camTarget = new pc.Vec3(0, 2.0, 0);
  private camRadius = 78;
  private camTheta = 1.05;
  private camPhi = 1.18;
  private camAnim: {
    t: number; dur: number;
    ft: pc.Vec3; tt: pc.Vec3; fr: number; tr: number; fth: number; tth: number; fphi: number; tphi: number;
  } | null = null;

  // 指针交互
  private mode: DragMode = 'none';
  private dragLampId: string | null = null;
  private pointerId: number | null = null;
  private downX = 0; private downY = 0;
  private lastX = 0; private lastY = 0;
  private moved = false;
  private heightStartClientY = 0;
  private heightStartY = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private pinchRadius = 0;
  private time = 0;
  private disposed = false;

  private readonly onPointerDown = (e: PointerEvent) => this.handlePointerDown(e);
  private readonly onPointerMove = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPointerUp = (e: PointerEvent) => this.handlePointerUp(e);
  private readonly onWheel = (e: WheelEvent) => this.handleWheel(e);
  private readonly onContextMenu = (e: Event) => e.preventDefault();

  constructor(canvas: HTMLCanvasElement, cb: SceneCallbacks) {
    this.canvas = canvas;
    this.cb = cb;

    this.app = new pc.Application(canvas, {
      graphicsDeviceOptions: { antialias: true, alpha: false, powerPreference: 'high-performance' }
    });
    this.app.setCanvasFillMode(pc.FILLMODE_NONE, canvas.clientWidth || 1280, canvas.clientHeight || 720);
    this.app.setCanvasResolution(pc.RESOLUTION_AUTO);

    // 相机
    this.camera = new pc.Entity('main-camera');
    this.camComp = this.camera.addComponent('camera', { fov: 52, nearClip: 0.1, farClip: 800 }) as pc.CameraComponent;
    this.app.root.addChild(this.camera);
    this.updateCameraTransform();

    this.buildEnvironment();
    this.buildGroundLayers();
    this.buildBridge();
    this.buildGizmos();
    this.buildMarkerPool();

    // 事件
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);

    this.ro = new ResizeObserver(() => this.handleResize());
    this.ro.observe(canvas);
    this.handleResize();

    this.app.on('update', (dt: number) => this.tick(dt));
    this.app.start();
  }

  // ---------------- 场景搭建 ----------------

  private unlitMaterial(color: pc.Color | { r: number; g: number; b: number }, opts: { opacity?: number; additive?: boolean; additiveAlpha?: boolean; map?: pc.Texture; transparent?: boolean } = {}): pc.StandardMaterial {
    const mat = new pc.StandardMaterial();
    mat.useLighting = false;
    if (color instanceof pc.Color) mat.diffuse = color.clone();
    else mat.diffuse = new pc.Color(color.r, color.g, color.b);
    if (opts.map) mat.diffuseMap = opts.map;
    if (opts.opacity !== undefined) mat.opacity = opts.opacity;
    const isTransparent = opts.additive === true
      || opts.additiveAlpha === true
      || opts.transparent === true
      || !!opts.map
      || (opts.opacity !== undefined && opts.opacity < 1);
    mat.blendType = opts.additiveAlpha ? pc.BLEND_ADDITIVEALPHA
      : opts.additive ? pc.BLEND_ADDITIVE
      : isTransparent ? pc.BLEND_NORMAL : pc.BLEND_NONE;
    mat.depthWrite = !isTransparent;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();
    return mat;
  }

  private buildEnvironment(): void {
    const scene = this.app.scene;
    this.camComp.clearColor = new pc.Color(0.020, 0.028, 0.052, 1);
    scene.ambientLight = new pc.Color(0.30, 0.34, 0.46);
    try {
      (scene as unknown as { toneMapping: number }).toneMapping = pc.TONEMAP_ACES;
    } catch { /* ignore */ }

    // 月光方向光（弱，仅给桥体轮廓）
    const moon = new pc.Entity('moon');
    moon.addComponent('light', {
      type: 'directional',
      color: new pc.Color(0.62, 0.72, 1.0),
      intensity: 0.55,
      castShadows: false
    });
    moon.setEulerAngles(52, -28, 0);
    this.app.root.addChild(moon);

    // 外围大地（避免视野边缘空洞）
    const farMat = new pc.StandardMaterial();
    farMat.diffuse = new pc.Color(0.055, 0.065, 0.09);
    farMat.gloss = 0.05;
    farMat.update();
    const farGround = new pc.Entity('far-ground');
    farGround.addComponent('render', {
      meshInstances: [new pc.MeshInstance(makeXZPlaneMesh(this.app.graphicsDevice, 260, 260), farMat)]
    });
    farGround.setPosition(0, -0.08, 0);
    this.app.root.addChild(farGround);

    // 远处城市剪影
    const cityMat = new pc.StandardMaterial();
    cityMat.diffuse = new pc.Color(0.07, 0.085, 0.12);
    cityMat.gloss = 0.05;
    cityMat.update();
    let seed = 7;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rnd() * 0.2;
      const r = 78 + rnd() * 45;
      const h = 7 + rnd() * 26;
      const w = 5 + rnd() * 9;
      const b = new pc.Entity(`city-${i}`);
      b.addComponent('render', { type: 'box', material: cityMat });
      b.setLocalScale(w, h, w * (0.7 + rnd() * 0.8));
      b.setPosition(Math.cos(a) * r, h / 2 - 0.1, Math.sin(a) * r);
      this.app.root.addChild(b);
    }
  }

  private buildGroundLayers(): void {
    const device = this.app.graphicsDevice;

    // 静态涂装地面
    const groundCanvas = buildGroundCanvas();
    const groundTex = new pc.Texture(device, {
      width: groundCanvas.width,
      height: groundCanvas.height,
      mipmaps: true
    });
    groundTex.minFilter = pc.FILTER_LINEAR_MIPMAP_LINEAR;
    groundTex.magFilter = pc.FILTER_LINEAR;
    groundTex.setSource(groundCanvas);
    const groundMat = new pc.StandardMaterial();
    groundMat.useLighting = false; // 涂装纹理自显，保证夜间划线清晰；照度由热力层表达
    groundMat.diffuseMap = groundTex;
    groundMat.diffuse = new pc.Color(1, 1, 1);
    groundMat.blendType = pc.BLEND_NONE;
    groundMat.depthWrite = true;
    groundMat.cull = pc.CULLFACE_NONE;
    groundMat.update();
    const ground = new pc.Entity('ground-markings');
    ground.addComponent('render', {
      meshInstances: [new pc.MeshInstance(makeXZPlaneMesh(device, SITE.xMax - SITE.xMin, SITE.zMax - SITE.zMin), groundMat)]
    });
    this.app.root.addChild(ground);

    // 照度热力层（网格分辨率纹理，线性放大）
    const nx = Math.round((GRID.xMax - GRID.xMin) / GRID.step) + 1;
    const nz = Math.round((GRID.zMax - GRID.zMin) / GRID.step) + 1;
    this.heatCanvas = document.createElement('canvas');
    this.heatCanvas.width = nx;
    this.heatCanvas.height = nz;
    this.heatCtx = this.heatCanvas.getContext('2d')!;
    this.heatImg = this.heatCtx.createImageData(nx, nz);
    this.heatTex = new pc.Texture(device, { width: nx, height: nz, format: pc.PIXELFORMAT_R8_G8_B8_A8, mipmaps: false });
    this.heatTex.minFilter = pc.FILTER_LINEAR;
    this.heatTex.magFilter = pc.FILTER_LINEAR;
    this.heatTex.setSource(this.heatCanvas);
    this.heatMat = this.unlitMaterial(new pc.Color(1, 1, 1), { map: this.heatTex, opacity: 1 });
    this.heatEntity = new pc.Entity('heat-layer');
    this.heatEntity.addComponent('render', {
      meshInstances: [new pc.MeshInstance(makeXZPlaneMesh(device, GRID.xMax - GRID.xMin, GRID.zMax - GRID.zMin), this.heatMat)]
    });
    this.heatEntity.setPosition((GRID.xMin + GRID.xMax) / 2, 0.02, (GRID.zMin + GRID.zMax) / 2);
    this.app.root.addChild(this.heatEntity);

    // 眩光红色场层（粗网格）
    const gnx = Math.round((GRID.xMax - GRID.xMin) / GLARE_GRID_STEP) + 1;
    const gnz = Math.round((GRID.zMax - GRID.zMin) / GLARE_GRID_STEP) + 1;
    this.glareCanvas = document.createElement('canvas');
    this.glareCanvas.width = gnx;
    this.glareCanvas.height = gnz;
    this.glareCtx = this.glareCanvas.getContext('2d')!;
    this.glareImg = this.glareCtx.createImageData(gnx, gnz);
    this.glareTex = new pc.Texture(device, { width: gnx, height: gnz, format: pc.PIXELFORMAT_R8_G8_B8_A8, mipmaps: false });
    this.glareTex.minFilter = pc.FILTER_LINEAR;
    this.glareTex.magFilter = pc.FILTER_LINEAR;
    this.glareTex.setSource(this.glareCanvas);
    this.glareMat = this.unlitMaterial(new pc.Color(1, 1, 1), { map: this.glareTex, opacity: 1 });
    this.glareEntity = new pc.Entity('glare-layer');
    this.glareEntity.addComponent('render', {
      meshInstances: [new pc.MeshInstance(makeXZPlaneMesh(device, GRID.xMax - GRID.xMin, GRID.zMax - GRID.zMin), this.glareMat)]
    });
    this.glareEntity.setPosition((GRID.xMin + GRID.xMax) / 2, 0.035, (GRID.zMin + GRID.zMax) / 2);
    this.glareEntity.enabled = false;
    this.app.root.addChild(this.glareEntity);
  }

  private buildBridge(): void {
    const concrete = new pc.StandardMaterial();
    concrete.diffuse = new pc.Color(0.34, 0.37, 0.44);
    concrete.gloss = 0.08;
    concrete.metalness = 0.03;
    concrete.update();
    const deckMat = new pc.StandardMaterial();
    deckMat.diffuse = new pc.Color(0.29, 0.32, 0.40);
    deckMat.gloss = 0.1;
    deckMat.update();
    this.ghostMats.push(concrete, deckMat);

    for (const b of OCCLUDERS) {
      const ent = new pc.Entity(`bridge-${b.id}`);
      ent.addComponent('render', { type: 'box', material: b.kind === 'deck' ? deckMat : concrete });
      ent.setLocalScale(b.hx * 2, b.hy * 2, b.hz * 2);
      ent.setPosition(b.cx, b.cy, b.cz);
      this.app.root.addChild(ent);
      if (b.kind === 'deck') this.deckHideEntities.push(ent);
    }
    // 桥面两侧防撞墙（位于桥顶之上，不影响桥下拾取）
    for (const z of [-8.85, 8.85]) {
      const parapet = new pc.Entity('parapet');
      parapet.addComponent('render', { type: 'box', material: deckMat });
      parapet.setLocalScale(DECK.xMax - DECK.xMin, 0.9, 0.35);
      parapet.setPosition(0, DECK.bottom + DECK.thickness + 0.45, z);
      this.app.root.addChild(parapet);
      this.deckHideEntities.push(parapet);
    }
  }

  private buildGizmos(): void {
    const device = this.app.graphicsDevice;
    this.gizmoRoot = new pc.Entity('gizmo-root');
    this.gizmoRoot.enabled = false;
    this.app.root.addChild(this.gizmoRoot);

    // 选中环（灯体处）
    this.selRingMat = this.unlitMaterial(new pc.Color(0.22, 0.88, 1.0), { opacity: 0.95, transparent: true });
    this.selRing = new pc.Entity('sel-ring');
    this.selRing.addComponent('render', { meshInstances: [new pc.MeshInstance(makeRingMesh(device, 0.62, 40), this.selRingMat)] });
    this.selRing.setPosition(0, 0.02, 0);
    this.gizmoRoot.addChild(this.selRing);

    // 地面光束足迹环
    this.groundRingMat = this.unlitMaterial(new pc.Color(0.22, 0.88, 1.0), { opacity: 0.5, transparent: true });
    this.groundRing = new pc.Entity('ground-ring');
    this.groundRing.addComponent('render', { meshInstances: [new pc.MeshInstance(makeRingMesh(device, 0.9, 56), this.groundRingMat)] });
    this.groundRing.setPosition(0, 0.06, 0);
    this.gizmoRoot.addChild(this.groundRing);

    // 平移手柄（灯位球体）
    const moveMat = this.unlitMaterial(new pc.Color(0.22, 0.88, 1.0), { opacity: 0.9, transparent: true });
    this.moveHandle = new pc.Entity('move-handle');
    this.moveHandle.addComponent('render', { type: 'sphere', material: moveMat });
    this.moveHandle.setLocalScale(0.42, 0.42, 0.42);
    this.gizmoRoot.addChild(this.moveHandle);

    // 高度手柄：竖杆 + 箭头
    const hMat = this.unlitMaterial(new pc.Color(0.98, 0.75, 0.13), { opacity: 0.95, transparent: true });
    this.heightHandle = new pc.Entity('height-handle');
    const shaft = new pc.Entity('h-shaft');
    shaft.addComponent('render', { type: 'cylinder', material: hMat });
    shaft.setLocalScale(0.07, HANDLE_HEIGHT - 0.2, 0.07);
    shaft.setLocalPosition(0, (HANDLE_HEIGHT - 0.2) / 2 + 0.1, 0);
    this.heightHandle.addChild(shaft);
    this.heightArrow = new pc.Entity('h-arrow');
    this.heightArrow.addComponent('render', { type: 'cone', material: hMat });
    this.heightArrow.setLocalScale(0.26, 0.5, 0.26);
    this.heightArrow.setLocalPosition(0, HANDLE_HEIGHT + 0.12, 0);
    this.heightHandle.addChild(this.heightArrow);
    this.gizmoRoot.addChild(this.heightHandle);

    // 朝向手柄：橙色球 + 连线
    this.aimHandleMat = this.unlitMaterial(new pc.Color(0.98, 0.57, 0.18), { opacity: 0.95, transparent: true });
    this.aimHandle = new pc.Entity('aim-handle');
    this.aimHandle.addComponent('render', { type: 'sphere', material: this.aimHandleMat });
    this.aimHandle.setLocalScale(0.5, 0.5, 0.5);
    this.gizmoRoot.addChild(this.aimHandle);

    this.aimLineMat = this.unlitMaterial(new pc.Color(0.98, 0.57, 0.18), { opacity: 0.55, transparent: true });
    this.aimLine = new pc.Entity('aim-line');
    this.aimLine.addComponent('render', { type: 'cylinder', material: this.aimLineMat });
    this.gizmoRoot.addChild(this.aimLine);
  }

  private buildMarkerPool(): void {
    const device = this.app.graphicsDevice;
    for (let i = 0; i < 10; i++) {
      const group = new pc.Entity(`glare-marker-${i}`);
      const ringMat = this.unlitMaterial(new pc.Color(1.0, 0.24, 0.18), { opacity: 0.9, transparent: true });
      const discMat = this.unlitMaterial(new pc.Color(1.0, 0.16, 0.12), { opacity: 0.16, transparent: true });
      const ring = new pc.Entity('ring');
      ring.addComponent('render', { meshInstances: [new pc.MeshInstance(makeRingMesh(device, 0.72, 48), ringMat)] });
      const disc = new pc.Entity('disc');
      disc.addComponent('render', { meshInstances: [new pc.MeshInstance(makeDiscMesh(device, 40), discMat)] });
      group.addChild(disc);
      group.addChild(ring);
      group.enabled = false;
      this.app.root.addChild(group);
      this.markerPool.push({ group, ringMat, discMat, phase: i * 0.7, base: 1 });
    }
  }

  // ---------------- 灯具视图同步 ----------------

  private getBodyMaterial(modelId: string, bodyColor: string): pc.StandardMaterial {
    let mat = this.modelBodyMats.get(modelId);
    if (!mat) {
      mat = new pc.StandardMaterial();
      const c = new pc.Color();
      c.fromString(bodyColor);
      mat.diffuse = c;
      mat.metalness = 0.72;
      mat.gloss = 0.55;
      mat.update();
      this.modelBodyMats.set(modelId, mat);
    }
    return mat;
  }

  private createLampView(lamp: Lamp): LampView {
    const device = this.app.graphicsDevice;
    const model = CATALOG_MAP[lamp.modelId];
    const [r, g, b] = cctToRgb(lamp.cct);

    const anchor = new pc.Entity(`lamp-${lamp.id}`);
    anchor.setPosition(lamp.x, lamp.y, lamp.z);
    this.app.root.addChild(anchor);

    // 安装杆（世界竖直，不随灯头转向）
    const rodMat = new pc.StandardMaterial();
    rodMat.diffuse = new pc.Color(0.12, 0.14, 0.17);
    rodMat.metalness = 0.8;
    rodMat.gloss = 0.5;
    rodMat.update();
    const rod = new pc.Entity('mount-rod');
    rod.addComponent('render', { type: 'cylinder', material: rodMat });
    anchor.addChild(rod);

    // 灯头朝向根节点
    const root = new pc.Entity('lamp-head');
    anchor.addChild(root);

    const bodyMat = this.getBodyMaterial(lamp.modelId, model?.bodyColor ?? '#2b3138');
    const housing = new pc.Entity('housing');
    housing.addComponent('render', { type: 'box', material: bodyMat });
    housing.setLocalScale(0.68, 0.22, 0.44);
    housing.setLocalPosition(0, 0.03, 0);
    root.addChild(housing);

    const bracket = new pc.Entity('bracket');
    bracket.addComponent('render', { type: 'box', material: rodMat });
    bracket.setLocalScale(0.2, 0.22, 0.2);
    bracket.setLocalPosition(0, 0.18, 0);
    root.addChild(bracket);

    // 发光面
    const lensColor = new pc.Color(r, g, b);
    const lensMat = this.unlitMaterial(new pc.Color(Math.min(2.2, r * 1.9), Math.min(2.2, g * 1.9), Math.min(2.2, b * 1.9)), { opacity: 1 });
    lensMat.emissive = lensColor.clone();
    lensMat.emissiveIntensity = 2.2 + lamp.powerW / 160;
    lensMat.update();
    const lens = new pc.Entity('lens');
    lens.addComponent('render', { type: 'box', material: lensMat });
    lens.setLocalScale(0.54, 0.05, 0.32);
    lens.setLocalPosition(0, -0.115, 0);
    root.addChild(lens);

    // 光束锥（alpha 加色，透明度随功率微调；BLEND_ADDITIVE 是忽略 alpha 的纯加色，不能用）
    const beamMat = this.unlitMaterial(new pc.Color(r, g, b), { opacity: 0.05, additiveAlpha: true });
    const beam = new pc.Entity('beam-cone');
    beam.addComponent('render', { meshInstances: [new pc.MeshInstance(makeBeamConeMesh(device), beamMat)] });
    root.addChild(beam);

    // 真实聚光灯
    const spot = new pc.Entity('spot');
    spot.setLocalPosition(0, -0.16, 0);
    spot.setLocalRotation(new pc.Quat().setFromEulerAngles(-90, 0, 0)); // 灯光 -Z -> 本地 -Y（光轴）
    const spotLight = spot.addComponent('light', {
      type: 'spot',
      color: lensColor.clone(),
      intensity: 1.6 + lamp.powerW / 130,
      range: 26,
      innerConeAngle: 6,
      outerConeAngle: 30,
      castShadows: false
    }) as pc.LightComponent;
    root.addChild(spot);

    const view: LampView = { id: lamp.id, anchor, root, bodyMat, lensMat, beamMat, beam, spot, spotLight, rod, rodMat, lensColor };
    this.lampViews.set(lamp.id, view);
    this.updateLampView(view, lamp);
    return view;
  }

  private updateLampView(view: LampView, lamp: Lamp): void {
    const d = aimDirection(lamp);
    view.anchor.setPosition(lamp.x, lamp.y, lamp.z);
    view.root.setRotation(quatFromDownTo(d));

    // 色温 / 功率 -> 发光面与灯光
    const [r, g, b] = cctToRgb(lamp.cct);
    view.lensColor.set(r, g, b);
    view.lensMat.diffuse.set(Math.min(2.2, r * 1.9), Math.min(2.2, g * 1.9), Math.min(2.2, b * 1.9));
    view.lensMat.emissive.copy(view.lensColor);
    view.lensMat.emissiveIntensity = (lamp.enabled ? 1 : 0.15) * (2.2 + lamp.powerW / 160);
    view.lensMat.update();
    view.spotLight.color.copy(view.lensColor);
    view.spotLight.intensity = lamp.enabled ? 1.6 + lamp.powerW / 130 : 0;
    const halfBeam = lamp.beamAngle / 2;
    view.spotLight.outerConeAngle = Math.min(80, halfBeam);
    view.spotLight.innerConeAngle = Math.max(2, halfBeam * 0.5);
    view.spotLight.range = Math.max(14, lamp.y * 2.6);
    view.spot.enabled = lamp.enabled;

    // 光束锥尺寸（到地面的轴向距离，限制视觉长度）
    const cosT = Math.max(0.08, -d.y);
    const groundDist = lamp.y / cosT;
    const L = Math.min(groundDist, 24);
    const radius = Math.min(15, L * Math.tan((lamp.beamAngle * Math.PI) / 360));
    view.beam.setLocalScale(radius, L, radius);
    view.beamMat.opacity = lamp.enabled ? 0.02 + Math.min(0.05, lamp.powerW / 5000) : 0;
    view.beamMat.diffuse.set(r, g, b);
    view.beamMat.update();
    view.beam.enabled = lamp.enabled;

    // 安装杆
    if (lamp.mount === 'deck') {
      const top = DECK.bottom;
      const len = Math.max(0.12, top - (lamp.y + 0.08));
      view.rod.setLocalScale(0.07, len, 0.07);
      view.rod.setLocalPosition(0, 0.08 + len / 2, 0);
      view.rod.enabled = true;
    } else {
      const len = 0.55;
      view.rod.setLocalScale(0.09, len, 0.09);
      view.rod.setLocalPosition(0, 0.32, 0);
      view.rod.enabled = true;
    }
  }

  /** 由 App 在工程变化时调用 */
  sync(project: ProjectState): void {
    this.project = project;
    const alive = new Set<string>();
    for (const lamp of project.lamps) {
      alive.add(lamp.id);
      let view = this.lampViews.get(lamp.id);
      if (!view) view = this.createLampView(lamp);
      else this.updateLampView(view, lamp);
    }
    for (const [id, view] of this.lampViews) {
      if (!alive.has(id)) {
        view.anchor.destroy();
        this.lampViews.delete(id);
      }
    }
    this.refreshGizmo();
  }

  // ---------------- 仿真结果 -> 图层 ----------------

  applySim(res: SimResult): void {
    // 照度热力
    const g = res.grid;
    const data = this.heatImg.data;
    for (let j = 0; j < g.nz; j++) {
      for (let i = 0; i < g.nx; i++) {
        const e = g.e[j * g.nx + i];
        const [r, gg, b] = luxColor(e);
        const a = luxAlpha(e);
        const p = (j * g.nx + i) * 4;
        data[p] = r; data[p + 1] = gg; data[p + 2] = b; data[p + 3] = Math.round(a * 255);
      }
    }
    this.heatCtx.putImageData(this.heatImg, 0, 0);
    this.heatTex.setSource(this.heatCanvas);

    // 眩光红场
    const gg2 = res.glareGrid;
    const gd = this.glareImg.data;
    for (let j = 0; j < gg2.nz; j++) {
      for (let i = 0; i < gg2.nx; i++) {
        const v = gg2.g[j * gg2.nx + i];
        const p = (j * gg2.nx + i) * 4;
        gd[p] = 255; gd[p + 1] = 46; gd[p + 2] = 36;
        gd[p + 3] = Math.round(Math.pow(Math.max(0, v - 0.38) / 0.62, 1.3) * 82);
      }
    }
    this.glareCtx.putImageData(this.glareImg, 0, 0);
    this.glareTex.setSource(this.glareCanvas);

    // 热点标记池
    res.glareHotspots.slice(0, this.markerPool.length).forEach((h, i) => {
      const m = this.markerPool[i];
      m.group.enabled = this.glareOn;
      m.group.setPosition(h.x, 0.07, h.z);
      m.base = 0.75 + h.score * 1.15;
      m.group.setLocalScale(m.base, m.base, m.base);
      m.ringMat.opacity = 0.55 + h.score * 0.4;
      m.discMat.opacity = 0.1 + h.score * 0.14;
    });
    for (let i = res.glareHotspots.length; i < this.markerPool.length; i++) {
      this.markerPool[i].group.enabled = false;
    }
  }

  // ---------------- 选择 / 模式 / 开关 ----------------

  setSelected(id: string | null): void {
    this.selectedId = id;
    this.refreshGizmo();
  }

  setEditMode(edit: boolean): void {
    this.editMode = edit;
    this.refreshGizmo();
  }

  setPlacementModel(modelId: string | null): void {
    this.placementModel = modelId;
    this.canvas.style.cursor = modelId ? 'crosshair' : '';
  }

  setHeatVisible(v: boolean): void { this.heatEntity.enabled = v; }
  setGlareVisible(v: boolean): void {
    this.glareOn = v;
    this.glareEntity.enabled = v;
    for (const m of this.markerPool) m.group.enabled = v && m.base > 0;
  }
  setBridgeGhost(on: boolean): void {
    // 2.x 运行时改 lit 材质透明度不可靠，直接隐藏桥面板/防撞墙，保留桥墩排架与遮挡
    for (const ent of this.deckHideEntities) ent.enabled = !on;
  }

  setCameraPreset(preset: 'perspective' | 'top' | 'side'): void {
    const goals = {
      perspective: { t: new pc.Vec3(0, 2.0, 0), r: 78, th: 1.05, ph: 1.18 },
      top: { t: new pc.Vec3(0, 0.5, 0), r: 72, th: 0.0, ph: 0.22 },
      side: { t: new pc.Vec3(0, 2.5, 0), r: 70, th: Math.PI / 2, ph: 1.42 }
    }[preset];
    this.camAnim = {
      t: 0, dur: 0.7,
      ft: this.camTarget.clone(), tt: goals.t.clone(),
      fr: this.camRadius, tr: goals.r,
      fth: this.camTheta, tth: goals.th,
      fphi: this.camPhi, tphi: goals.ph
    };
  }

  focusOn(x: number, z: number): void {
    this.camAnim = {
      t: 0, dur: 0.65,
      ft: this.camTarget.clone(), tt: new pc.Vec3(x, 0.6, z),
      fr: this.camRadius, tr: 26,
      fth: this.camTheta, tth: this.camTheta,
      fphi: this.camPhi, tphi: 1.02
    };
  }

  /** HTML5 拖放落点拾取（供 Svelte drop 事件调用） */
  pickSurfaceAt(clientX: number, clientY: number): SurfaceHit | null {
    const ray = this.screenRay(clientX, clientY);
    return this.pickSurface(ray);
  }

  projectLabels(): LabelScreen[] {
    if (!this.project) return [];
    const rect = this.canvas.getBoundingClientRect();
    const cam = this.camComp;
    const view = cam.viewMatrix;
    const out: LabelScreen[] = [];
    const v = new pc.Vec3();
    for (const l of this.project.lamps) {
      cam.worldToScreen(new pc.Vec3(l.x, l.y + 0.55, l.z), v, rect.width, rect.height);
      // 视图空间 z（列主序矩阵第 3 行）：相机朝 -Z，前方点 vz < 0
      const vz = view.data[2] * l.x + view.data[6] * (l.y + 0.55) + view.data[10] * l.z + view.data[14];
      const behind = vz > -0.2 || !Number.isFinite(v.x);
      out.push({
        id: l.id, code: l.code,
        x: v.x, y: v.y,
        visible: !behind,
        selected: l.id === this.selectedId,
        mount: l.mount
      });
    }
    return out;
  }

  dispose(): void {
    this.disposed = true;
    this.ro.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.app.destroy();
  }

  // ---------------- 相机 ----------------

  private updateCameraTransform(): void {
    const sp = Math.sin(this.camPhi);
    const cp = Math.cos(this.camPhi);
    this.camera.setPosition(
      this.camTarget.x + this.camRadius * sp * Math.sin(this.camTheta),
      this.camTarget.y + this.camRadius * cp,
      this.camTarget.z + this.camRadius * sp * Math.cos(this.camTheta)
    );
    this.camera.lookAt(this.camTarget);
  }

  private handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.app.resizeCanvas(rect.width, rect.height);
    }
  }

  private tick(dt: number): void {
    if (this.disposed) return;
    this.time += dt;

    // 相机补间
    if (this.camAnim) {
      const a = this.camAnim;
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      this.camTarget.lerp(a.ft, a.tt, e);
      this.camRadius = a.fr + (a.tr - a.fr) * e;
      this.camTheta = a.fth + (a.tth - a.fth) * e;
      this.camPhi = a.fphi + (a.tphi - a.fphi) * e;
      if (k >= 1) this.camAnim = null;
      this.updateCameraTransform();
    }

    // 选中环脉冲
    if (this.gizmoRoot.enabled) {
      const p = 1 + Math.sin(this.time * 4.2) * 0.07;
      this.selRing.setLocalScale(p, 1, p);
      this.selRingMat.opacity = 0.75 + Math.sin(this.time * 4.2) * 0.2;
      this.aimHandleMat.opacity = 0.8 + Math.sin(this.time * 5) * 0.2;
    }
    // 眩光标记脉冲
    for (const m of this.markerPool) {
      if (m.group.enabled) {
        const p = 1 + Math.sin(this.time * 3.2 + m.phase) * 0.12;
        m.group.setLocalScale(m.base * p, m.base * p, m.base * p);
      }
    }
  }

  // ---------------- 射线与拾取 ----------------

  private screenRay(clientX: number, clientY: number): pc.Ray {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const cam = this.camComp;
    const near = new pc.Vec3();
    const far = new pc.Vec3();
    cam.screenToWorld(x, y, cam.nearClip, near, rect.width, rect.height);
    cam.screenToWorld(x, y, cam.farClip, far, rect.width, rect.height);
    const dir = far.clone().sub(near).normalize();
    return new pc.Ray(near, dir);
  }

  private currentSelectedLamp(): Lamp | null {
    if (!this.project || !this.selectedId) return null;
    return this.project.lamps.find((l) => l.id === this.selectedId) ?? null;
  }

  private aimHandlePos(lamp: Lamp): pc.Vec3 {
    const d = aimDirection(lamp);
    return new pc.Vec3(lamp.x + d.x * AIM_HANDLE_R, lamp.y + d.y * AIM_HANDLE_R, lamp.z + d.z * AIM_HANDLE_R);
  }

  /** 拾取可放置表面（桥底平面 + 桥墩盒体），返回最近命中与法线 */
  private pickSurface(ray: pc.Ray): SurfaceHit | null {
    const ro = ray.origin;
    const rd = ray.direction;
    let best: (SurfaceHit & { t: number }) | null = null;

    // 桥底平面
    if (Math.abs(rd.y) > 1e-8) {
      const t = (DECK.bottom - ro.y) / rd.y;
      if (t > 0) {
        const px = ro.x + rd.x * t;
        const pz = ro.z + rd.z * t;
        if (px >= DECK.xMin && px <= DECK.xMax && pz >= DECK.zMin && pz <= DECK.zMax) {
          best = {
            x: px, y: DECK.bottom - 0.2, z: pz,
            mount: 'deck', mountLabel: '桥体底面',
            nx: 0, ny: -1, nz: 0, t
          };
        }
      }
    }
    // 桥墩 / 盖梁盒
    for (const b of OCCLUDERS) {
      if (b.kind === 'deck') continue;
      const hit = rayBox(ro, rd, b);
      if (hit && hit.t > 0 && (!best || hit.t < best.t)) {
        const px = ro.x + rd.x * hit.t;
        const py = ro.y + rd.y * hit.t;
        const pz = ro.z + rd.z * hit.t;
        best = {
          x: px + hit.nx * 0.22,
          y: Math.max(HEIGHT_MIN + 0.4, Math.min(HEIGHT_MAX, py)),
          z: pz + hit.nz * 0.22,
          mount: 'pier', mountLabel: b.label,
          nx: hit.nx, ny: hit.ny, nz: hit.nz,
          t: hit.t
        };
      }
    }
    return best;
  }

  /** 拾取灯 / 手柄，返回交互目标 */
  private pickInteractive(ray: pc.Ray): { kind: 'aim' | 'height' | 'move' | 'lamp'; id: string; t: number } | null {
    const lamp = this.currentSelectedLamp();
    const ro = ray.origin;
    const rd = ray.direction;

    if (this.editMode && lamp) {
      // 朝向手柄
      const ap = this.aimHandlePos(lamp);
      const tAim = raySphereT(ro, rd, ap, 0.6);
      if (tAim !== null) return { kind: 'aim', id: lamp.id, t: tAim };

      // 高度手柄（仅上半段竖杆 + 箭头参与拾取，避免和灯体移动区重叠）
      const a = new pc.Vec3(lamp.x, lamp.y + 0.85, lamp.z);
      const b = new pc.Vec3(lamp.x, lamp.y + 2.3, lamp.z);
      const dist = this.raySegmentDistance(ro, rd, a, b);
      if (dist < 0.42) return { kind: 'height', id: lamp.id, t: 0 };

      // 平移手柄球 / 灯体
      const c = new pc.Vec3(lamp.x, lamp.y, lamp.z);
      const tMove = raySphereT(ro, rd, c, 0.8);
      if (tMove !== null) return { kind: 'move', id: lamp.id, t: tMove };
    }

    // 任意灯体拾取
    if (this.project) {
      let best: { kind: 'lamp'; id: string; t: number } | null = null;
      for (const l of this.project.lamps) {
        const c = new pc.Vec3(l.x, l.y, l.z);
        const t = raySphereT(ro, rd, c, 0.85);
        if (t !== null && (!best || t < best.t)) best = { kind: 'lamp', id: l.id, t };
      }
      if (best) return best;
    }
    return null;
  }

  private raySegmentDistance(ro: pc.Vec3, rd: pc.Vec3, a: pc.Vec3, b: pc.Vec3): number {
    const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z;
    const wx = ro.x - a.x, wy = ro.y - a.y, wz = ro.z - a.z;
    const len2 = vx * vx + vy * vy + vz * vz;
    const bDot = rd.x * vx + rd.y * vy + rd.z * vz;
    const cDot = vx * wx + vy * wy + vz * wz;
    const dDot = rd.x * wx + rd.y * wy + rd.z * wz;
    const denom = len2 - bDot * bDot;
    let s = denom > 1e-6 ? (bDot * dDot - cDot) / denom : 0;
    s = Math.max(0, Math.min(1, s));
    const sx = a.x + vx * s, sy = a.y + vy * s, sz = a.z + vz * s;
    let t = (sx - ro.x) * rd.x + (sy - ro.y) * rd.y + (sz - ro.z) * rd.z;
    if (t < 0) t = 0;
    const px = ro.x + rd.x * t, py = ro.y + rd.y * t, pz = ro.z + rd.z * t;
    return Math.hypot(px - sx, py - sy, pz - sz);
  }

  // ---------------- 指针处理 ----------------

  private eventPos(e: PointerEvent | WheelEvent): { x: number; y: number } {
    return { x: e.clientX, y: e.clientY };
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button === 2) {
      this.mode = 'pan';
      this.beginPointer(e);
      return;
    }
    if (e.button === 1 || e.shiftKey) {
      this.mode = 'pan';
      this.beginPointer(e);
      return;
    }
    if (e.button !== 0) return;

    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const pts = [...this.pointers.values()];
      this.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.pinchRadius = this.camRadius;
      this.mode = 'none';
      return;
    }

    this.beginPointer(e);
    this.downX = e.clientX; this.downY = e.clientY;
    this.lastX = e.clientX; this.lastY = e.clientY;
    this.moved = false;

    const ray = this.screenRay(e.clientX, e.clientY);

    if (this.placementModel) {
      this.mode = 'place';
      return;
    }

    const hit = this.pickInteractive(ray);
    if (hit) {
      this.cb.onSelect(hit.id);
      this.selectedId = hit.id;
      this.refreshGizmo();
      if (hit.kind === 'aim' || hit.kind === 'height' || hit.kind === 'move') {
        this.mode = hit.kind;
        this.dragLampId = hit.id;
        this.cb.onDragChange?.(true);
        if (hit.kind === 'height') {
          const lamp = this.currentSelectedLamp();
          this.heightStartClientY = e.clientY;
          this.heightStartY = lamp?.y ?? 6;
        }
        this.canvas.style.cursor = hit.kind === 'height' ? 'ns-resize' : hit.kind === 'aim' ? 'crosshair' : 'grabbing';
      } else {
        // 点中任意灯：直接进入移动
        this.mode = 'move';
        this.dragLampId = hit.id;
        this.cb.onDragChange?.(true);
        this.canvas.style.cursor = 'grabbing';
      }
    } else {
      this.mode = 'orbit';
      this.canvas.style.cursor = 'grabbing';
    }
  }

  private beginPointer(e: PointerEvent): void {
    this.pointerId = e.pointerId;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.pointers.has(e.pointerId)) {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    // 双指缩放
    if (this.pointers.size === 2) {
      const pts = [...this.pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.pinchDist > 0) {
        this.camRadius = Math.max(9, Math.min(150, this.pinchRadius * (this.pinchDist / Math.max(1, dist))));
        this.updateCameraTransform();
      }
      return;
    }

    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    if (Math.abs(e.clientX - this.downX) + Math.abs(e.clientY - this.downY) > 5) this.moved = true;
    this.lastX = e.clientX; this.lastY = e.clientY;

    if (this.mode === 'none') {
      this.updateHoverCursor(e);
      return;
    }

    switch (this.mode) {
      case 'orbit': {
        this.camAnim = null;
        this.camTheta -= dx * 0.0052;
        this.camPhi = Math.max(0.1, Math.min(1.52, this.camPhi - dy * 0.0052));
        this.updateCameraTransform();
        break;
      }
      case 'pan': {
        const rect = this.canvas.getBoundingClientRect();
        const right = this.camera.getWorldTransform().getX(new pc.Vec3());
        const up = this.camera.getWorldTransform().getY(new pc.Vec3());
        const k = this.camRadius * 0.0016 * (600 / Math.max(300, rect.height));
        this.camTarget.x = Math.max(-34, Math.min(34, this.camTarget.x - right.x * dx * k + up.x * dy * k));
        this.camTarget.z = Math.max(-30, Math.min(30, this.camTarget.z - right.z * dx * k + up.z * dy * k));
        this.camTarget.y = Math.max(0, Math.min(10, this.camTarget.y + up.y * dy * k));
        this.updateCameraTransform();
        break;
      }
      case 'move': {
        const lamp = this.dragLampId ? this.project?.lamps.find((l) => l.id === this.dragLampId) : null;
        if (!lamp) break;
        const ray = this.screenRay(e.clientX, e.clientY);
        if (Math.abs(ray.direction.y) > 1e-5) {
          const t = (lamp.y - ray.origin.y) / ray.direction.y;
          if (t > 0) {
            const px = ray.origin.x + ray.direction.x * t;
            const pz = ray.origin.z + ray.direction.z * t;
            this.cb.onPatch(lamp.id, {
              x: Math.max(SITE.xMin + 1, Math.min(SITE.xMax - 1, px)),
              z: Math.max(SITE.zMin + 1, Math.min(SITE.zMax - 1, pz))
            });
          }
        }
        break;
      }
      case 'height': {
        const lamp = this.dragLampId ? this.project?.lamps.find((l) => l.id === this.dragLampId) : null;
        if (!lamp) break;
        const rect = this.canvas.getBoundingClientRect();
        const cam = this.camComp;
        const p0 = new pc.Vec3(lamp.x, lamp.y, lamp.z);
        const p1 = new pc.Vec3(lamp.x, lamp.y + 1, lamp.z);
        const s0 = cam.worldToScreen(p0, new pc.Vec3(), rect.width, rect.height);
        const s1 = cam.worldToScreen(p1, new pc.Vec3(), rect.width, rect.height);
        const pxPerM = Math.max(12, Math.abs(s1.y - s0.y));
        const newY = this.heightStartY + (this.heightStartClientY - e.clientY) / pxPerM;
        this.cb.onPatch(lamp.id, { y: Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, newY)) });
        break;
      }
      case 'aim': {
        const lamp = this.dragLampId ? this.project?.lamps.find((l) => l.id === this.dragLampId) : null;
        if (!lamp) break;
        const ray = this.screenRay(e.clientX, e.clientY);
        const c = new pc.Vec3(lamp.x, lamp.y, lamp.z);
        let q: pc.Vec3;
        const t = raySphereT(ray.origin, ray.direction, c, AIM_HANDLE_R);
        if (t !== null) {
          q = ray.origin.clone().add(ray.direction.mulScalar(t));
        } else {
          const tc = Math.max(0, c.clone().sub(ray.origin).dot(ray.direction));
          q = ray.origin.clone().add(ray.direction.mulScalar(tc));
        }
        let dxr = q.x - lamp.x, dyr = q.y - lamp.y, dzr = q.z - lamp.z;
        const len = Math.hypot(dxr, dyr, dzr) || 1;
        dxr /= len; dyr /= len; dzr /= len;
        // 限制为向下照射（俯仰 ≤ 86°）
        dyr = Math.min(dyr, -0.07);
        const tilt = (Math.acos(Math.max(-1, Math.min(1, -dyr))) * 180) / Math.PI;
        let az = (Math.atan2(dxr, dzr) * 180) / Math.PI;
        if (az < 0) az += 360;
        this.cb.onPatch(lamp.id, { aimAz: Math.round(az * 10) / 10, aimTilt: Math.round(Math.min(86, tilt) * 10) / 10 });
        break;
      }
      case 'place':
        break;
      default:
        break;
    }
  }

  private updateHoverCursor(e: PointerEvent): void {
    if (this.placementModel) { this.canvas.style.cursor = 'crosshair'; return; }
    const ray = this.screenRay(e.clientX, e.clientY);
    const hit = this.pickInteractive(ray);
    if (!hit) this.canvas.style.cursor = '';
    else if (hit.kind === 'height') this.canvas.style.cursor = 'ns-resize';
    else if (hit.kind === 'aim') this.canvas.style.cursor = 'crosshair';
    else this.canvas.style.cursor = 'grab';
  }

  private handlePointerUp(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    if (this.pointerId === e.pointerId) {
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      this.pointerId = null;
    }

    if (this.mode === 'place') {
      if (!this.moved && this.placementModel) {
        const ray = this.screenRay(e.clientX, e.clientY);
        const hit = this.pickSurface(ray);
        if (hit) this.cb.onPlace(this.placementModel, hit);
        else this.cb.onPlaceMiss?.();
      }
      this.mode = 'none';
      return;
    }

    if (this.mode === 'move' || this.mode === 'height' || this.mode === 'aim') {
      this.cb.onDragChange?.(false);
      this.canvas.style.cursor = '';
    }
    this.mode = 'none';
    this.dragLampId = null;
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    this.camAnim = null;
    const factor = Math.exp(e.deltaY * 0.0011);
    this.camRadius = Math.max(9, Math.min(150, this.camRadius * factor));
    this.updateCameraTransform();
  }

  // ---------------- gizmo 刷新 ----------------

  private refreshGizmo(): void {
    const lamp = this.currentSelectedLamp();
    const showHandles = !!lamp && this.editMode;
    this.gizmoRoot.enabled = !!lamp;
    if (!lamp) return;

    this.selRing.setPosition(lamp.x, lamp.y + 0.02, lamp.z);
    this.moveHandle.setPosition(lamp.x, lamp.y, lamp.z);
    this.heightHandle.setPosition(lamp.x, lamp.y, lamp.z);

    const d = aimDirection(lamp);
    const ap = new pc.Vec3(lamp.x + d.x * AIM_HANDLE_R, lamp.y + d.y * AIM_HANDLE_R, lamp.z + d.z * AIM_HANDLE_R);
    this.aimHandle.setPosition(ap.x, ap.y, ap.z);

    // 朝向连线（圆柱沿 +Y，旋转到 d）
    const lineLen = AIM_HANDLE_R;
    this.aimLine.setPosition(lamp.x + d.x * lineLen * 0.5, lamp.y + d.y * lineLen * 0.5, lamp.z + d.z * lineLen * 0.5);
    this.aimLine.setRotation(quatFromYTo(d));
    this.aimLine.setLocalScale(0.045, lineLen, 0.045);

    // 地面光束足迹
    const cosT = Math.max(0.08, -d.y);
    const groundDist = lamp.y / cosT;
    const footR = Math.min(16, groundDist * Math.tan((lamp.beamAngle * Math.PI) / 360));
    const tx = lamp.x + d.x * groundDist;
    const tz = lamp.z + d.z * groundDist;
    this.groundRing.setPosition(tx, 0.06, tz);
    this.groundRing.setLocalScale(footR, 1, footR);
    this.groundRingMat.opacity = 0.4;

    // 手柄可见性
    this.moveHandle.enabled = showHandles;
    this.heightHandle.enabled = showHandles;
    this.aimHandle.enabled = showHandles;
    this.aimLine.enabled = showHandles;
    this.heightArrow.enabled = showHandles;
  }
}
