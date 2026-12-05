# 阵地伪装网布置推演台 · CW-047

一份可交互的**阵地伪装网布置图设计与现地植被匹配推演系统**：按现地勘察照片（带拍摄方位 / 机位高度 / 光照）与地形测量数据在 three.js 场景中立起树冠、灌木与坡面，从厂家产品目录选网（图案与遮光率随产品带入），按支撑点挂网并拖动高度 / 倾角 / 朝向，判读网面与植被的遮挡—压实—透空关系，逐层叠加加密网补缝，最终落成标注齐全的**布置图**与给厂家的**植被匹配结论报告**。

- 技术栈：**原生 TypeScript + Web Components（无前端框架）**、**three.js**（场景渲染）、**manifold-3d（WASM 几何内核）**（网层实体 × 植被椭球布尔交集、压实量计算）、Vite 构建。
- 纯前端、本地运行；所有勘察数据 / 照片 / 产品目录为一套自洽的程序化数据（见下文“数据来源”）。

## 快速开始

```bash
npm install
npm run dev        # 开发服务器（默认 http://127.0.0.1:5173，端口占用时自动顺延）
npm run build      # tsc 类型检查 + Vite 生产构建到 dist/
npm run preview    # 预览生产构建
```

可选的校验与交付脚本：

```bash
npm run gen-assets    # 用同一套地形/植被/方位数据重新渲染 public/photos/*.png 勘察照片
npm run verify        # Node 端跑通数值闭环 + manifold 布尔（18 项断言）
npm run deliverables  # 生成 deliverables/ 下的布置图 SVG/PNG、匹配报告 MD、布置参数 JSON
npm run shot          # Playwright + 系统 Chrome 自动走查八步流程并截图到 shots/
```

> `npm run shot` 依赖本机已安装的 Google Chrome（脚本内路径 `C:\Program Files\Google\Chrome\Application\chrome.exe`，缺失时回退 Playwright 自带 Chromium）。

## 任务要求与实现对应

