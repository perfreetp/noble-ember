// three.js 场景管理器：地形测量网格、有色半透明植被块、产品网面（图案/遮光率）、
// 支撑立杆与拖拽、勘察照片站位/视域、manifold 压实高亮、露缝热力、相机方位对照。
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getSurvey, terrainHeight, azToDir } from '../core/terrain';
import { VEGETATION, PHOTOS, getProduct } from '../core/site-data';
import { buildNetGrid, computeFoldEvents, vegEllipsoid, anchorPoint, restQuery, mapBaseUV } from '../core/rig';
import { makePatternCanvas } from '../core/pattern';
import { rigStore, uiStore, analysisStore } from '../core/store';
import type { AnalysisResult, PhotoRecord, RigState, VegFeature } from '../core/types';

interface Tween {
  t0: number;
  dur: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTgt: THREE.Vector3;
  toTgt: THREE.Vector3;
}

interface DragState {
  mode: 'move' | 'height';
  supportId: string;
  pointerId: number;
  startY: number;
  startOffset: number;
  moved: boolean;
  downX: number;
  downY: number;
}

export class SceneManager {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raf = 0;
  private clock = new THREE.Clock();
  private resizeObs: ResizeObserver;

  private worldGroup = new THREE.Group();
  private netGroup = new THREE.Group();
  private poleGroup = new THREE.Group();
  private markerGroup = new THREE.Group();
  private frustumGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private heatGroup = new THREE.Group();
  private handleGroup = new THREE.Group();

