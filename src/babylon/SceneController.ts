// Babylon.js 场景控制器：池底/水深网格/管沟/分区、喷头视图、
// 移动 XZ、朝向箭头、仰角圆弧三类拖拽、框选、干涉标红。
import * as BABYLON from '@babylonjs/core';
import type { ConflictPair, Nozzle, NozzleModel, PoolDef } from '../types';
import { MODEL_MAP } from '../data/catalog';
import { actions, state } from '../state/store';
import {
  buildArc,
  clamp,
  DEG,
  ELEVATION_MAX,
  ELEVATION_MIN,
  floorYAt,
} from '../lib/arc';

export interface MarqueeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ControllerCallbacks {
  onMarquee?: (rect: MarqueeRect | null) => void;
}

type DragKind = 'move' | 'heading' | 'elevation' | 'marquee';

interface DragState {
  kind: DragKind;
  id?: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  clientX: number;
  clientY: number;
  planeY: number;
  rect?: MarqueeRect;
  shiftKey: boolean;
}

interface NozzleView {
  id: string;
  root: BABYLON.TransformNode;
  // 材质
  bodyMat: BABYLON.StandardMaterial;
  ringMat: BABYLON.StandardMaterial;
  arrowMat: BABYLON.StandardMaterial;
  elevMat: BABYLON.StandardMaterial;
  knobMat: BABYLON.StandardMaterial;
  arcMat: BABYLON.StandardMaterial;
  arcGlowMat: BABYLON.StandardMaterial;
  dotMat: BABYLON.StandardMaterial;
  // 网格
  ring: BABYLON.Mesh;
  label: BABYLON.Mesh;
  labelTex: BABYLON.DynamicTexture;
  barrel: BABYLON.Mesh;
  headingShaft: BABYLON.Mesh;
  headingCone: BABYLON.Mesh;
  headingHit: BABYLON.Mesh;
  headingPivotDot: BABYLON.Mesh;
  elevArc: BABYLON.Mesh | null;
  elevKnob: BABYLON.Mesh;
  elevKnobHit: BABYLON.Mesh;
  arcTube: BABYLON.Mesh | null;
  arcGlow: BABYLON.Mesh | null;
  peakDot: BABYLON.Mesh;
  endDot: BABYLON.Mesh;
  // 签名缓存
  gizmoSig: string;
  arcSig: string;
}

interface ZoneVisual {
  fillMat: BABYLON.StandardMaterial;
  border: BABYLON.LinesMesh;
  label: BABYLON.Mesh;
  color: BABYLON.Color3;
}