| 任务要求 | 实现 |
|---|---|
| 原生 TypeScript + Web Components 搭界面 | `src/components/*` 全部为 `customElements.define` 的原生自定义元素（`app-shell / workflow-bar / workflow-dock / survey-panel / catalog-panel / rig-panel / layers-panel / analysis-panel / scene-view / photo-inspector / plan-dialog / report-dialog / toast-host`），统一基类 `WC` + 三个极简响应式仓库（`rigStore / analysisStore / uiStore`） |
| three.js + manifold-3d 做场景 | `src/three/SceneManager.ts` 负责地形网格、半透明植被块、产品网面、立杆/缆绳/手柄、照片视域锥、压实高亮与热力叠加；`src/core/analysis.ts` 用 manifold-3d 把加厚网层实体与 23 个植被椭球做布尔交集，输出压实体积 / 接触面积 / 交集网格 |
| 照片带拍摄方位、高度、光照 | `src/core/site-data.ts` 的 `PHOTOS`（6 张）含 `azDeg / station.eyeHeight / time / lighting / sunAzDeg / sunElDeg`；照片 PNG 由 `scripts/gen-assets.ts` 依据同一数据渲染；场景中按机位生成站位杆 + 方位视域锥，点击照片或“照片方位”按钮相机飞到同一拍摄方位对照 |
| 按照片立起树冠、灌木、坡面；高差坡向照测量数据 | `src/core/terrain.ts` 复现 61×49（1m 方格）地形测量网格（坡向东南 135°、平均 3.1°、东北丘包 +0.55m），three.js 按网格高程 + 顶点色 + 等高线（布置图 SVG 中 marching-squares）表达 |
| 有色半透明块区分背景植被 | 5 类植被各有颜色与不透明度（阔叶乔木 `#3f9142`、针叶 `#27634f`、中生灌丛 `#93b23e`、旱生灌丛 `#c2a24d`、高草 `#7fa64e`），场景中为半透明椭球体积块 + 边界线 + 冠面碎团 |
| 厂家目录选网，图案与遮光率随产品带入 | `CATALOG` 4 款产品（主网 / 两种加密层 / 橄榄灌丛型），`src/core/pattern.ts` 按产品调色板、斑块尺度、遮光率程序化生成可平铺迷彩纹理（含网孔 alpha）与目录色卡；换品即时重建网面 |
| 按支撑点挂网，拖高度、调倾斜角 | 4 个支撑点为权威锚固点，杆顶高程 = 当地地面 + 架设杆长 + 倾角分配 + 单点修正；网面为四角双线性曲面 + 垂度。右侧滑块调 H（1.5–4.2m）、倾角（±15°）、朝向（0–360°）；三维中拖黄色球移动支撑点平面位置、拖蓝色箭头调单点杆高；也可直接编辑支撑点行 |
| 遮挡关系可见：重叠压实、离缝透空 | 每种植被计算冠包络与设计网面的侵入量，分为 `fold / contact / clear` 三态；manifold 交集网格以琥珀色高亮“压实区”；矮灌/高草处网面离缝透空；分析面板逐植被列出状态与压实体积 |
| 加密层一叠一叠加上，看 2/3 层补缝 | 每层可选产品、错位偏移（U/V）、旋转、不透明度、启停；96×64 透空热力图按“网孔透空 × 拼缝因子”逐层叠乘，绿→黄→红显示残余露缝；指标给出逐层累计遮光率与露缝率 |
| 2.5m 时东北角灌木顶起褶 → 翻照片方位对照 → 支撑点南移 0.6m 再看 | 内置自洽叙事闭环（`npm run verify` 断言）：初始 H=2.5m 时 **SH-07**（4.70, −3.42，冠高 2.75m，东北丘包）冠顶侵入网面 **0.34m**、生成脊幅 0.39m 的褶；**PH-03（方位 018°，机位 0.8,8.6，机高 1.7m，10:42 顺侧光）** 正对该灌丛；一键/拖拽将 **Z2 由 (5.60,−3.80) 南移 0.60m 至 (5.60,−3.20)** 后 SH-07 转为 `clear`、全场 0 褶，网缘与灌冠搭接 |
| 落成布置图交伪装组照图架设 | “生成布置图”弹出 A3 风格矢量布置图（SVG）：标题栏、指北针、坐标网、等高线、坡向箭头、植被色块、6 张照片站位与方位视域、网面分层边界与图案、4 支撑点坐标/地面高/杆顶高/杆长、Z2 南移轨迹、褶皱/消除标注、右侧参数/支撑表/层配置/复核指标/图例、签认栏；可**下载 SVG / 2× PNG**；`deliverables/` 内另有脚本生成的成品 |
| 匹配结论整理给厂家做选型改进 | 报告弹窗与 `deliverables/*.md` 含最终方案、关键复核过程（含前后对比）、现地植被盘点、manifold 遮挡结论、逐层补缝指标、4 款产品的配色/尺度/遮光/光谱评分与逐品改进建议；可下载 Markdown / 自包含 HTML |

## 引导流程（界面底部流程条 / 顶栏步骤）

8 步：① 勘察建模 → ② 选网入景 → ③ 挂设调参 → ④ 遮挡复核（H=2.5 发现 SH-07 顶褶）→ ⑤ 照片对位（PH-03，018°）→ ⑥ 支撑调整（Z2 南移 0.6m）→ ⑦ 加密补缝（加挂第 2、3 层 + 热力图）→ ⑧ 出图交付。
顶栏“↺ 引导复位”可回到事故工况（H=2.5、Z2 原位、仅主网）重新推演。

最终定下的方案（与 `deliverables/布置参数.json` 一致）：

- 网面朝向 **90°**（长边东西走向）；架设高度 **2.50 m**（杆长按各点当地地面起算）；倾角 0°；网幅 11.2 × 7.6 m；垂度 0.22 m。
- 支撑点：Z1 NW (−5.20, −3.60，杆顶 4.18m)、**Z2 NE (5.60, −3.20，杆顶 4.61m，已南移 0.60m)**、Z3 SE (5.40, 3.80，3.92m)、Z4 SW (−5.40, 3.60，3.97m)。
- 加密 **3 层**：L1 `NET-WD90` 林地主网（遮光 90%）；L2 `NET-WD96` 林地加密（96%，偏移 0.90/0.55m，旋转 2.5°）；L3 `NET-MS94` 全谱加密（94%，偏移 −0.70/0.80m，旋转 −3°）。
- 复核指标：褶皱 0 处；最大顶托 0.00m；网-植被压实重叠 0.017 m³；叠层综合遮光率 **99.98%**；平均残余露缝率 **1.2%**（单层 16.6% → 2 层 3.6% → 3 层 1.4%）。

