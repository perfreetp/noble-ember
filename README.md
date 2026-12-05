# 桥下夜间灯具点位编辑系统（Bridge Lighting Planner）

基于 **TypeScript + Svelte 4 + Vite + PlayCanvas 2.x** 的浏览器三维照明设计工具：在桥下场景中从灯具目录布点，实时计算地面照度与眩光，支持单灯参数编辑、整体均匀度分析，并导出施工/采购清单。

## 运行

```bash
npm install
npm run dev        # 开发服务器 http://127.0.0.1:5173
npm run build      # 类型感知外的生产构建（vite build）
npm run check      # svelte-check 类型/模板检查（0 error）
npm run preview    # 预览 dist（http://127.0.0.1:4173）
npm run simcheck   # Node 下运行照度仿真数值/性能校验（输出区域指标与 ASCII 分布图）
```

> 建议使用 Chrome / Edge 打开；三维使用 WebGL2（无头环境可用 SwiftShader）。

## 功能对照（需求 → 实现）

| 需求 | 实现 |
| --- | --- |
| TypeScript + Svelte + PlayCanvas | `src/` 全量 TS；Svelte 4 组件；`src/engine/BridgeScene.ts` 封装 PlayCanvas Application |
| 核心对象是每一盏灯 | `src/lib/types.ts` 的 `Lamp`；每盏灯有独立三维视图（灯体/发光面/光束锥/聚光灯/安装杆/标签） |
| 从目录选灯拖到桥墩或桥底创建 | 左侧 5 款目录卡片支持 HTML5 拖拽到视口（`SceneView.onDrop` → 射线拾取安装面 → `addLampFromHit`）；也支持「点击放置」模式：点卡片按钮后在画面点击桥底/桥墩/盖梁表面创建（已端到端验证创建 L-13） |
| 功率 / 光束角 / 安装高度 / 配光曲线 | 右侧面板全部可编辑；5 种配光曲线（窄/中/宽/蝙蝠翼/非对称），`CurveChart.svelte` 实时绘制极坐标配光曲线与 50% 光束边界 |
| 选中后挪位置 / 转朝向 / 拉高度 | 画面直接操纵：拖灯体=XZ 平移（射线-平面）；拖橙色箭头球=改方位/俯仰（射线-球）；拖黄色竖柄=改安装高度（屏幕像素/世界比例映射）。另有滑杆、数字输入、罗盘、「一键对准球场中心」 |
| 地面照度分布实时变化 | `src/lib/simulation.ts` 在 81×53（1m 格）网格上逐灯计算 `E=I(θ)·cosα/r²`，配光按光束角归一化并按光通量标定峰值光强；rAF 合并调度，单次仿真约 30–50ms；结果写入 Canvas 纹理（蓝→青→绿→黄→橙→红热力）叠加地面 |
| 眩光区域实时更新、强点标出 | 2m 粗网格按 UGR/GR 思路计算 GI（视线遮挡 + 光强密度 + 位置因子），红色场图层 + 脉动红色环标记局部极大热点（阈值 GI≥55，聚类最多 10 处），分析页列出坐标/GI 并可「定位」相机 |
| 桥墩遮挡暗区一起更新 | 桥体/盖梁/6 根立柱均为 AABB 遮挡盒（`geometry.ts` 的 `OCCLUDERS`）；每束灯→地面光线做 slab 线段-AABB 相交，被挡贡献为 0，暗区随灯位/参数实时重算 |
| 右面板改参数，三维与照度同步 | 单一 Svelte store（`src/lib/store.ts`）+ 工程 rev；任何 patch 同步驱动 `BridgeScene.sync`（灯体/灯光/光束/手柄）与仿真重算 |
| 整体页看叠照均匀度、标眩光 | 顶部「整体照度分析」页：球场/车位/全场 avg/min/max、U0=min/avg、U1=min/max、目标达标校验、眩光热点列表（相机定位）、12 灯参数总表（单击选中/双击回编辑） |
| 转角度 / 降功率压眩光 | 调参即时可见热力与 GI 变化；离线校验中桥墩灯降功率+增大俯仰后 GI 明显下降；面板给出调优建议 |
| 停车位与球场划线看得清 | 地面 Canvas 纹理绘制 24×2 车位线、挡车器、P 标识、完整篮球场线（禁区/罚球圈/三分弧/篮板/篮筐）与文字；热力 alpha 上限 0.66 保证划线透出；分析页给出两区域平均照度/均匀度达标判定（球场目标≥200lx/U0≥0.5，车位≥30lx/U0≥0.4） |
| 带出点位/光束角/高度清单 | `src/lib/exporter.ts` 导出带 BOM 的 CSV（Excel 直接打开）：每灯施工编号、型号品牌、功率、光束角、配光曲线、色温、安装高度、安装面、X/Z 坐标、方位角、俯仰角、单价合价、峰值照度与眩光；附按型号聚合的采购数量/预算汇总与设计校验摘要。另可导出工程 JSON |
| 工程持久化 | 工程自动防抖保存到 localStorage；左侧「恢复示例 / 清空」；示例方案为 12 盏灯（4 球场宽光 + 6 车位蝙蝠翼 + 2 桥墩非对称） |