const UP = new BABYLON.Vector3(0, 1, 0);
/** 朝向箭头枢轴高度（置于底座上方的水平箭头，与高处的仰角圆弧错开） */
const HEADING_PIVOT_Y = 0.17;
const HEADING_TIP_REACH = 0.84;
const ELEV_CENTER_Y = 0.34;
const ELEV_RADIUS = 0.82;

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export class SceneController {
  private canvas: HTMLCanvasElement;
  private callbacks: ControllerCallbacks;
  private engine: BABYLON.Engine;
  private scene: BABYLON.Scene;
  private camera: BABYLON.ArcRotateCamera;
  private shadowGen: BABYLON.ShadowGenerator | null = null;

  private envRoot: BABYLON.TransformNode;
  private conflictRoot: BABYLON.TransformNode;
  private conflictMat: BABYLON.StandardMaterial;
  private conflictDots: BABYLON.Mesh[] = [];
  private envTextures: BABYLON.DynamicTexture[] = [];
  private zoneVisuals = new Map<string, ZoneVisual>();
  private floorMesh: BABYLON.Mesh | null = null;

  private views = new Map<string, NozzleView>();
  private envPoolId: string | null = null;
  private drag: DragState | null = null;
  private emptyDown: { x: number; y: number } | null = null;
  private pointerObserver: BABYLON.Observer<BABYLON.PointerInfo> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private focusGoal: { target: BABYLON.Vector3; radius: number } | null = null;
  private disposed = false;
  private elapsed = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: ControllerCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.engine = new BABYLON.Engine(canvas, true, {
      antialias: true,
      adaptToDeviceRatio: true,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    this.scene = new BABYLON.Scene(this.engine);
    this.scene.clearColor = new BABYLON.Color4(0.043, 0.071, 0.125, 1);
    this.scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
    this.scene.fogColor = new BABYLON.Color3(0.043, 0.071, 0.125);
    this.scene.fogDensity = 0.006;

    this.camera = new BABYLON.ArcRotateCamera(
      'main-camera',
      -0.72,
      0.74,
      34,
      new BABYLON.Vector3(0, -0.6, 0),
      this.scene,
    );
    this.camera.fov = 0.78;
    this.camera.attachControl(canvas, true);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 160;
    this.camera.lowerRadiusLimit = 5;
    this.camera.upperRadiusLimit = 60;
    this.camera.lowerBetaLimit = 0.12;
    this.camera.upperBetaLimit = Math.PI / 2 - 0.03;
    this.camera.wheelDeltaPercentage = 0.08;
    this.camera.pinchDeltaPercentage = 0.012;
    this.camera.panningSensibility = 0; // 禁用右键平移，避免与框选/拖拽冲突
    this.camera.angularSensibilityX = 900;
    this.camera.angularSensibilityY = 900;

    this.setupLights();

    this.envRoot = new BABYLON.TransformNode('env-root', this.scene);
    this.conflictRoot = new BABYLON.TransformNode('conflict-root', this.scene);
    this.conflictMat = new BABYLON.StandardMaterial('conflict-mat', this.scene);
    this.conflictMat.emissiveColor = BABYLON.Color3.FromHexString('#ff3b3b');
    this.conflictMat.diffuseColor = BABYLON.Color3.FromHexString('#7f1d1d');
    this.conflictMat.specularColor = BABYLON.Color3.Black();

    this.pointerObserver = this.scene.onPointerObservable.add((info) => {
      if (this.disposed) return;
      if (info.type === BABYLON.PointerEventTypes.POINTERDOWN) this.onPointerDown(info.event as PointerEvent);
      else if (info.type === BABYLON.PointerEventTypes.POINTERMOVE) this.onPointerMove(info.event as PointerEvent);
      else if (info.type === BABYLON.PointerEventTypes.POINTERUP) this.onPointerUp(info.event as PointerEvent);
    });
    canvas.addEventListener('pointercancel', this.onPointerCancel);

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.disposed) this.engine.resize();
    });
    this.resizeObserver.observe(canvas);

    this.engine.runRenderLoop(() => this.renderFrame());

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__controller = this;
      (window as unknown as Record<string, unknown>).__BABYLON = BABYLON;
    }
  }

  // ---------------------------------------------------------------- 场景基础

  private setupLights() {
    const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0.2, 1, 0.15), this.scene);
    hemi.intensity = 0.85;
    hemi.diffuse = BABYLON.Color3.FromHexString('#e6f2ff');
    hemi.groundColor = BABYLON.Color3.FromHexString('#16233a');

    const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.45, -1, -0.32), this.scene);
    sun.position = new BABYLON.Vector3(14, 22, 12);
    sun.intensity = 1.25;
    sun.diffuse = BABYLON.Color3.FromHexString('#ffffff');

    this.shadowGen = new BABYLON.ShadowGenerator(2048, sun);
    this.shadowGen.useBlurExponentialShadowMap = true;
    this.shadowGen.blurKernel = 20;
    this.shadowGen.darkness = 0.32;
  }

  private renderFrame() {
    this.elapsed += 1 / 60;
    // 主选中环呼吸脉冲
    const primary = state.primaryId ? this.views.get(state.primaryId) : null;
    if (primary && primary.root.isEnabled()) {
      const s = 1 + 0.06 * Math.sin(this.elapsed * 5);
      primary.ring.scaling.setAll(s);
    }
    // 冲突红点脉冲
    for (let i = 0; i < this.conflictDots.length; i++) {
      const d = this.conflictDots[i];
      if (d.isEnabled()) d.scaling.setAll(1 + 0.35 * Math.sin(this.elapsed * 6 + i));
    }
    // 聚焦相机缓动
    if (this.focusGoal) {
      const t = this.camera.target;
      const g = this.focusGoal.target;
      t.x += (g.x - t.x) * 0.14;
      t.y += (g.y - t.y) * 0.14;
      t.z += (g.z - t.z) * 0.14;
      this.camera.radius += (this.focusGoal.radius - this.camera.radius) * 0.14;
      if (
        BABYLON.Vector3.Distance(this.camera.target, this.focusGoal.target) < 0.05 &&
        Math.abs(this.camera.radius - this.focusGoal.radius) < 0.2
      ) {
        this.focusGoal = null;
      }
    }
    this.scene.render();
  }

  // ------------------------------------------------------- 文字标签 / 工具

  private makePillTexture(
    text: string,
    borderHex: string,
    opts: { width?: number; height?: number; fontSize?: number; bg?: string } = {},
  ): BABYLON.DynamicTexture {
    const W = opts.width ?? 512;
    const H = opts.height ?? 128;
    const tex = new BABYLON.DynamicTexture(`pill-${text}-${Math.floor(Math.random() * 1e6)}`, { width: W, height: H }, this.scene, false);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, W, H);
    const r = Math.min(34, H / 2 - 8);
    const x = 6;
    const y = 6;
    const w = W - 12;
    const h = H - 12;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = opts.bg ?? 'rgba(8, 16, 30, 0.82)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = borderHex;
    ctx.globalAlpha = 0.95;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = `700 ${opts.fontSize ?? 52}px "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = borderHex;
    ctx.fillText(text, W / 2, H / 2 + 3);
    tex.update();
    return tex;
  }

  private makeLabel(
    text: string,
    colorHex: string,
    worldW: number,
    worldH: number,
    fontSize = 52,
    parent?: BABYLON.TransformNode,
  ): { mesh: BABYLON.Mesh; texture: BABYLON.DynamicTexture } {
    const tex = this.makePillTexture(text, colorHex, { fontSize });
    const plane = BABYLON.MeshBuilder.CreatePlane(`label-${text}`, { width: worldW, height: worldH }, this.scene);
    const mat = new BABYLON.StandardMaterial(`label-mat-${text}-${Math.floor(Math.random() * 1e6)}`, this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = BABYLON.Color3.White();
    mat.useAlphaFromDiffuseTexture = true;
    mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    plane.material = mat;
    plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    if (parent) plane.parent = parent;
    return { mesh: plane, texture: tex };
  }

  /** v8 的 Ray.intersectsPlane 返回距离，这里封装为交点 */
  private planeHit(ray: BABYLON.Ray, plane: BABYLON.Plane): BABYLON.Vector3 | null {
    const dist = ray.intersectsPlane(plane);
    if (dist === null || dist === undefined) return null;
    return ray.origin.add(ray.direction.scale(dist));
  }

  private tag(mesh: BABYLON.AbstractMesh, kind: string, id: string) {
    mesh.metadata = { kind, id };
  }

  // ------------------------------------------------------------- 环境构建

  buildEnvironment(pool: PoolDef) {
    // 清理旧环境
    for (const m of this.envRoot.getChildMeshes(false)) {
      m.dispose();
    }
    this.envRoot.getChildTransformNodes(false).forEach((t) => t.dispose());
    for (const t of this.envTextures) t.dispose();
    this.envTextures = [];
    this.zoneVisuals.clear();
    this.floorMesh = null;

    const L = pool.length;
    const W = pool.width;

    // ---- 池底（按剖面起伏的自定义网格 + 瓷砖纹理；v8 CreateGround 不再支持 heightFunction） ----
    const tileTex = new BABYLON.DynamicTexture('floor-tiles', { width: 256, height: 256 }, this.scene);
    {
      const ctx = tileTex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.fillStyle = '#1d3349';
      ctx.fillRect(0, 0, 256, 256);
      const tiles = 2;
      const ts = 256 / tiles;
      const shades = ['#27455f', '#24405a', '#2a4a66', '#223d55'];
      let k = 0;
      for (let iy = 0; iy < tiles; iy++) {
        for (let ix = 0; ix < tiles; ix++) {
          ctx.fillStyle = shades[k % shades.length];
          k++;
          ctx.fillRect(ix * ts + 3, iy * ts + 3, ts - 6, ts - 6);
          ctx.fillStyle = 'rgba(255,255,255,0.04)';
          ctx.fillRect(ix * ts + 3, iy * ts + 3, ts - 6, 6);
        }
      }
      tileTex.update();
    }
    tileTex.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
    tileTex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    tileTex.uScale = L / 2; // 每张纹理含 2×2 块砖 → 每块砖 1m
    tileTex.vScale = W / 2;
    this.envTextures.push(tileTex);

    const floorMat = new BABYLON.StandardMaterial('floor-mat', this.scene);
    floorMat.diffuseTexture = tileTex;
    floorMat.specularColor = BABYLON.Color3.FromHexString('#0b1a2a');
    floorMat.specularPower = 24;

    const floor = new BABYLON.Mesh('pool-floor', this.scene);
    {
      const nx = 120;
      const nz = 28;
      const stride = nx + 1;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let iz = 0; iz <= nz; iz++) {
        const z = -W / 2 + (W * iz) / nz;
        for (let ix = 0; ix <= nx; ix++) {
          const x = -L / 2 + (L * ix) / nx;
          positions.push(x, floorYAt(pool, x), z);
          uvs.push(ix / nx, iz / nz);
        }
      }
      // 绕序与 Babylon CreateGround 一致，法线朝上
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const A = ix + iz * stride;
          const B = A + 1;
          const C = A + stride;
          const D = C + 1;
          indices.push(D, B, A, D, A, C);
        }
      }
      const normals: number[] = [];
      BABYLON.VertexData.ComputeNormals(positions, indices, normals);
      const vd = new BABYLON.VertexData();
      vd.positions = positions;
      vd.indices = indices;
      vd.uvs = uvs;
      vd.normals = normals;
      vd.applyToMesh(floor, true);
    }
    floor.material = floorMat;
    floor.receiveShadows = true;
    floor.parent = this.envRoot;
    this.floorMesh = floor;

    // ---- 池壁与压顶 ----
    const wallMat = new BABYLON.StandardMaterial('wall-mat', this.scene);
    wallMat.diffuseColor = BABYLON.Color3.FromHexString('#2c3f57');
    wallMat.specularColor = BABYLON.Color3.FromHexString('#111c2c');
    const copingMat = new BABYLON.StandardMaterial('coping-mat', this.scene);
    copingMat.diffuseColor = BABYLON.Color3.FromHexString('#51627a');
    copingMat.specularColor = BABYLON.Color3.FromHexString('#9fb4cc');
    copingMat.specularPower = 48;

    const addBox = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: BABYLON.Material) => {
      const b = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
      b.position.set(x, y, z);
      b.material = mat;
      b.receiveShadows = true;
      b.parent = this.envRoot;
      return b;
    };
    addBox('wall-n', L + 0.5, 2.3, 0.28, 0, -0.95, -W / 2, wallMat);
    addBox('wall-s', L + 0.5, 2.3, 0.28, 0, -0.95, W / 2, wallMat);
    addBox('wall-w', 0.28, 2.3, W + 0.5, -L / 2, -0.95, 0, wallMat);
    addBox('wall-e', 0.28, 2.3, W + 0.5, L / 2, -0.95, 0, wallMat);
    addBox('coping-n', L + 0.7, 0.22, 0.42, 0, 0.08, -W / 2, copingMat);
    addBox('coping-s', L + 0.7, 0.22, 0.42, 0, 0.08, W / 2, copingMat);
    addBox('coping-w', 0.42, 0.22, W + 0.7, -L / 2, 0.08, 0, copingMat);
    addBox('coping-e', 0.42, 0.22, W + 0.7, L / 2, 0.08, 0, copingMat);

    // ---- 池底 1m 网格（随剖面起伏，半透明） ----
    const floorGridLines: BABYLON.Vector3[][] = [];
    for (let z = Math.ceil(-W / 2); z <= Math.floor(W / 2); z += 1) {
      const path: BABYLON.Vector3[] = [];
      for (let x = -L / 2; x <= L / 2 + 0.001; x += 0.5) {
        path.push(new BABYLON.Vector3(x, floorYAt(pool, x) + 0.03, z));
      }
      floorGridLines.push(path);
    }
    for (let x = Math.ceil(-L / 2); x <= Math.floor(L / 2); x += 1) {
      const y = floorYAt(pool, x) + 0.03;
      floorGridLines.push([
        new BABYLON.Vector3(x, y, -W / 2),
        new BABYLON.Vector3(x, y, W / 2),
      ]);
    }
    const floorGrid = BABYLON.MeshBuilder.CreateLineSystem('floor-grid', { lines: floorGridLines }, this.scene);
    floorGrid.color = BABYLON.Color3.FromHexString('#38bdf8');
    floorGrid.alpha = 0.22;
    floorGrid.isPickable = false;
    floorGrid.parent = this.envRoot;

    // ---- 半透明水面 + 水深网格 ----
    const waterMat = new BABYLON.StandardMaterial('water-mat', this.scene);
    waterMat.diffuseColor = BABYLON.Color3.FromHexString('#2fa8e0');
    waterMat.emissiveColor = BABYLON.Color3.FromHexString('#075985').scale(0.55);
    waterMat.alpha = 0.15;
    waterMat.specularColor = BABYLON.Color3.FromHexString('#d6f2ff');
    waterMat.specularPower = 128;
    waterMat.backFaceCulling = false;
    const water = BABYLON.MeshBuilder.CreateGround('water-surface', { width: L, height: W, subdivisions: 1 }, this.scene);
    water.position.y = 0.02;
    water.material = waterMat;
    water.isPickable = false;
    water.parent = this.envRoot;

    const waterGridLines: BABYLON.Vector3[][] = [];
    for (let z = Math.ceil(-W / 2); z <= Math.floor(W / 2); z += 1) {
      waterGridLines.push([new BABYLON.Vector3(-L / 2, 0.05, z), new BABYLON.Vector3(L / 2, 0.05, z)]);
    }
    for (let x = Math.ceil(-L / 2); x <= Math.floor(L / 2); x += 1) {
      waterGridLines.push([new BABYLON.Vector3(x, 0.05, -W / 2), new BABYLON.Vector3(x, 0.05, W / 2)]);
    }
    const waterGrid = BABYLON.MeshBuilder.CreateLineSystem('water-grid', { lines: waterGridLines }, this.scene);
    waterGrid.color = BABYLON.Color3.FromHexString('#9be2ff');
    waterGrid.alpha = 0.38;
    waterGrid.isPickable = false;
    waterGrid.parent = this.envRoot;

    // ---- 剖面水深标尺（前沿） ----
    const rulerZ = -W / 2 + 0.5;
    const profilePath: BABYLON.Vector3[] = [];
    for (let x = -L / 2; x <= L / 2 + 0.001; x += 0.5) {
      profilePath.push(new BABYLON.Vector3(x, floorYAt(pool, x) + 0.04, rulerZ));
    }
    const profileLine = BABYLON.MeshBuilder.CreateLines('profile-line', { points: profilePath }, this.scene);
    profileLine.color = BABYLON.Color3.FromHexString('#fbbf24');
    profileLine.alpha = 0.95;
    profileLine.isPickable = false;
    profileLine.parent = this.envRoot;

    const tickLines: BABYLON.Vector3[][] = [];
    for (const p of pool.profile) {
      tickLines.push([
        new BABYLON.Vector3(p.x, -p.depth + 0.03, rulerZ),
        new BABYLON.Vector3(p.x, 0.08, rulerZ),
      ]);
      const lbl = this.makeLabel(`水深 ${p.depth.toFixed(2)}m`, '#fcd34d', 1.15, 0.36, 46);
      this.envTextures.push(lbl.texture);
      lbl.mesh.position.set(p.x, 0.46, rulerZ);
      lbl.mesh.parent = this.envRoot;
    }
    const ticks = BABYLON.MeshBuilder.CreateLineSystem('depth-ticks', { lines: tickLines }, this.scene);
    ticks.color = BABYLON.Color3.FromHexString('#67e8f9');
    ticks.alpha = 0.75;
    ticks.isPickable = false;
    ticks.parent = this.envRoot;

    const rulerTitle = this.makeLabel('水池剖面 · 水深标尺', '#fbbf24', 2.9, 0.44, 44);
    this.envTextures.push(rulerTitle.texture);
    rulerTitle.mesh.position.set(-L / 2 + 2.6, 0.55, rulerZ);
    rulerTitle.mesh.parent = this.envRoot;

    // ---- 管沟 + 管道 ----
    const trenchMat = new BABYLON.StandardMaterial('trench-mat', this.scene);
    trenchMat.diffuseColor = BABYLON.Color3.FromHexString('#141d2b');
    trenchMat.specularColor = BABYLON.Color3.Black();
    const pipeMat = new BABYLON.StandardMaterial('pipe-mat', this.scene);
    pipeMat.diffuseColor = BABYLON.Color3.FromHexString('#8fa3bd');
    pipeMat.specularColor = BABYLON.Color3.FromHexString('#e2e8f0');
    pipeMat.specularPower = 72;

    for (const t of pool.trenches) {
      for (let i = 0; i < t.path.length - 1; i++) {
        const a = t.path[i];
        const b = t.path[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 1e-4) continue;
        const dir = new BABYLON.Vector3(dx / len, 0, dz / len);
        const midX = (a.x + b.x) / 2;
        const midZ = (a.z + b.z) / 2;
        const strip = BABYLON.MeshBuilder.CreateBox(`trench-${t.id}-${i}`, { width: t.width, height: 0.03, depth: len + 0.04 }, this.scene);
        strip.position.set(midX, floorYAt(pool, midX) + 0.02, midZ);
        const q = new BABYLON.Quaternion();
        BABYLON.Quaternion.FromUnitVectorsToRef(BABYLON.Vector3.Forward(), dir, q);
        strip.rotationQuaternion = q;
        strip.material = trenchMat;
        strip.receiveShadows = true;
        strip.isPickable = false;
        strip.parent = this.envRoot;
      }
      const pipePath = t.path.map(
        (p) => new BABYLON.Vector3(p.x, floorYAt(pool, p.x) + 0.11, p.z),
      );
      const pipeR = Math.max(0.03, t.dn / 2000);
      const pipe = BABYLON.MeshBuilder.CreateTube(`pipe-${t.id}`, { path: pipePath, radius: pipeR, tessellation: 12, cap: BABYLON.Mesh.CAP_ALL }, this.scene);
      pipe.material = pipeMat;
      pipe.isPickable = false;
      pipe.parent = this.envRoot;
      const mx = t.path.reduce((s, p) => s + p.x, 0) / t.path.length;
      const mz = t.path.reduce((s, p) => s + p.z, 0) / t.path.length;
      const tl = this.makeLabel(`${t.name} DN${t.dn}`, '#9fb6d4', 1.9, 0.36, 44);
      this.envTextures.push(tl.texture);
      tl.mesh.position.set(mx, floorYAt(pool, mx) + 0.55, mz);
      tl.mesh.parent = this.envRoot;
    }

    // ---- 水型分区 ----
    for (const z of pool.zones) {
      const cx = (z.rect.minX + z.rect.maxX) / 2;
      const cz = (z.rect.minZ + z.rect.maxZ) / 2;
      const zw = z.rect.maxX - z.rect.minX;
      const zd = z.rect.maxZ - z.rect.minZ;
      const color = BABYLON.Color3.FromHexString(z.color);

      const fillMat = new BABYLON.StandardMaterial(`zone-fill-${z.id}`, this.scene);
      fillMat.diffuseColor = color;
      fillMat.emissiveColor = color.scale(0.25);
      fillMat.alpha = 0.07;
      fillMat.disableLighting = true;
      fillMat.backFaceCulling = false;
      const fill = BABYLON.MeshBuilder.CreateGround(`zone-fill-${z.id}`, { width: zw, height: zd, subdivisions: 1 }, this.scene);
      fill.position.set(cx, 0.06, cz);
      fill.material = fillMat;
      fill.isPickable = false;
      fill.parent = this.envRoot;

      const y = 0.09;
      const borderLines = [
        [
          new BABYLON.Vector3(z.rect.minX, y, z.rect.minZ),
          new BABYLON.Vector3(z.rect.maxX, y, z.rect.minZ),
          new BABYLON.Vector3(z.rect.maxX, y, z.rect.maxZ),
          new BABYLON.Vector3(z.rect.minX, y, z.rect.maxZ),
          new BABYLON.Vector3(z.rect.minX, y, z.rect.minZ),
        ],
      ];
      const border = BABYLON.MeshBuilder.CreateLineSystem(`zone-border-${z.id}`, { lines: borderLines }, this.scene);
      border.color = color;
      border.alpha = 0.4;
      border.isPickable = false;
      border.parent = this.envRoot;

      const label = this.makeLabel(`${z.name} · ${z.waterType}`, z.color, 2.7, 0.5, 42);
      this.envTextures.push(label.texture);
      label.mesh.position.set(cx, 0.75, cz);
      label.mesh.parent = this.envRoot;

      this.zoneVisuals.set(z.id, { fillMat, border, label: label.mesh, color });
    }
  }

  // ------------------------------------------------------------- 喷头视图

  private createNozzleView(n: Nozzle): NozzleView {
    const pool = state.pool;
    const model: NozzleModel = MODEL_MAP.get(n.modelId) ?? state.catalog[0];
    const root = new BABYLON.TransformNode(`nozzle-${n.id}`, this.scene);
    root.position.set(n.x, floorYAt(pool, n.x), n.z);

    const flangeR = 0.045 + (model.dn / 1000) * 0.9;
    const pipeR = Math.max(0.018, (model.dn / 1000) * 0.5);
    const bodyR = clamp(flangeR * 0.62, 0.05, 0.085);

    const metalDark = new BABYLON.StandardMaterial(`metal-dark-${n.id}`, this.scene);
    metalDark.diffuseColor = BABYLON.Color3.FromHexString('#46546b');
    metalDark.specularColor = BABYLON.Color3.FromHexString('#c9d8ec');
    metalDark.specularPower = 64;
    const metalLight = new BABYLON.StandardMaterial(`metal-light-${n.id}`, this.scene);
    metalLight.diffuseColor = BABYLON.Color3.FromHexString('#b9c7db');
    metalLight.specularColor = BABYLON.Color3.White();
    metalLight.specularPower = 80;
    const bodyMat = new BABYLON.StandardMaterial(`body-${n.id}`, this.scene);
    const bodyColor = BABYLON.Color3.FromHexString(model.color);
    bodyMat.diffuseColor = bodyColor.scale(0.55);
    bodyMat.emissiveColor = bodyColor.scale(0.28);
    bodyMat.specularColor = BABYLON.Color3.White();
    bodyMat.specularPower = 56;

    const ringMat = new BABYLON.StandardMaterial(`ring-${n.id}`, this.scene);
    ringMat.emissiveColor = BABYLON.Color3.FromHexString('#22d3ee');
    ringMat.diffuseColor = BABYLON.Color3.FromHexString('#0e7490');
    ringMat.disableLighting = true;

    const arrowMat = new BABYLON.StandardMaterial(`arrow-${n.id}`, this.scene);
    arrowMat.emissiveColor = BABYLON.Color3.FromHexString('#22d3ee');
    arrowMat.diffuseColor = BABYLON.Color3.FromHexString('#0e7490');
    arrowMat.disableLighting = true;

    const elevMat = new BABYLON.StandardMaterial(`elev-arc-${n.id}`, this.scene);
    elevMat.emissiveColor = BABYLON.Color3.FromHexString('#f59e0b');
    elevMat.diffuseColor = BABYLON.Color3.FromHexString('#92400e');
    elevMat.disableLighting = true;

    const knobMat = new BABYLON.StandardMaterial(`knob-${n.id}`, this.scene);
    knobMat.emissiveColor = BABYLON.Color3.FromHexString('#fbbf24');
    knobMat.diffuseColor = BABYLON.Color3.FromHexString('#b45309');
    knobMat.disableLighting = true;

    const arcMat = new BABYLON.StandardMaterial(`arc-${n.id}`, this.scene);
    arcMat.emissiveColor = BABYLON.Color3.FromHexString('#22d3ee');
    arcMat.diffuseColor = BABYLON.Color3.FromHexString('#0e7490');
    arcMat.alpha = 0.9;
    arcMat.specularColor = BABYLON.Color3.Black();

    const arcGlowMat = new BABYLON.StandardMaterial(`arc-glow-${n.id}`, this.scene);
    arcGlowMat.emissiveColor = BABYLON.Color3.FromHexString('#22d3ee');
    arcGlowMat.diffuseColor = BABYLON.Color3.Black();
    arcGlowMat.alpha = 0.16;
    arcGlowMat.disableLighting = true;

    const dotMat = new BABYLON.StandardMaterial(`dot-${n.id}`, this.scene);
    dotMat.emissiveColor = BABYLON.Color3.FromHexString('#e0fbff');
    dotMat.disableLighting = true;

    const hitMat = new BABYLON.StandardMaterial(`hit-${n.id}`, this.scene);
    hitMat.alpha = 0;
    hitMat.disableDepthWrite = true;
    hitMat.backFaceCulling = false;

    const cast = (m: BABYLON.Mesh) => {
      this.shadowGen?.addShadowCaster(m);
      return m;
    };

    // 底座法兰（按接管口径 dn 缩放）
    const flange = cast(
      BABYLON.MeshBuilder.CreateCylinder(`flange-${n.id}`, { diameterTop: flangeR * 1.84, diameterBottom: flangeR * 2, height: 0.07, tessellation: 28 }, this.scene),
    );
    flange.position.y = 0.035;
    flange.material = metalDark;
    flange.parent = root;
    this.tag(flange, 'nozzle', n.id);

    const flangeRing = BABYLON.MeshBuilder.CreateTorus(`flange-ring-${n.id}`, { diameter: flangeR * 1.7, thickness: 0.018, tessellation: 28 }, this.scene);
    flangeRing.rotation.x = Math.PI / 2;
    flangeRing.position.y = 0.075;
    flangeRing.material = metalLight;
    flangeRing.parent = root;
    this.tag(flangeRing, 'nozzle', n.id);

    const riser = cast(
      BABYLON.MeshBuilder.CreateCylinder(`riser-${n.id}`, { diameter: pipeR * 2, height: 0.16, tessellation: 16 }, this.scene),
    );
    riser.position.y = 0.15;
    riser.material = metalLight;
    riser.parent = root;
    this.tag(riser, 'nozzle', n.id);

    const body = cast(
      BABYLON.MeshBuilder.CreateCylinder(`body-${n.id}`, { diameter: bodyR * 2, height: 0.12, tessellation: 24 }, this.scene),
    );
    body.position.y = 0.29;
    body.material = bodyMat;
    body.parent = root;
    this.tag(body, 'nozzle', n.id);

    const head = cast(
      BABYLON.MeshBuilder.CreateCylinder(`head-${n.id}`, { diameter: bodyR * 1.5, height: 0.08, tessellation: 24 }, this.scene),
    );
    head.position.y = 0.36;
    head.material = bodyMat;
    head.parent = root;
    this.tag(head, 'nozzle', n.id);

    // 朝向/仰角联动的炮管
    const barrel = cast(
      BABYLON.MeshBuilder.CreateCylinder(`barrel-${n.id}`, { diameter: Math.max(0.05, pipeR * 1.5), height: 0.16, tessellation: 14 }, this.scene),
    );
    barrel.material = metalLight;
    barrel.parent = root;
    this.tag(barrel, 'nozzle', n.id);

    // 选中环
    const ring = BABYLON.MeshBuilder.CreateTorus(`ring-${n.id}`, { diameter: flangeR * 4.1, thickness: 0.028, tessellation: 40 }, this.scene);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.03;
    ring.material = ringMat;
    ring.parent = root;
    ring.setEnabled(false);
    this.tag(ring, 'nozzle', n.id);

    // 编号标签
    const label = this.makeLabel(n.code, model.color, 1.05, 0.34, 56, root);
    label.mesh.position.set(0, 1.02, 0);
    label.mesh.setEnabled(false);

    // ---- 朝向箭头（沿 XZ 方向） ----
    const headingShaft = BABYLON.MeshBuilder.CreateCylinder(`h-shaft-${n.id}`, { diameter: 0.05, height: 0.62, tessellation: 12 }, this.scene);
    headingShaft.material = arrowMat;
    headingShaft.parent = root;
    this.tag(headingShaft, 'heading', n.id);

    const headingCone = BABYLON.MeshBuilder.CreateCylinder(`h-cone-${n.id}`, { diameterTop: 0, diameterBottom: 0.14, height: 0.22, tessellation: 18 }, this.scene);
    headingCone.material = arrowMat;
    headingCone.parent = root;
    this.tag(headingCone, 'heading', n.id);

    const headingPivotDot = BABYLON.MeshBuilder.CreateSphere(`h-pivot-${n.id}`, { diameter: 0.13, segments: 12 }, this.scene);
    headingPivotDot.material = arrowMat;
    headingPivotDot.parent = root;
    headingPivotDot.position.y = HEADING_PIVOT_Y;
    this.tag(headingPivotDot, 'heading', n.id);

    const headingHit = BABYLON.MeshBuilder.CreateSphere(`h-hit-${n.id}`, { diameter: 0.34, segments: 10 }, this.scene);
    headingHit.material = hitMat;
    headingHit.parent = root;
    this.tag(headingHit, 'heading', n.id);

    // ---- 仰角圆弧 + 旋钮（圆弧在朝向对应的竖直平面内） ----
    const elevKnob = BABYLON.MeshBuilder.CreateSphere(`e-knob-${n.id}`, { diameter: 0.14, segments: 16 }, this.scene);
    elevKnob.material = knobMat;
    elevKnob.parent = root;
    this.tag(elevKnob, 'elevation', n.id);

    const elevKnobHit = BABYLON.MeshBuilder.CreateSphere(`e-hit-${n.id}`, { diameter: 0.32, segments: 10 }, this.scene);
    elevKnobHit.material = hitMat;
    elevKnobHit.parent = root;
    this.tag(elevKnobHit, 'elevation', n.id);

    // 抛物线顶点 / 落点标记
    const peakDot = BABYLON.MeshBuilder.CreateSphere(`peak-${n.id}`, { diameter: 0.13, segments: 12 }, this.scene);
    peakDot.material = dotMat;
    peakDot.parent = root;
    peakDot.setEnabled(false);
    peakDot.isPickable = false;
    const endDot = BABYLON.MeshBuilder.CreateSphere(`end-${n.id}`, { diameter: 0.11, segments: 12 }, this.scene);
    endDot.material = dotMat;
    endDot.parent = root;
    endDot.setEnabled(false);
    endDot.isPickable = false;

    const view: NozzleView = {
      id: n.id,
      root,
      bodyMat,
      ringMat,
      arrowMat,
      elevMat,
      knobMat,
      arcMat,
      arcGlowMat,
      dotMat,
      ring,
      label: label.mesh,
      labelTex: label.texture,
      barrel,
      headingShaft,
      headingCone,
      headingHit,
      headingPivotDot,
      elevArc: null,
      elevKnob,
      elevKnobHit,
      arcTube: null,
      arcGlow: null,
      peakDot,
      endDot,
      gizmoSig: '',
      arcSig: '',
    };
    this.layoutHeading(view, n);
    this.rebuildElevArc(view, n);
    return view;
  }

  private removeView(id: string) {
    const v = this.views.get(id);
    if (!v) return;
    v.root.getChildMeshes(false).forEach((m) => m.dispose());
    v.root.dispose();
    v.labelTex.dispose();
    [v.bodyMat, v.ringMat, v.arrowMat, v.elevMat, v.knobMat, v.arcMat, v.arcGlowMat, v.dotMat].forEach((m) => m.dispose());
    this.views.delete(id);
  }

  private layoutHeading(v: NozzleView, n: Nozzle) {
    const yaw = n.heading * DEG;
    const h = new BABYLON.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const q = new BABYLON.Quaternion();
    BABYLON.Quaternion.FromUnitVectorsToRef(UP, h, q);
    v.headingShaft.rotationQuaternion = q;
    v.headingCone.rotationQuaternion = q;
    // 轴长 0.62：中心在 0.31；锥中心在 0.73（锥尖约 0.84）
    v.headingShaft.position.set(h.x * 0.31, HEADING_PIVOT_Y, h.z * 0.31);
    v.headingCone.position.set(h.x * 0.73, HEADING_PIVOT_Y, h.z * 0.73);
    v.headingHit.position.set(h.x * HEADING_TIP_REACH, HEADING_PIVOT_Y, h.z * HEADING_TIP_REACH);
  }

  private rebuildElevArc(v: NozzleView, n: Nozzle) {
    if (v.elevArc) {
      v.elevArc.dispose();
      v.elevArc = null;
    }
    const yaw = n.heading * DEG;
    const h = new BABYLON.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const pts: BABYLON.Vector3[] = [];
    for (let a = 0; a <= 82; a += 4) {
      const r = a * DEG;
      pts.push(
        new BABYLON.Vector3(
          ELEV_RADIUS * Math.cos(r) * h.x,
          ELEV_CENTER_Y + ELEV_RADIUS * Math.sin(r),
          ELEV_RADIUS * Math.cos(r) * h.z,
        ),
      );
    }
    const arc = BABYLON.MeshBuilder.CreateTube(`elev-arc-${v.id}`, { path: pts, radius: 0.017, tessellation: 8 }, this.scene);
    arc.material = v.elevMat;
    arc.parent = v.root;
    this.tag(arc, 'elevation', v.id);
    v.elevArc = arc;
  }

  private rebuildArc(v: NozzleView, n: Nozzle, model: NozzleModel, mode: 'primary' | 'multi' | 'conflict' | 'none') {
    if (v.arcTube) {
      v.arcTube.dispose();
      v.arcTube = null;
    }
    if (v.arcGlow) {
      v.arcGlow.dispose();
      v.arcGlow = null;
    }
    v.peakDot.setEnabled(false);
    v.endDot.setEnabled(false);
    if (mode === 'none') return;

    const arc = buildArc(n, model, state.pool, 64);
    const rp = v.root.position;
    const pts = arc.points.map((p) => new BABYLON.Vector3(p.x - rp.x, p.y - rp.y, p.z - rp.z));
    const isRed = mode === 'conflict';
    const colorHex = isRed ? '#ff4444' : mode === 'primary' ? '#22d3ee' : '#7dd3fc';
    const color = BABYLON.Color3.FromHexString(colorHex);
    v.arcMat.emissiveColor = color;
    v.arcMat.diffuseColor = color.scale(0.4);
    v.arcMat.alpha = isRed ? 0.95 : 0.9;

    const radius = mode === 'primary' ? 0.045 : mode === 'multi' ? 0.03 : 0.022;
    const tube = BABYLON.MeshBuilder.CreateTube(`water-arc-${n.id}`, { path: pts, radius, tessellation: 10, cap: BABYLON.Mesh.CAP_ALL }, this.scene);
    tube.material = v.arcMat;
    tube.parent = v.root;
    tube.isPickable = false;
    v.arcTube = tube;

    if (mode === 'primary') {
      v.arcGlowMat.emissiveColor = color;
      v.arcGlowMat.alpha = 0.16;
      const glow = BABYLON.MeshBuilder.CreateTube(`water-glow-${n.id}`, { path: pts, radius: radius * 2.3, tessellation: 10 }, this.scene);
      glow.material = v.arcGlowMat;
      glow.parent = v.root;
      glow.isPickable = false;
      v.arcGlow = glow;

      v.peakDot.position.copyFrom(pts[Math.floor(pts.length / 2)]);
      v.endDot.position.copyFrom(pts[pts.length - 1]);
      v.peakDot.setEnabled(true);
      v.endDot.setEnabled(true);
    }
  }

  // ------------------------------------------------------------- 状态同步

  sync() {
    if (this.disposed) return;
    const s = state;
    if (this.envPoolId !== s.pool.id) {
      this.buildEnvironment(s.pool);
      this.envPoolId = s.pool.id;
    }

    // 清理已删除视图
    const liveIds = new Set(s.nozzles.map((n) => n.id));
    for (const id of [...this.views.keys()]) {
      if (!liveIds.has(id)) this.removeView(id);
    }

    // 当前分区下涉及冲突的喷头集合（3D 标红只显示当前分区相关对）
    const activeZoneId = s.activeZoneId;
    const zoneOf = new Map(s.nozzles.map((n) => [n.id, n.zoneId]));
    const activeConflictIds = new Set<string>();
    const activePairs = s.interferenceEnabled
      ? s.conflicts.filter((c) => zoneOf.get(c.aId) === activeZoneId || zoneOf.get(c.bId) === activeZoneId)
      : [];
    for (const c of activePairs) {
      activeConflictIds.add(c.aId);
      activeConflictIds.add(c.bId);
    }

    for (const n of s.nozzles) {
      let v = this.views.get(n.id);
      if (!v) {
        v = this.createNozzleView(n);
        this.views.set(n.id, v);
      }
      this.updateView(v, n, activeConflictIds.has(n.id));
    }

    // 分区视觉高亮
    for (const z of s.pool.zones) {
      const zv = this.zoneVisuals.get(z.id);
      if (!zv) continue;
      const active = z.id === activeZoneId;
      zv.fillMat.alpha = active ? 0.18 : 0.06;
      zv.border.alpha = active ? 0.95 : 0.35;
      zv.label.scaling.setAll(active ? 1.12 : 0.9);
    }

    this.updateConflictLayer(activePairs);
  }

  private updateView(v: NozzleView, n: Nozzle, conflictActive: boolean) {
    const pool = state.pool;
    const model = MODEL_MAP.get(n.modelId) ?? state.catalog[0];
    v.root.position.set(n.x, floorYAt(pool, n.x), n.z);
    v.root.setEnabled(n.zoneId === state.activeZoneId);

    // 炮管朝向 = 朝向角 + 仰角
    const alpha = n.elevation * DEG;
    const yaw = n.heading * DEG;
    const jet = new BABYLON.Vector3(Math.cos(alpha) * Math.cos(yaw), Math.sin(alpha), Math.cos(alpha) * Math.sin(yaw));
    const bq = new BABYLON.Quaternion();
    BABYLON.Quaternion.FromUnitVectorsToRef(UP, jet, bq);
    v.barrel.rotationQuaternion = bq;
    v.barrel.position.set(jet.x * 0.08, ELEV_CENTER_Y + jet.y * 0.08, jet.z * 0.08);

    this.layoutHeading(v, n);

    // 仰角旋钮位置
    const ke = n.elevation * DEG;
    const kx = ELEV_RADIUS * Math.cos(ke) * Math.cos(yaw);
    const ky = ELEV_CENTER_Y + ELEV_RADIUS * Math.sin(ke);
    const kz = ELEV_RADIUS * Math.cos(ke) * Math.sin(yaw);
    v.elevKnob.position.set(kx, ky, kz);
    v.elevKnobHit.position.set(kx, ky, kz);

    const gizmoSig = `${n.heading.toFixed(1)}|${n.elevation.toFixed(1)}`;
    if (gizmoSig !== v.gizmoSig) {
      v.gizmoSig = gizmoSig;
      this.rebuildElevArc(v, n);
    }

    const isPrimary = state.primaryId === n.id;
    const isSelected = state.selectedIds.includes(n.id);
    const mode: 'primary' | 'multi' | 'conflict' | 'none' = isPrimary
      ? 'primary'
      : isSelected
        ? 'multi'
        : conflictActive
          ? 'conflict'
          : 'none';
    const arcSig = `${n.x.toFixed(3)}|${n.z.toFixed(3)}|${n.heading.toFixed(2)}|${n.elevation.toFixed(2)}|${n.modelId}|${mode}`;
    if (arcSig !== v.arcSig) {
      v.arcSig = arcSig;
      this.rebuildArc(v, n, model, mode);
    }

    v.ring.setEnabled(isSelected);
    const gizmoOn = isPrimary;
    v.headingShaft.setEnabled(gizmoOn);
    v.headingCone.setEnabled(gizmoOn);
    v.headingHit.setEnabled(gizmoOn);
    v.headingPivotDot.setEnabled(gizmoOn);
    if (v.elevArc) v.elevArc.setEnabled(gizmoOn);
    v.elevKnob.setEnabled(gizmoOn);
    v.elevKnobHit.setEnabled(gizmoOn);
    v.label.setEnabled(isSelected || (state.interferenceEnabled && conflictActive));
  }

  private updateConflictLayer(pairs: ConflictPair[]) {
    for (const m of this.conflictRoot.getChildMeshes(false)) m.dispose();
    this.conflictDots = [];
    if (!state.interferenceEnabled) return;
    for (const c of pairs) {
      for (const p of [c.pointA, c.pointB]) {
        const dot = BABYLON.MeshBuilder.CreateSphere('conflict-dot', { diameter: 0.24, segments: 14 }, this.scene);
        dot.position.set(p.x, p.y, p.z);
        dot.material = this.conflictMat;
        dot.parent = this.conflictRoot;
        dot.isPickable = false;
        this.conflictDots.push(dot);
      }
      const link = BABYLON.MeshBuilder.CreateLines(
        'conflict-link',
        {
          points: [
            new BABYLON.Vector3(c.pointA.x, c.pointA.y, c.pointA.z),
            new BABYLON.Vector3(c.pointB.x, c.pointB.y, c.pointB.z),
          ],
        },
        this.scene,
      );
      link.color = BABYLON.Color3.FromHexString('#ff5252');
      link.alpha = 0.95;
      link.parent = this.conflictRoot;
      link.isPickable = false;
    }
  }

  // ------------------------------------------------------------- 指针交互

  private pickTagged(): BABYLON.PickingInfo | null {
    return this.scene.pick(
      this.scene.pointerX,
      this.scene.pointerY,
      (m) => {
        const k = (m as BABYLON.AbstractMesh).metadata?.kind;
        return k === 'nozzle' || k === 'heading' || k === 'elevation';
      },
    );
  }

  private onPointerDown(ev: PointerEvent) {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    this.focusGoal = null;
    const rect = this.canvas.getBoundingClientRect();

    if (state.boxSelectMode) {
      this.camera.inputs.detachElement();
      const startRect: MarqueeRect = { x: ev.clientX - rect.left, y: ev.clientY - rect.top, w: 0, h: 0 };
      this.drag = {
        kind: 'marquee',
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        clientX: ev.clientX,
        clientY: ev.clientY,
        planeY: 0,
        shiftKey: ev.shiftKey,
        rect: startRect,
      };
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
      this.callbacks.onMarquee?.(startRect);
      return;
    }

    const pick = this.pickTagged();
    const meta = pick?.hit ? (pick.pickedMesh?.metadata as { kind: string; id: string } | undefined) : undefined;
    if (meta) {
      const n = state.nozzles.find((x) => x.id === meta.id);
      if (!n) return;
      if (meta.kind === 'nozzle') {
        actions.pointerSelect(meta.id, ev.shiftKey || ev.ctrlKey || ev.metaKey);
        this.sync();
        this.beginDrag('move', meta.id, ev, n);
      } else if (meta.kind === 'heading') {
        actions.pointerSelect(meta.id, false);
        this.sync();
        this.beginDrag('heading', meta.id, ev, n);
      } else {
        actions.pointerSelect(meta.id, false);
        this.sync();
        this.beginDrag('elevation', meta.id, ev, n);
      }
      return;
    }
    this.emptyDown = { x: ev.clientX, y: ev.clientY };
  }

  private beginDrag(kind: DragKind, id: string, ev: PointerEvent, n: Nozzle) {
    const v = this.views.get(id);
    const rootY = v ? v.root.position.y : floorYAt(state.pool, n.x);
    this.camera.inputs.detachElement();
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    this.canvas.style.cursor = 'grabbing';
    this.drag = {
      kind,
      id,
      pointerId: ev.pointerId,
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      clientX: ev.clientX,
      clientY: ev.clientY,
      planeY: kind === 'heading' ? rootY + HEADING_PIVOT_Y : rootY + ELEV_CENTER_Y,
      shiftKey: ev.shiftKey,
    };
  }

  private onPointerMove(ev: PointerEvent) {
    if (!this.drag) {
      // 悬停光标
      const pick = this.pickTagged();
      const kind = pick?.hit ? (pick.pickedMesh?.metadata as { kind?: string } | undefined)?.kind : undefined;
      this.canvas.style.cursor = kind === 'nozzle' ? 'grab' : kind ? 'pointer' : 'default';
      return;
    }
    const d = this.drag;
    d.clientX = ev.clientX;
    d.clientY = ev.clientY;

    if (d.kind === 'marquee') {
      const canvasRect = this.canvas.getBoundingClientRect();
      const x0 = Math.min(d.startClientX, ev.clientX) - canvasRect.left;
      const y0 = Math.min(d.startClientY, ev.clientY) - canvasRect.top;
      const x1 = Math.max(d.startClientX, ev.clientX) - canvasRect.left;
      const y1 = Math.max(d.startClientY, ev.clientY) - canvasRect.top;
      const rect: MarqueeRect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      d.rect = rect;
      this.callbacks.onMarquee?.(rect);
      return;
    }

    const n = state.nozzles.find((x) => x.id === d.id);
    if (!n) return;
    const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, BABYLON.Matrix.Identity(), this.camera);

    if (d.kind === 'move') {
      const plane = new BABYLON.Plane(0, 1, 0, -d.planeY);
      const hit = this.planeHit(ray, plane);
      if (hit) {
        const bx = state.pool.length / 2 - 0.2;
        const bz = state.pool.width / 2 - 0.2;
        const x = clamp(hit.x, -bx, bx);
        const z = clamp(hit.z, -bz, bz);
        actions.patchNozzle(d.id!, { x: round3(x), z: round3(z) });
        this.sync();
      }
    } else if (d.kind === 'heading') {
      const plane = new BABYLON.Plane(0, 1, 0, -d.planeY);
      const hit = this.planeHit(ray, plane);
      if (hit) {
        let yaw = (Math.atan2(hit.z - n.z, hit.x - n.x) * 180) / Math.PI;
        if (yaw < 0) yaw += 360;
        actions.patchNozzle(d.id!, { heading: round1(yaw) });
        this.sync();
      }
    } else if (d.kind === 'elevation') {
      const rootY = floorYAt(state.pool, n.x);
      const center = new BABYLON.Vector3(n.x, rootY + ELEV_CENTER_Y, n.z);
      const yaw = n.heading * DEG;
      const h = new BABYLON.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
      const normal = new BABYLON.Vector3(-Math.sin(yaw), 0, Math.cos(yaw));
      const plane = BABYLON.Plane.FromPositionAndNormal(center, normal);
      const hit = this.planeHit(ray, plane);
      if (hit) {
        const v = hit.subtract(center);
        const along = BABYLON.Vector3.Dot(v, h);
        let ang = (Math.atan2(v.y, along) * 180) / Math.PI;
        ang = clamp(ang, ELEVATION_MIN, ELEVATION_MAX);
        actions.patchNozzle(d.id!, { elevation: round1(ang) });
        this.sync();
      }
    }
  }

  private onPointerUp(ev: PointerEvent) {
    if (this.drag?.kind === 'marquee') {
      this.finishMarquee(ev);
      return;
    }
    if (this.drag) {
      this.endDrag();
      return;
    }
    if (this.emptyDown) {
      const dx = ev.clientX - this.emptyDown.x;
      const dy = ev.clientY - this.emptyDown.y;
      if (Math.hypot(dx, dy) < 6) actions.clearSelection();
      this.emptyDown = null;
    }
  }

  private onPointerCancel = () => {
    if (this.drag?.kind === 'marquee') this.callbacks.onMarquee?.(null);
    this.endDrag();
  };

  private endDrag() {
    const d = this.drag;
    this.drag = null;
    this.canvas.style.cursor = 'default';
    if (d) {
      try {
        this.canvas.releasePointerCapture(d.pointerId);
      } catch {
        /* ignore */
      }
    }
    this.camera.inputs.attachElement();
    this.sync();
  }

  private finishMarquee(ev: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    this.callbacks.onMarquee?.(null);
    this.canvas.style.cursor = 'default';
    if (d) {
      try {
        this.canvas.releasePointerCapture(d.pointerId);
      } catch {
        /* ignore */
      }
    }
    this.camera.inputs.attachElement();

    const r = d?.rect;
    if (r && r.w > 8 && r.h > 8) {
      const rect = this.canvas.getBoundingClientRect();
      const rw = this.engine.getRenderWidth();
      const rh = this.engine.getRenderHeight();
      const vp = this.camera.viewport.toGlobal(rw, rh);
      const ids: string[] = [];
      for (const n of state.nozzles) {
        if (n.zoneId !== state.activeZoneId) continue;
        const p = new BABYLON.Vector3(n.x, floorYAt(state.pool, n.x) + 0.4, n.z);
        const proj = BABYLON.Vector3.Project(p, BABYLON.Matrix.Identity(), this.scene.getTransformMatrix(), vp);
        const cx = (proj.x * rect.width) / rw;
        const cy = (proj.y * rect.height) / rh;
        if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) ids.push(n.id);
      }
      if (d?.shiftKey) {
        const merged = new Set([...state.selectedIds, ...ids]);
        actions.setSelection([...merged]);
      } else {
        actions.setSelection(ids);
      }
      if (ids.length === 0) actions.showToast('框选范围内没有当前分区的喷头', 'info');
    }
    this.sync();
    void ev;
  }

  /** 世界坐标 → 浏览器视口 CSS 坐标（供自动化/外部定位） */
  projectClient(p: BABYLON.Vector3): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const rw = this.engine.getRenderWidth();
    const rh = this.engine.getRenderHeight();
    const vp = this.camera.viewport.toGlobal(rw, rh);
    const proj = BABYLON.Vector3.Project(p, BABYLON.Matrix.Identity(), this.scene.getTransformMatrix(), vp);
    return {
      x: rect.left + (proj.x * rect.width) / rw,
      y: rect.top + (proj.y * rect.height) / rh,
    };
  }

  /** 某喷头手柄/本体当前在视口中的坐标 */
  handleScreen(id: string, kind: 'body' | 'heading' | 'elevation', bodyDy = 0.3): { x: number; y: number } | null {
    const n = state.nozzles.find((x) => x.id === id);
    const v = this.views.get(id);
    if (!n || !v) return null;
    const rootY = v.root.position.y;
    const yaw = n.heading * DEG;
    let w: BABYLON.Vector3;
    if (kind === 'heading') {
      w = new BABYLON.Vector3(n.x + Math.cos(yaw) * HEADING_TIP_REACH, rootY + HEADING_PIVOT_Y, n.z + Math.sin(yaw) * HEADING_TIP_REACH);
    } else if (kind === 'elevation') {
      const e = n.elevation * DEG;
      w = new BABYLON.Vector3(
        n.x + ELEV_RADIUS * Math.cos(e) * Math.cos(yaw),
        rootY + ELEV_CENTER_Y + ELEV_RADIUS * Math.sin(e),
        n.z + ELEV_RADIUS * Math.cos(e) * Math.sin(yaw),
      );
    } else {
      w = new BABYLON.Vector3(n.x, rootY + bodyDy, n.z);
    }
    return this.projectClient(w);
  }

  /** HTML5 拖放：把客户端坐标换算到池底交点 */
  pickFloorClient(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const pick = this.scene.pick(x, y, (m) => m === this.floorMesh);
    if (pick?.hit && pick.pickedPoint) {
      return { x: pick.pickedPoint.x, z: pick.pickedPoint.z };
    }
    const ray = this.scene.createPickingRay(x, y, BABYLON.Matrix.Identity(), this.camera);
    const hit = this.planeHit(ray, new BABYLON.Plane(0, 1, 0, 0));
    if (hit) {
      return {
        x: clamp(hit.x, -state.pool.length / 2 + 0.3, state.pool.length / 2 - 0.3),
        z: clamp(hit.z, -state.pool.width / 2 + 0.3, state.pool.width / 2 - 0.3),
      };
    }
    return null;
  }

  // ------------------------------------------------------------- 外部指令

  focusNozzle(id: string) {
    const n = state.nozzles.find((x) => x.id === id);
    if (!n) return;
    this.focusGoal = {
      target: new BABYLON.Vector3(n.x, floorYAt(state.pool, n.x) + 0.7, n.z),
      radius: 15,
    };
  }

  resetCamera() {
    this.focusGoal = null;
    this.camera.alpha = -0.72;
    this.camera.beta = 0.74;
    this.camera.radius = 34;
    this.camera.fov = 0.78;
    this.camera.setTarget(new BABYLON.Vector3(0, -0.6, 0));
  }

  dispose() {
    this.disposed = true;
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    if (this.pointerObserver) this.scene.onPointerObservable.remove(this.pointerObserver);
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
