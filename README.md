# 器械配合姿态批量生成与档位覆盖检查系统

按目标用户体型范围批量生成训练架配合姿态、检查调节档位覆盖情况的纯前端系统。
原生 **TypeScript + Web Components** 搭界面,**PixiJS v8** 绘制二维姿态缩略图、覆盖热力图与厂商检查图。

## 功能点与实现对照

| # | 需求 | 实现位置 |
|---|------|----------|
| 1 | 身高 1.55–1.95m 五档体型,生成肩宽/臂展等参数,体型卡片 | `src/domain/body-types.ts` · `components/body-cards.ts` |
| 2 | 选训练架,读孔位间距/调节档位,画档位刻度条 | `src/domain/rack.ts` · `components/rack-selector.ts` · `components/scale-strip.ts` |
| 3 | 批量生成站姿/坐姿配合姿态缩略图,网格排列 | `components/pose-grid.ts` · `render/pose-renderer.ts` |
| 4 | 标把手与关节对应位置,档位对不上红框圈出 | `render/draw.ts`(`drawFigure`)· `domain/fit.ts` 适配判定 |
| 5 | 各档位被哪些体型覆盖,画热力图(越深越全) | `domain/fit.ts` `computeCoverage` · `render/heatmap-renderer.ts` |
| 6 | 拖滑块看某档下全体型并排对比 | `components/scale-strip.ts` · `components/level-compare.ts` |
| 7 | 按体型顺序逐张绘制,网格逐步填满 | `pose-grid.ts` 定时逐张 `addChild`(180ms/张,带生成令牌防竞态) |
| 8 | 点红框缩略图放大看偏差距离,列建议档位 | `components/detail-modal.ts` · `domain/fit.ts` `suggestLevels` |
| 9 | 热力图+偏差列表合成一张检查图,导出 PNG | `components/report-composer.ts`(Pixi `extract.canvas` 导出) |

## 架构

```
src/
├── domain/          # 纯函数领域层,不依赖 Pixi/DOM,全部可单测
│   ├── body-types.ts  # 五档人体参数(等比缩放+比例微调)
│   ├── rack.ts        # 孔位/档位模型、最近档位查找
│   ├── ik.ts          # 二维两骨逆运动学(余弦定律,含不可达处理)
│   ├── fit.ts         # 适配判定、姿态关键点、覆盖统计、建议档位
│   └── types.ts
├── render/          # PixiJS 绘制层(人形/器械/缩略图/热力图)
├── state/           # 单一 store(不可变更新+订阅)与事件名
└── components/      # Web Components,Shadow DOM 隔离样式
    └── base.ts      # 订阅基类 + 共享 CSS
```

- **姿态解算**:肩→肘→腕两骨 IK,目标不可及时手臂完全伸直并标记 `unreachable`;
  握持中心沿肩→握把方向回退一个手长作为腕部目标。
- **适配判定**:`|孔位高度 − 理想握持高度| ≤ 容差` 且握持点在手臂可及范围内。
- **世界坐标统一为米**,展示层换算毫米;画布经 `WorldTransform` 做米→像素映射。

## 运行

```bash
npm install
npm run dev        # 开发服务器
npm test           # 20 个领域层单元测试(Vitest)
npm run build      # 严格类型检查 + 生产构建
```

端到端冒烟(headless Chrome + SwiftShader WebGL,验证 9 个功能点的真实浏览器路径):

```bash
npm run build
npx vite preview --port 4173 --host 127.0.0.1   # 另开终端
npm run e2e                                      # 15 项检查,含 PNG 导出与截图
```

## 预置数据

- 两款训练架:A 架 50mm 孔距 33 档(容差 ±20mm)、B 架 75mm 孔距 21 档(容差 ±25mm),
  孔距越大离散误差越大,可对比两架的覆盖热力图差异。
- 容差刻意设为小于半个孔距,使部分体型×姿态组合产生真实的红框超差案例。