## 目录结构

```
index.html

src/
  main.ts                  入口：注册组件、挂载外壳、启动控制器、自检钩子 window.__CW
  styles/app.css           全部样式（深色指挥台主题 + 浅色图纸/报告）
  core/
    types.ts               领域类型
    terrain.ts             地形测量网格、高程双线性采样、坡度坡向、方位角向量
    site-data.ts           勘察元数据、23 个植被要素、6 张照片记录、4 款产品目录、初始/引导状态
    rig.ts                 支撑锚固、双线性网面、反解、植被包络、褶皱事件、变形网格、加厚实体
    pattern.ts             产品迷彩纹理 / 网孔 alpha / 目录色卡（Canvas）
    analysis.ts            manifold 布尔压实 + 逐层透空热力 + 覆盖统计
    manifold-runtime.ts    manifold-3d WASM 单例（浏览器加载 /vendor/manifold.wasm）
    matching.ts            产品 × 现地植被配色/尺度/遮光/光谱评分
    plan.ts                布置图 SVG 与匹配报告 Markdown 生成
    export.ts              文件下载、SVG→PNG、Markdown→HTML
    store.ts               rigStore / analysisStore / uiStore
    controller.ts          参数变化 → rAF 场景同步 + 防抖 manifold 分析
    workflow.ts            八步引导动作编排
  three/SceneManager.ts    three.js 场景全部内容与交互
  three/bridge.ts          组件 ↔ 场景管理器桥
  components/              13 个原生 Web Components（base.ts 为基类）
public/
  vendor/manifold.wasm     从 node_modules/manifold-3d 拷贝的 WASM（构建时随 public 发布）
  photos/PH-01..06.png     程序化生成的勘察照片
scripts/
  gen-assets.ts            照片渲染器（2D 画家合成器，复用 site-data 与植被配色）
  verify-scenario.ts       数值闭环 + manifold 断言（npm run verify）
  gen-deliverables.ts      交付物生成（SVG/PNG/MD/JSON）
  shot.mjs                 Playwright 流程截图与控制台错误检查
deliverables/              成品：布置图 SVG/PNG、匹配报告 MD、布置参数 JSON
shots/                     自动走查截图（01–09）与 errors.log
```

## 数据来源与真实性说明

本题运行环境未随附现地照片、地形测量文件与厂家产品目录，因此 `src/core/site-data.ts` 构造了一套**内部完全自洽的模拟勘察成果**：照片不是外部素材，而是 `scripts/gen-assets.ts` 读取同一套方位角 / 光照 / 植被数据后用软件渲染器绘制的 PNG（画面中的灌丛颜色、种类与场景要素一一对应，PH-03 的 018° 方位与 3D 相机对照一致）；地形网格高程由确定性趋势函数 + ±1.2cm 测量噪声生成；产品目录为虚构厂家与型号，参数（遮光率、斑块尺度、波段、拼幅模数）用于驱动图案与分析。所有几何结论（侵入量、褶幅、布尔体积、覆盖率、露缝率、匹配评分）均由 `src/core` 中同一套代码在浏览器与 Node 中计算，`npm run verify` 可复现。

## 操作提示

- 鼠标：左键旋转、右键平移、滚轮缩放；拖**黄色球**移动支撑点（平面），拖**蓝色箭头**调该点杆顶高度修正。
- 右侧面板滑块实时重建网面；“场景显示”可开关地形网格 / 植被块 / 照片视域 / 压实高亮 / 热力图 / 褶皱标记。
- 左栏点击任意照片 → 底部弹出照片卡并把 3D 相机飞到该拍摄方位；照片卡内“在三维场景中对照此方位”可重复飞行。
- 布置图弹窗内可下载 SVG / 2× PNG；报告弹窗可下载 Markdown / 自包含 HTML（首次打开会额外补算事故工况用于前后对比）。
- 自动化自检：浏览器控制台 `window.__CW.rigStore.state` 可读取当前工况，`window.__CW.analysisStore.result` 读取最新分析。