  private textureCache = new Map<string, THREE.CanvasTexture>();
  private materialCache = new Map<string, THREE.MeshStandardMaterial>();
  private pickHandles: THREE.Object3D[] = [];
  private vegMeshes: THREE.Mesh[] = [];
  private vegLabels = new Map<string, THREE.Sprite>();
  private drag: DragState | null = null;
  private tween: Tween | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private compassNeedle: HTMLElement | null = null;
  private currentState: RigState | null = null;
  private folds = computeFoldEvents(rigStore.state, VEGETATION);
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.1, 600);
    this.camera.position.set(4, 18, 26);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 2.0, -1.0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 90;
    this.controls.update();
    this.controls.addEventListener('start', () => { this.tween = null; });

    this.scene.add(this.worldGroup, this.netGroup, this.poleGroup, this.markerGroup,
      this.frustumGroup, this.overlayGroup, this.heatGroup, this.handleGroup);

    this.buildSkyAndLights();
    this.buildTerrain();
    this.buildFacility();
    this.buildVegetation();
    this.buildPhotoFrustums();
    this.buildStaticGrid();

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown, true);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.addEventListener('pointermove', this.onHover);

    this.resizeObs = new ResizeObserver(() => this.onResize());
    this.resizeObs.observe(container);

    this.loop();
  }

  setCompassNeedle(el: HTMLElement | null) { this.compassNeedle = el; }

  // ---------------- 环境 ----------------
  private buildSkyAndLights() {
    const skyGeo = new THREE.SphereGeometry(300, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color('#7fa6d4') },
        mid: { value: new THREE.Color('#c4d4e0') },
        bot: { value: new THREE.Color('#e7e4d2') },
      },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bot;
        void main(){ float h = normalize(vP).y; vec3 c = h > 0.0 ? mix(mid, top, pow(h,0.65)) : mix(mid, bot, pow(-h,0.5)); gl_FragColor = vec4(c,1.0); }`,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));
    this.scene.fog = new THREE.Fog('#d8decc', 70, 210);

    const hemi = new THREE.HemisphereLight('#dcecff', '#5a5138', 0.95);
    this.scene.add(hemi);
    // 与 PH-03 光照一致的午后顺侧光（太阳方位 ~168°、高度角 ~34°）
    const sunAz = 168 * Math.PI / 180;
    const sunEl = 34 * Math.PI / 180;
    const sunDir = new THREE.Vector3(
      Math.cos(sunEl) * Math.sin(sunAz),
      Math.sin(sunEl),
      -Math.cos(sunEl) * Math.cos(sunAz),
    ).normalize();
    const sun = new THREE.DirectionalLight('#fff1d6', 2.6);
    sun.position.copy(sunDir.multiplyScalar(48));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -26;
    sun.shadow.camera.right = 26;
    sun.shadow.camera.top = 26;
    sun.shadow.camera.bottom = -26;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 120;
    sun.shadow.bias = -0.0006;
    this.scene.add(sun);
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.18));
  }

  private buildTerrain() {
    const sv = getSurvey();
    const { x0, z0, dx, dz, nx, nz } = sv.grid;
    const positions = new Float32Array(nx * nz * 3);
    const colors = new Float32Array(nx * nz * 3);
    const cLow = new THREE.Color('#9c9168');
    const cMid = new THREE.Color('#7d9150');
    const cHigh = new THREE.Color('#9aa868');
    const tmp = new THREE.Color();
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const k = iz * nx + ix;
        const x = x0 + ix * dx;
        const z = z0 + iz * dz;
        const y = sv.heights[iz][ix];
        positions[k * 3] = x;
        positions[k * 3 + 1] = y;
        positions[k * 3 + 2] = z;
        const t = THREE.MathUtils.clamp((y - 1.1) / 1.5, 0, 1);
        tmp.copy(cLow).lerp(cMid, Math.min(1, t * 1.6));
        if (t > 0.55) tmp.lerp(cHigh, (t - 0.55) / 0.45);
        // 坡向明暗（模拟光照下的坡面）
        const shade = 0.92 + 0.1 * Math.sin(x * 0.3 + z * 0.22);
        colors[k * 3] = tmp.r * shade;
        colors[k * 3 + 1] = tmp.g * shade;
        colors[k * 3 + 2] = tmp.b * shade;
      }
    }
    const indices: number[] = [];
    for (let iz = 0; iz < nz - 1; iz++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        const a = iz * nx + ix;
        const b = a + 1;
        const d = a + nx;
        const c = d + 1;
        indices.push(a, d, c, a, c, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98, metalness: 0 });
    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.worldGroup.add(terrain);

    // 外围大地面，消除网格边界空洞
    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: '#66754c', roughness: 1 }),
    );
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.4;
    base.receiveShadow = true;
    this.worldGroup.add(base);
  }

  private buildStaticGrid() {
    // 2m 测量方格线（随开关）
    const pts: number[] = [];
    const sv = getSurvey();
    for (let x = -30; x <= 30; x += 2) {
      for (let z = -24; z < 24; z += 2) {
        pts.push(x, terrainHeight(x, z) + 0.03, z, x, terrainHeight(x, z + 2) + 0.03, z + 2);
      }
    }
    for (let z = -24; z <= 24; z += 2) {
      for (let x = -30; x < 30; x += 2) {
        pts.push(x, terrainHeight(x, z) + 0.03, z, x + 2, terrainHeight(x + 2, z) + 0.03, z);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#e8e2c8', transparent: true, opacity: 0.16 }));
    lines.name = 'survey-grid';
    this.worldGroup.add(lines);
  }

  private buildFacility() {
    const g = new THREE.Group();
    const y0 = terrainHeight(0, 0);
    const shelter = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 1.7, 3.0),
      new THREE.MeshStandardMaterial({ color: '#85806f', roughness: 0.95 }),
    );
    shelter.position.set(0, y0 + 0.85, 0);
    shelter.castShadow = true;
    shelter.receiveShadow = true;
    g.add(shelter);
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(5.9, 0.18, 3.3),
      new THREE.MeshStandardMaterial({ color: '#6f6a58', roughness: 0.9 }),
    );
    roof.position.set(0, y0 + 1.78, 0);
    roof.castShadow = true;
    g.add(roof);
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 1.35, 0.12),
      new THREE.MeshStandardMaterial({ color: '#3c3a30', roughness: 1 }),
    );
    door.position.set(0.6, y0 + 0.68, 1.56);
    g.add(door);
    for (const [cx, cz, s] of [[-3.6, 1.2, 0.9], [-3.9, -0.6, 0.7], [3.7, 1.4, 0.8]] as const) {
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(s, s * 0.8, s),
        new THREE.MeshStandardMaterial({ color: '#7a6a45', roughness: 1 }),
      );
      crate.position.set(cx, terrainHeight(cx, cz) + s * 0.4, cz);
      crate.castShadow = true;
      g.add(crate);
    }
    const label = this.makeTextSprite('阵地掩蔽部（伪装对象）', '#d8d2b8', '#2a2f22', 13);
    label.position.set(0, y0 + 2.6, 0);
    g.add(label);
    this.worldGroup.add(g);
  }

  // ---------------- 植被半透明块 ----------------
  private buildVegetation() {
    for (const v of VEGETATION) {
      const e = vegEllipsoid(v);
      const group = new THREE.Group();
      const geo = new THREE.SphereGeometry(1, 26, 18);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(v.color),
        transparent: true,
        opacity: v.opacity,
        roughness: 0.92,
        metalness: 0,
        depthWrite: false,
      });
      const block = new THREE.Mesh(geo, mat);
      block.scale.set(e.rx, e.ry, e.rz);
      block.position.set(e.cx, e.cy, e.cz);
      block.userData.vegId = v.id;
      group.add(block);
      this.vegMeshes.push(block);

      // 体积边界线（“块”的轮廓，淡显）
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.SphereGeometry(1, 12, 8), 18),
        new THREE.LineBasicMaterial({ color: new THREE.Color(v.color), transparent: true, opacity: 0.22 }),
      );
      edges.scale.set(e.rx, e.ry, e.rz);
      edges.position.copy(block.position);
      group.add(edges);

      // 冠面碎团，让块体更像植被（小而密，不超出块体）
      const blobRnd = mulberry(hashStr(v.id));
      const blobCount = v.kind.startsWith('canopy') ? 7 : 4;
      for (let b = 0; b < blobCount; b++) {
        const br = 0.12 + blobRnd() * 0.2;
        const blob = new THREE.Mesh(
          new THREE.SphereGeometry(1, 12, 9),
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(v.color).offsetHSL((blobRnd() - 0.5) * 0.03, 0, (blobRnd() - 0.5) * 0.12),
            transparent: true,
            opacity: Math.min(0.5, v.opacity + 0.06),
            roughness: 1,
            depthWrite: false,
          }),
        );
        const ang = blobRnd() * Math.PI * 2;
        const rr = Math.sqrt(blobRnd()) * 0.62;
        blob.scale.set(e.rx * br, e.ry * br * 0.85, e.rz * br);
        blob.position.set(
          e.cx + Math.cos(ang) * rr * e.rx,
          e.cy + (blobRnd() - 0.35) * e.ry * 0.4,
          e.cz + Math.sin(ang) * rr * e.rz,
        );
        group.add(blob);
      }

      // 乔木树干
      if (v.kind.startsWith('canopy')) {
        const trunkH = v.canopyBase + 0.4;
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.26, trunkH, 8),
          new THREE.MeshStandardMaterial({ color: '#5d4a30', roughness: 1 }),
        );
        trunk.position.set(v.x, e.groundY + trunkH / 2, v.z);
        trunk.castShadow = true;
        group.add(trunk);
      }

      // 关键灌木 SH-07 的名称由褶皱/消除标注承载，此处只标乔木
      if (!v.key && v.kind.startsWith('canopy')) {
        const label = this.makeTextSprite(`${v.id} ${v.name.replace(/（.*?）/g, '')}`, '#cfe0b8', '#1c2417', 12);
        label.position.set(v.x, e.topY + 0.55, v.z);
        group.add(label);
        this.vegLabels.set(v.id, label);
      }
      this.worldGroup.add(group);
    }
  }

  // ---------------- 照片站位/视域 ----------------
  private buildPhotoFrustums() {
    for (const ph of PHOTOS) {
      const g = new THREE.Group();
      const gy = terrainHeight(ph.station.x, ph.station.z);
      const eyeY = gy + ph.station.eyeHeight;
      const color = ph.key ? '#e05b49' : '#62a3d8';
      // 机位杆 + 相机体
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, ph.station.eyeHeight, 6),
        new THREE.MeshBasicMaterial({ color }),
      );
      pole.position.set(ph.station.x, gy + ph.station.eyeHeight / 2, ph.station.z);
      g.add(pole);
      const cam = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.24, 0.22),
        new THREE.MeshStandardMaterial({ color: '#22281c', emissive: new THREE.Color(color), emissiveIntensity: 0.35 }),
      );
      cam.position.set(ph.station.x, eyeY, ph.station.z);
      g.add(cam);
      // 视域锥（金字塔）
      const range = 11;
      const halfFovH = Math.tan((ph.azDeg ? 27 : 27) * Math.PI / 180);
      const dir = azToDir(ph.azDeg);
      const right = { x: -dir.z, z: dir.x }; // 水平右向量（az+90）
      const pitch = ph.pitchDeg * Math.PI / 180;
      const fwdY = Math.sin(pitch);
      const fwdH = Math.cos(pitch);
      const hw = range * halfFovH;
      const hh = range * Math.tan(20 * Math.PI / 180);
      const apex = new THREE.Vector3(ph.station.x, eyeY, ph.station.z);
      const baseC = new THREE.Vector3(
        ph.station.x + dir.x * range * fwdH,
        eyeY + fwdY * range,
        ph.station.z + dir.z * range * fwdH,
      );
      const corners = [
        new THREE.Vector3(baseC.x + right.x * hw, baseC.y + hh, baseC.z + right.z * hw),
        new THREE.Vector3(baseC.x - right.x * hw, baseC.y + hh, baseC.z - right.z * hw),
        new THREE.Vector3(baseC.x - right.x * hw, baseC.y - hh, baseC.z - right.z * hw),
        new THREE.Vector3(baseC.x + right.x * hw, baseC.y - hh, baseC.z + right.z * hw),
      ];
      const pos: number[] = [];
      for (let i = 0; i < 4; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % 4];
        pos.push(apex.x, apex.y, apex.z, a.x, a.y, a.z, b.x, b.y, b.z);
      }
      const fGeo = new THREE.BufferGeometry();
      fGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const fMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: ph.key ? 0.1 : 0.06, side: THREE.DoubleSide, depthWrite: false });
      g.add(new THREE.Mesh(fGeo, fMat));
      const linePts = [apex, ...corners, apex];
      const lGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      g.add(new THREE.Line(lGeo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.75 })));
      const label = this.makeTextSprite(`${ph.id} · ${ph.azDeg}°${ph.key ? ' ★对照' : ''}`, '#eaf2ff', color, 12);
      label.position.set(ph.station.x, eyeY + 0.7, ph.station.z);
      g.add(label);
      g.name = `frustum-${ph.id}`;
      this.frustumGroup.add(g);
    }
  }

  // ---------------- 网面 / 支撑 / 手柄 ----------------
  private netMaterial(productId: string, opacity: number): THREE.MeshStandardMaterial {
    const key = `${productId}-${opacity.toFixed(2)}`;
    const cached = this.materialCache.get(key);
    if (cached) return cached;
    const product = getProduct(productId);
    let tex = this.textureCache.get(productId);
    if (!tex) {
      const canvas = makePatternCanvas(product, 512);
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      this.textureCache.set(productId, tex);
    }
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.02,
      transparent: opacity < 0.999,
      opacity,
    });
    this.materialCache.set(key, mat);
    return mat;
  }

  sync(state: RigState) {
    this.currentState = state;
    this.folds = computeFoldEvents(state, VEGETATION);

    // 开关
    this.worldGroup.visible = state.showTerrain;
    this.frustumGroup.visible = state.showPhotoFrustums;
    const gridLines = this.worldGroup.getObjectByName('survey-grid');
    if (gridLines) gridLines.visible = state.showGrid;
    for (const m of this.vegMeshes) {
      const parent = m.parent;
      if (parent) parent.visible = state.showVegBlocks;
    }
    this.overlayGroup.visible = state.showAnalysis;

    this.rebuildNet(state);
    this.rebuildPolesAndHandles(state);
    this.rebuildFoldMarkers(state);
  }

  private disposeGroup(group: THREE.Group) {
    const cachedTextures = new Set<THREE.Texture>(this.textureCache.values());
    for (const child of [...group.children]) {
      group.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            const anyMat = mat as THREE.Material & { map?: THREE.Texture };
            if (anyMat.map && !cachedTextures.has(anyMat.map)) anyMat.map.dispose();
            mat.dispose();
          }
        }
      });
    }
  }

  private rebuildNet(state: RigState) {
    this.disposeGroup(this.netGroup);
    const tileM = (pid: string) => getProduct(pid).moduleM;
    for (const layer of state.layers.filter((l) => l.enabled).sort((a, b) => a.order - b.order)) {
      const grid = buildNetGrid(state, layer, VEGETATION, 88, 62, this.folds);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(grid.positions.slice(), 3));
      const uv = new Float32Array((grid.nu + 1) * (grid.nv + 1) * 2);
      const tm = tileM(layer.productId);
      for (let j = 0; j <= grid.nv; j++) {
        for (let i = 0; i <= grid.nu; i++) {
          const k = j * (grid.nu + 1) + i;
          uv[k * 2] = (i / grid.nu) * state.widthM / tm;
          uv[k * 2 + 1] = (j / grid.nv) * state.depthM / tm;
        }
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(grid.indices.slice(), 1));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, this.netMaterial(layer.productId, layer.opacity));
      mesh.name = `net-${layer.id}`;
      mesh.renderOrder = 2;
      this.netGroup.add(mesh);

      // 网缘绳
      const boundary: THREE.Vector3[] = [];
      const stride = grid.nu + 1;
      const addV = (k: number) => boundary.push(new THREE.Vector3(grid.positions[k * 3], grid.positions[k * 3 + 1] + 0.01, grid.positions[k * 3 + 2]));
      for (let i = 0; i <= grid.nu; i++) addV(i);
      for (let j = 1; j <= grid.nv; j++) addV(j * stride + grid.nu);
      for (let i = grid.nu - 1; i >= 0; i--) addV(grid.nv * stride + i);
      for (let j = grid.nv - 1; j >= 1; j--) addV(j * stride);
      const rope = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(boundary),
        new THREE.LineBasicMaterial({ color: layer.order === 1 ? '#20281a' : ['#b06a1e', '#2b6cb0'][layer.order - 2] ?? '#888', transparent: true, opacity: 0.95 }),
      );
      rope.renderOrder = 3;
      this.netGroup.add(rope);
    }
  }

  private rebuildPolesAndHandles(state: RigState) {
    this.disposeGroup(this.poleGroup);
    this.disposeGroup(this.handleGroup);
    this.pickHandles = [];
    for (const sp of state.supports) {
      const anchor = anchorPoint(state, sp);
      const gy = terrainHeight(sp.x, sp.z);
      const h = anchor.y - gy;
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.075, h, 10),
        new THREE.MeshStandardMaterial({ color: '#6e5c3e', roughness: 0.9 }),
      );
      pole.position.set(sp.x, gy + h / 2, sp.z);
      pole.castShadow = true;
      this.poleGroup.add(pole);
      // 顶部锚固环
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 12, 10),
        new THREE.MeshStandardMaterial({ color: '#c9ced0', metalness: 0.7, roughness: 0.35 }),
      );
      cap.position.set(anchor.x, anchor.y, anchor.z);
      this.poleGroup.add(cap);
      // 斜拉缆绳到地锚（示意）
      const guyDir = azToDir(({ NW: 315, NE: 45, SE: 135, SW: 225 } as Record<string, number>)[sp.role] ?? 0);
      const gx = sp.x + guyDir.x * 1.6;
      const gz = sp.z + guyDir.z * 1.6;
      const guy = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(anchor.x, anchor.y - 0.1, anchor.z),
          new THREE.Vector3(gx, terrainHeight(gx, gz) + 0.05, gz),
        ]),
        new THREE.LineBasicMaterial({ color: '#cfd6c2', transparent: true, opacity: 0.55 }),
      );
      this.poleGroup.add(guy);
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 6), new THREE.MeshStandardMaterial({ color: '#4a4030' }));
      stake.position.set(gx, terrainHeight(gx, gz) + 0.12, gz);
      this.poleGroup.add(stake);

      // 拖拽手柄：顶部圆球 = 平面移位；上方箭头 = 调高度修正
      const knob = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 16, 12),
        new THREE.MeshBasicMaterial({ color: '#ffcf5c' }),
      );
      knob.position.set(anchor.x, anchor.y + 0.12, anchor.z);
      knob.userData = { handle: 'move', supportId: sp.id };
      this.handleGroup.add(knob);
      this.pickHandles.push(knob);
      const hArrow = new THREE.Mesh(
        new THREE.ConeGeometry(0.13, 0.42, 12),
        new THREE.MeshBasicMaterial({ color: '#7fd0ff' }),
      );
      hArrow.position.set(anchor.x, anchor.y + 0.55, anchor.z);
      hArrow.userData = { handle: 'height', supportId: sp.id };
      this.handleGroup.add(hArrow);
      this.pickHandles.push(hArrow);
    }
    this.handleGroup.visible = true;
  }

  private rebuildFoldMarkers(state: RigState) {
    this.disposeGroup(this.markerGroup);
    for (const f of this.folds) {
      if (f.status === 'fold' && state.foldAccent) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.5, 0.68, 40),
          new THREE.MeshBasicMaterial({ color: '#e05b49', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(f.x, this.netSurfaceYAt(state, f.x, f.z) + 0.25, f.z);
        ring.userData.pulse = true;
        this.markerGroup.add(ring);
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(0.22, 0.5, 16),
          new THREE.MeshBasicMaterial({ color: '#e05b49' }),
        );
        cone.position.set(f.x, ring.position.y + 0.55, f.z);
        cone.rotation.z = Math.PI;
        this.markerGroup.add(cone);
        const label = this.makeTextSprite(`褶皱 ${f.vegId} 顶托 ${f.penetrationM.toFixed(2)}m`, '#ffd2c8', '#4a1410', 14, true);
        label.position.set(f.x + 2.6, ring.position.y + 1.1, f.z + 0.6);
        this.markerGroup.add(label);
      }
    }
    // 调整后 SH-07 绿色消除标记
    const z2 = state.supports.find((s) => s.id === 'Z2')!;
    if (!this.folds.some((f) => f.status === 'fold' && f.vegId === 'SH-07')) {
      const sh = VEGETATION.find((v) => v.id === 'SH-07');
      if (sh && z2.z > -3.8 + 0.01) {
        const e = vegEllipsoid(sh);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.7, 0.86, 40),
          new THREE.MeshBasicMaterial({ color: '#4caf6d', transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(sh.x, e.topY + 0.15, sh.z);
        this.markerGroup.add(ring);
        const label = this.makeTextSprite('SH-07 褶痕消除 · Z2 南移0.6m', '#c9f2d6', '#0f331c', 13, true);
        label.position.set(sh.x + 2.8, e.topY + 0.7, sh.z + 0.5);
        this.markerGroup.add(label);
      }
    }
  }

  private netSurfaceYAt(state: RigState, x: number, z: number): number {
    // 标记放在设计面上方即可
    const q = restQuery(state, x, z);
    return q.inside ? q.y : terrainHeight(x, z) + state.heightM;
  }

  // ---------------- 分析叠加 ----------------
  applyAnalysis(result: AnalysisResult) {
    this.disposeGroup(this.overlayGroup);
    this.disposeGroup(this.heatGroup);
    if (rigStore.state.showAnalysis) {
      for (const c of result.compactions) {
        if (!c.positions || !c.indices || c.positions.length === 0) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(c.indices, 1));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({ color: '#ff9a2e', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
        );
        mesh.renderOrder = 4;
        this.overlayGroup.add(mesh);
      }
    }
    if (rigStore.state.showHeatmap) this.buildHeatmap(result);
  }

  private buildHeatmap(result: AnalysisResult) {
    this.disposeGroup(this.heatGroup);
    const state = rigStore.state;
    const { nu, nv, values } = result.heat;
    const positions = new Float32Array((nu + 1) * (nv + 1) * 3);
    const colors = new Float32Array((nu + 1) * (nv + 1) * 3);
    const cGreen = new THREE.Color('#1e7d32');
    const cYellow = new THREE.Color('#d8c83a');
    const cRed = new THREE.Color('#e05b49');
    const tmp = new THREE.Color();
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        const p = mapBaseUV(state, u, v);
        const k = j * (nu + 1) + i;
        positions[k * 3] = p.x;
        positions[k * 3 + 1] = p.y + 0.14;
        positions[k * 3 + 2] = p.z;
        const val = values[Math.min(nv - 1, j) * nu + Math.min(nu - 1, i)];
        if (val < 0.5) tmp.copy(cGreen).lerp(cYellow, val / 0.5);
        else tmp.copy(cYellow).lerp(cRed, (val - 0.5) / 0.5);
        colors[k * 3] = tmp.r;
        colors[k * 3 + 1] = tmp.g;
        colors[k * 3 + 2] = tmp.b;
      }
    }
    const indices: number[] = [];
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        const b = a + 1;
        const d = a + nu + 1;
        const c = d + 1;
        indices.push(a, d, c, a, c, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    );
    mesh.renderOrder = 5;
    this.heatGroup.add(mesh);
    this.heatGroup.visible = true;
  }

  setHeatmapVisible(v: boolean) {
    this.heatGroup.visible = v;
    if (v && analysisStore.result) this.buildHeatmap(analysisStore.result);
  }

  // ---------------- 相机视角 ----------------
  private flyTo(pos: THREE.Vector3, target: THREE.Vector3, dur = 900) {
    this.tween = {
      t0: performance.now(), dur,
      fromPos: this.camera.position.clone(),
      toPos: pos,
      fromTgt: this.controls.target.clone(),
      toTgt: target,
    };
  }

  focusPhoto(photoId: string) {
    const ph: PhotoRecord | undefined = PHOTOS.find((p) => p.id === photoId);
    if (!ph) return;
    const gy = terrainHeight(ph.station.x, ph.station.z);
    const eye = new THREE.Vector3(ph.station.x, gy + ph.station.eyeHeight, ph.station.z);
    const dir = azToDir(ph.azDeg);
    const range = 15;
    const tx = ph.station.x + dir.x * range;
    const tz = ph.station.z + dir.z * range;
    const target = new THREE.Vector3(tx, terrainHeight(tx, tz) + 1.7, tz);
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    this.flyTo(eye, target, 1000);
  }

  setCameraView(mode: RigState['cameraView'], photoId: string | null) {
    if (mode === 'photo' && photoId) {
      this.focusPhoto(photoId);
      return;
    }
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    if (mode === 'top') {
      this.flyTo(new THREE.Vector3(0.01, 36, 0.01), new THREE.Vector3(0, 0, 0), 800);
    } else {
      this.flyTo(new THREE.Vector3(4, 18, 26), new THREE.Vector3(0, 2.0, -1.0), 800);
    }
  }

  captureDataUrl(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  // ---------------- 交互拖拽 ----------------
  private setPointer(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  }

  private onPointerDown = (e: PointerEvent) => {
    if ( e.button !== 0) return;
    this.setPointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickHandles, false);
    if (hits.length > 0) {
      const ud = hits[0].object.userData as { handle: 'move' | 'height'; supportId: string };
      const sp = rigStore.state.supports.find((s) => s.id === ud.supportId);
      if (!sp) return;
      this.drag = {
        mode: ud.handle, supportId: ud.supportId, pointerId: e.pointerId,
        startY: e.clientY, startOffset: sp.heightOffset, moved: false,
        downX: e.clientX, downY: e.clientY,
      };
      this.controls.enabled = false;
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      e.stopPropagation();
      e.preventDefault();
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.drag) {
      this.onHover(e);
      return;
    }
    const d = this.drag;
    if (Math.hypot(e.clientX - d.downX, e.clientY - d.downY) > 3) d.moved = true;
    const state = rigStore.state;
    const sp = state.supports.find((s) => s.id === d.supportId);
    if (!sp) return;
    if (d.mode === 'height') {
      const dy = (d.startY - e.clientY) * 0.012; // 上拖升高
      const offset = Math.round((d.startOffset + dy) * 100) / 100;
      rigStore.update((s) => {
        const t = s.supports.find((x) => x.id === d.supportId);
        if (t) t.heightOffset = Math.max(-1.2, Math.min(2.5, offset));
      });
    } else {
      this.setPointer(e);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const gy = terrainHeight(sp.x, sp.z);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -gy);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(plane, hit)) {
        const nx = Math.round(hit.x * 100) / 100;
        const nz = Math.round(hit.z * 100) / 100;
        rigStore.update((s) => {
          const t = s.supports.find((x) => x.id === d.supportId);
          if (t) { t.x = nx; t.z = nz; }
        });
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.drag) {
      this.drag = null;
      this.controls.enabled = true;
      try { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
      return;
    }
    // 点击植被 → 提示
    this.setPointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.vegMeshes, false);
    if (hits.length > 0) {
      const veg = VEGETATION.find((v) => v.id === (hits[0].object.userData.vegId as string));
      if (veg) uiStore.showToast(`${veg.id} ${veg.name}：${veg.note}`, 'info');
    }
  };

  private onHover = (e: PointerEvent) => {
    if (this.drag) return;
    this.setPointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const handleHit = this.raycaster.intersectObjects(this.pickHandles, false);
    if (handleHit.length > 0) {
      this.renderer.domElement.style.cursor = handleHit[0].object.userData.handle === 'height' ? 'ns-resize' : 'grab';
      return;
    }
    const vegHit = this.raycaster.intersectObjects(this.vegMeshes, false);
    this.renderer.domElement.style.cursor = vegHit.length > 0 ? 'pointer' : 'default';
  };

  // ---------------- 标签精灵 ----------------
  private makeTextSprite(text: string, fg: string, bg: string, fontSize = 13, onTop = false): THREE.Sprite {
    const pad = 14;
    const cv = document.createElement('canvas');
    const ctx = cv.getContext('2d')!;
    const font = `700 ${fontSize * 3}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.font = font;
    const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
    const h = fontSize * 3 + 16;
    cv.width = w;
    cv.height = h;
    const c2 = cv.getContext('2d')!;
    c2.font = font;
    c2.fillStyle = bg;
    const r = 14;
    roundRect(c2, 2, 2, w - 4, h - 4, r);
    c2.fill();
    c2.strokeStyle = 'rgba(255,255,255,0.25)';
    c2.lineWidth = 2;
    c2.stroke();
    c2.fillStyle = fg;
    c2.textBaseline = 'middle';
    c2.fillText(text, pad, h / 2 + 1);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: !onTop, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    const scaleH = fontSize >= 15 ? 0.66 : 0.5;
    sprite.scale.set((w / h) * scaleH, scaleH, 1);
    sprite.renderOrder = onTop ? 30 : 20;
    return sprite;
  }

  // ---------------- 帧循环 ----------------
  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = this.clock.getDelta();
    void dt;
    if (this.tween) {
      const t = Math.min(1, (now - this.tween.t0) / this.tween.dur);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.camera.position.lerpVectors(this.tween.fromPos, this.tween.toPos, e);
      this.controls.target.lerpVectors(this.tween.fromTgt, this.tween.toTgt, e);
      if (t >= 1) this.tween = null;
    }
    // 褶皱环脉冲
    this.markerGroup.children.forEach((c) => {
      if (c.userData.pulse) {
        const s = 1 + 0.12 * Math.sin(now / 260);
        c.scale.set(s, s, s);
        (c as THREE.Mesh).material && (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.65 + 0.25 * Math.sin(now / 260));
      }
    });
    // 罗盘针随相机方位：北方向在相机屏幕平面中的夹角
    if (this.compassNeedle) {
      const r = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
      const u = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
      const north = new THREE.Vector3(0, 0, -1);
      const nx = north.dot(r);
      const ny = north.dot(u);
      const deg = (Math.atan2(nx, ny) * 180) / Math.PI;
      this.compassNeedle.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown, true);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.removeEventListener('pointermove', this.onHover);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
