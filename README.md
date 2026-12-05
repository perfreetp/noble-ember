# 盒型展开 · 入盒陈列排版工作室（Dieline & In-Box Display Studio）

一个面向包装设计打样的单页工具：用 **SolidJS + TypeScript + Fabric.js v6** 把盒型刀线、开窗、产品正视图与各面品牌/规格排版排到同一张展开图上，并提供实时联动的入盒陈列合成预览。

## 运行

```bash
npm install
npm run dev        # 开发服务器（默认 http://127.0.0.1:5173）
npm run build      # 类型无关的生产构建（Vite + vite-plugin-solid）
npm run preview    # 预览 dist（默认 4173，端口占用时自动递增）
npm run typecheck  # tsc --noEmit
```

> 本机若 4173/5173 被其他进程占用，Vite 会自动换端口；本仓库 `scripts/cdp-shot.mjs` 等验证脚本默认使用 `http://127.0.0.1:4176/`，可用 `node scripts/cdp-shot.mjs <url> <out.png> <scenario>` 复现无头验证。

## 功能对照（需求 1–9）

| # | 需求 | 实现 |
|---|------|------|
| 1 | 导入刀线、按折线分六面、标折叠顺序 | `src/model/importDieline.ts` 解析 SVG（line/rect/polygon/path，识别虚线与 `crease` 命名/蓝色折线），按竖横边界网格识别 左/正/右/背 + 顶/底（+粘口）；参数化盒型 `src/model/dieline.ts` 直接生成标准管式盒。画布上有面名+尺寸+顺序标签、折线数字徽标，底部折叠条 6 步可点击高亮对应折线 |
| 2 | 正面拖开窗、圆角、吸附刀线 | `UnfoldController` 开窗工具橡皮筋绘制；圆角用检查器滑块或四个紫色手柄拖拽；移动/绘制时吸附正面四边、中线与产品边（阈值 3.5mm）并显示琥珀参考线；窗口可移动/缩放/删除 |
| 3 | 产品正视图入内层、按视距缩放对齐开窗 | `src/lib/productSvg.ts` 参数化生成 精华瓶/罐体/纸盒 三种矢量正视图（配色驱动）；产品可拖动、角点等比缩放；「按视距缩放并对齐开窗」按 `视距/300` 系数缩放并居中到窗口 |
| 4 | 开窗跟随按键/Logo，露出不全提示偏移方向 | 每个产品定义 `按键 + Logo` 两个锚点；`src/lib/hints.ts` 用圆角矩形包含判定计算未露出锚点与最小位移，生成方向/毫米提示；检查器逐条「应用偏移」或「一键修正」；预览 SVG 内有脉冲锚点、方向箭头、绿色建议窗位幽灵框与左上角提示胶囊；「跟随按键/Logo」开关开启后窗口实时跟随锚点簇 |
| 5 | 侧/顶面品牌标识与规格文字、沿折线避让 | 13 个默认元素覆盖六面（Logo、多语言规格文字、条码、PAP/回收标记）；可新增/选中/改文字/字号/旋转/配色；所有几何变更经 `clampElementToFace` 约束在所属面内；预览 3/4 视图用仿射矩阵把右侧面/顶面元素透视映射到折面上 |
| 6 | 展开与入盒双视图联动 | 两个 Fabric 画布共享同一个 Solid store（`src/store.ts`）；窗口/产品/元素/配色任一变化，展开图即时同步，预览经 rAF 合并重建合成 SVG |
| 7 | 开窗遮罩合成、窗口外压暗 | `src/lib/previewSvg.ts` 用 evenodd 外框−圆角窗路径做压暗遮罩（强度可调 20%–80%），窗内显示产品、窗外压暗；含玻璃高光、窗沿描边与投影；正视/3/4 两种模式 |
| 8 | 换配色产品视图跟着变、对位不变 | 5 套配色（极光红金/森绿/深海蓝/暗夜紫/莫兰迪粉）+ 盒面色/品牌色自定义；配色只改颜色签名，窗口与产品几何坐标不参与配色依赖 |
| 9 | 导出各面排版稿打样 | `src/lib/exporter.ts` 导出：标注版/干净版展开总图 SVG（mm 单位、刀线红实线/折线蓝虚线、图例）、六面独立 SVG（按面裁切并判定四边刀/折属性）、正视与 3/4 预览 SVG + 2x PNG、`layout-manifest.json` 工艺清单，打包为 `box-dieline-proof.zip`（JSZip） |

## 架构

```
src/
  model/
    types.ts            # 全部数据模型（mm 为单位）
    palettes.ts         # 配色方案与颜色工具
    dieline.ts          # 参数化刀线几何、折叠分组、坐标/圆角工具
    importDieline.ts    # SVG 刀线解析 + 六面自动识别
  lib/
    productSvg.ts       # 产品正视图 SVG 生成 + 关键锚点
    elementSvg.ts       # 排版元素 SVG 渲染（文字换行/条码/标记 + 仿射映射）
    previewSvg.ts       # 入盒预览合成 SVG（遮罩/透视/提示）
    hints.ts            # 露出分析与偏移建议
    exporter.ts         # 总图/分面/预览/PNG/ZIP 导出
  store.ts              # Solid createStore + 全部动作 + 默认排版
  canvas/
    UnfoldController.ts # 展开图 Fabric 编辑器（交互/吸附/圆角手柄/同步）
    PreviewController.ts# 预览 Fabric 画布（承载合成 SVG，缩放平移）
    registry.ts         # 控制器注册表（工具栏按钮调用 fit/zoom）
  components/           # TopBar / FoldBar / UnfoldView / PreviewView / Inspector / 控件
  App.tsx               # 布局 + 智能跟随反应 + #sample-dieline 演示入口
public/sample-dieline.svg # 内置标准刀线示例（可「载入示例刀线」或导入验证）
scripts/cdp-*.mjs       # 基于 Chrome DevTools Protocol 的无头回归/导出验证脚本
```

坐标约定：业务数据一律毫米；展开 Fabric 场景按 `3 px/mm` 建对象，缩放/平移走 viewport；导出 SVG 直接以 mm 为用户单位（`width="…mm"`）。

## 验证记录（无头 Chrome + CDP）

- `tsc --noEmit` 通过；`vite build` 通过。
- CDP 场景回归无页面异常：默认渲染、开窗拖拽绘制（含圆角手柄/吸附）、一键修正偏移、智能跟随、折叠步骤高亮、切换 3/4 透视、切换森绿配色（对位不变）、新增元素、`#sample-dieline` 导入自动分面。
- 导出 ZIP 含 13 个条目；10 个 SVG 均为合法 XML；两张预览 PNG 尺寸正确（1440×1560、1840×1640 @2x）；分面/总图 SVG 经 Chrome 渲染目检合格。