## 目录结构

```
src/
  main.ts / App.svelte / app.css      入口、三栏布局、顶栏/状态栏/快捷键
  lib/
    types.ts        领域类型
    geometry.ts     场地尺寸、桥体/桥墩/区域/网格常量、遮挡盒
    catalog.ts      灯具目录、5 条配光曲线、色温换算、示例工程
    photometry.ts   朝向、曲线插值、光强标定、照度/眩光、线段-AABB 遮挡
    simulation.ts   照度场、区域均匀度、眩光场/热点聚类、热力色带
    store.ts        Svelte stores、工程动作、持久化、rAF 仿真调度、Toast
    exporter.ts     CSV / JSON 导出
  engine/
    BridgeScene.ts  PlayCanvas 场景：建场、灯具视图、热力/眩光纹理、
                    射线拾取、三种拖拽操纵、轨道相机/预设/补间、标签投影
    groundTexture.ts 地面涂装 Canvas（沥青 + 车位/球场划线 + 文字）
  components/
    SceneView.svelte      画布挂载、store↔引擎接线、HTML 灯号标签层、拖放
    CatalogPanel.svelte   灯具目录卡片 + 点位清单
    InspectorPanel.svelte 单灯参数面板 + CurveChart
    AnalysisPanel.svelte  整体分析/KPI/校验/热点/总表/导出
    CurveChart.svelte     配光曲线极坐标 SVG
    ToastHost.svelte      通知
scripts/
  sim-check.ts        仿真数值/性能/ASCII 分布图校验（npm run simcheck）
  csv-check.ts        CSV 内容生成校验
  browser-check.mjs / final-check.mjs / debug*.mjs / preview-smoke.mjs
                      Puppeteer + 本机 Chrome 的自动化冒烟与截图脚本
shots/                自动化验证截图与导出样例
```

## 仿真模型说明（简化工程近似）

- 配光曲线以归一化角度 `u = θ / (光束全角/2)` 采样，`u=1` 对应 50% 峰值光强；
  按 `Φ = P·η`（功率×光效）数值积分标定 `I_peak`，保证不同型号亮度量级合理。
- 地面照度 `E = I(θ)·(h/r)/r²`（入射角余弦 = 灯高/距离），遮挡光线贡献置零。
- 眩光 GI = `1 - exp(-Σ I·(0.35+0.65cosε)/r² / 620)`，观察点为 1.6m 眼高、2m 网格，
  视线同样受桥墩遮挡；阈值 0.55 标记强眩光。该指标为实时设计辅助近似，
  非 CIE UGR/GR 认证计算。

## 验证记录（2026-12-06）

- `svelte-check`：0 error（仅 label 关联 a11y 提示）；`vite build` 通过。
- Node 仿真：12 灯种子方案单次仿真约 32ms（81×53 网格）；球场 avg≈265lx、
  车位 avg≈26lx；2 个桥墩灯眩光热点 GI≈0.90；遮挡显著暗格约 754 格。
- Puppeteer（本机 Chrome + SwiftShader）端到端：页面 0 console error；
  清单选灯→面板/曲线/统计刷新；功率 200→90W 后峰值 206→93lx；
  画布点选灯成功；拖拽移动时高度不变、X/Z 正确更新；高度/朝向手柄可用；
  点击放置创建 L-13；整体页 KPI/热点/12 行总表/导出按钮齐全；
  生产 `preview` 冒烟通过；CSV 含 BOM、12 行明细 + 采购汇总（12 盏/¥11,920）+ 校验摘要。
