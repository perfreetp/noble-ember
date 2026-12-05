# 营区周界巡更打卡 Web 应用

面向营区哨兵的周界围墙 / 要害部位巡更打卡 PWA：**React 18 + Vite + Workbox(PWA) + IndexedDB + Zustand**，
本地 **Node + Express + SQLite（Node 内置 `node:sqlite`，零原生编译）** 模拟接口服务。
支持离线打卡、照片压缩取证、队列自动同步、同点位冲突逐条裁决、报警处置、交接班，
以及值班员另一台设备上的同步轨迹 / 漏打监控大屏。

---

## 一、需求实现对照

| 需求 | 实现 |
| --- | --- |
| React + Workbox + IndexedDB | React 18 + `vite-plugin-pwa`（generateSW，预缓存 20 个产物 + 运行时缓存）；IndexedDB 封装见 `client/src/lib/idb.js`（`queue` / `outbox` / `kv` 三个 store，DB 版本号 `DB_VERSION=1`） |
| 沿周界围墙和要害部位点位、按顺序打卡 | 12 个点位（10 个围墙点 + 弹药库/变电所 2 个要害部位），共享坐标模型 `shared/camp.mjs`；地图与列表均按 `seq` 排序，未完成前不可跳点打卡（可查看） |
| 手机打开应用 | 移动优先 UI（412px 设计基准，安全区 `env(safe-area-inset-*)`），PWA 可“添加到主屏幕”，`index.html` 含 viewport / theme-color / 图标 / manifest |
| 没信号照常打卡 | 打卡记录（含经纬度、时间戳、压缩照片 dataURL）先写 IndexedDB `queue`（`queued` 状态）；离线顶栏显示“离线模式”，在线/网络恢复/页面可见/15s 定时/手动都会触发同步 |
| 记录含经纬度、时间戳、现场照片 | 每条记录含 `lat/lng/accuracy/locationSource/checkinAt/photoDataUrl/photoSize`；定位优先 GPS，非安全上下文（HTTP 局域网）/拒绝/超时回退点位坐标并如实标记 `simulated` |
| 照片先压到 200KB 以下再入队 | `client/src/lib/photo.js`：最长边限制 → 逐档降 JPEG 质量 → 仍超限继续缩尺寸；示例照同样走压缩管线（实测 960×720 场景照压缩后约 25KB） |
| 回值班室连网自动推队列 | `client/src/lib/sync.js` 批量 POST `/api/sync/checkins`；幂等键 `clientId`，重试不重复入库；失败回退 `failed` 保留在队列 |
| 服务端返回每条“新增 / 冲突” | 服务端逐条处理：同班次+同点位+不同哨兵且存在有效记录 → `conflict`（带双方完整记录与照片 URL）；否则 `created`；重复 `clientId` → `exists` |
| 冲突逐条弹出，看两边时间和照片，选保留/合并 | `client/src/components/ConflictGate.jsx`：全局冲突门，按时间逐条呈现左右对比卡（人员、日期、时分秒、坐标、定位来源、备注、现场照、可放大），三个裁决按钮：**保留我方 / 保留对方 / 合并成一条** |
| 选中后立刻回写服务端 | `POST /api/conflicts/:id/resolve` 事务处理：`keep_local`（本机记录转 valid、对方 superseded）、`keep_remote`（本机 discarded）、`merge`（生成合并记录，`merge_info` 保留双方时间/人员/照片引用，原两条置 merged）；客户端 await 成功后才关闭/进入下一条 |
| 切到报警/交接再切回，未同步条数和选中点位还在 | 选中点位存 Zustand `persist`（localStorage `patrol-ui-v1`）；未同步/冲突计数由 IndexedDB 实时统计并经 `queueBus` 订阅刷新；三个模块为 `React.lazy` 独立 chunk，切走不销毁全局 store |
| 三个业务模块合进一个入口、按需加载、共享登录态与哨兵身份 | 单一 HashRouter 入口 + `SentinelShell` 底部三 Tab；Patrol/Alarms/Handover 各自独立 chunk（构建产物可见 `Patrol-*.js` / `Alarms-*.js` / `Handover-*.js`）；登录态与当前用户在 `useAuth`（persist `patrol-auth-v1`），三页共用 |
| 值班员另一台设备只看同步完成轨迹和漏打点位 | 值班员账号 D001 登录进入 `/monitor` 大屏；`GET /api/monitor` 只返回 `status='valid'` 的裁决后记录；漏打 = 无有效打卡且超过计划时间 **15 分钟**，地图红点脉冲、列表红卡、统计卡红色高亮 |
| 点位按班次生成 | `shifts` + `shift_points` 表；`GET /api/shift/current` 按本地时间判定白班(08:00–20:00)/夜班(20:00–次日08:00)，为 12 点位生成 `scheduledAt` |
| 漏打超过 15 分钟标红 | 服务端 `MISSED_GRACE_MS=15min` 计算状态；客户端 `useNow` 每 15–30s 重算，`missed` 状态统一红色（地图脉冲动画、`pt-state-missed`、`state-missed`、漏打列表逾期分钟数） |
| 本地缓存有版本号，服务端出新版本提示刷新 | IndexedDB `DB_VERSION=1` + `kv` 缓存；`shared/version.json` 单一版本源（构建注入 `__APP_VERSION__`/`__CACHE_SCHEMA__`，服务端 `/api/version` 读取）；`version-check.js` 每 5 分钟比对，服务端版本更高/缓存 schema 升级 → 顶部更新条“立即刷新”；Workbox `registerType:'prompt'` 的新 SW `onNeedRefresh` 走同一提示条，确认后 `SKIP_WAITING` + `controllerchange` 自动刷新 |
| Node 本地接口 + SQLite 落数据 | `server/index.js`（Express）+ `server/db.js`（`node:sqlite` DatabaseSync，文件 `server/data/patrol.db`，WAL）；用户/点位/班次/计划/打卡/冲突/报警/交接/元数据共 9 张表，照片以 BLOB 入库并经 `/api/photos/...` 提供 |

---

## 二、技术栈与目录

```
workspace/
├── package.json            # 根脚本：构建/启动/测试；服务端依赖 express/cors/selfsigned
├── shared/
│   ├── version.json        # 应用版本 + 缓存 schema 版本（客户端构建注入 & 服务端读取的单一源）
│   ├── camp.mjs            # 营区模型：12 点位(x/y 米 + 经纬度互算)、用户、班次窗口、计划生成
│   └── png-paint.mjs       # 零依赖 PNG 绘制器（生成图标与服务端种子“现场照”）
├── scripts/
│   ├── gen-icons.mjs      # 生成 PWA 图标到 client/public/icons
│   ├── dev.mjs            # 同时拉起 API(8080) 与 Vite(5173)
│   ├── e2e-api.mjs        # 接口端到端自检（独立临时 SQLite + 3099 端口，27 项断言）
│   ├── ui-flow.mjs        # CDP 浏览器全流程 UI 验证（24 项检查 + 11 张截图）
│   └── cdp-diag.mjs       # CDP 诊断/截图工具
├── server/
│   ├── index.js            # Express 路由、静态托管 client/dist、HTTP+HTTPS 启动
│   ├── db.js               # SQLite 连接、建表、目录与演示种子
│   └── data/               # 运行时生成（已 gitignore）：patrol.db、自签证书
└── client/
    ├── package.json        # React18 / react-router-dom6 / zustand4 / vite6 / vite-plugin-pwa
    ├── vite.config.js      # base './'、版本注入、PWA Workbox 配置、/api 代理
    ├── index.html
    ├── public/icons/      # 192/512/maskable/favicon/apple-touch 图标（脚本生成）
    └── src/
        ├── main.jsx        # 挂载 + Workbox 注册/更新回调
        ├── App.jsx         # HashRouter 路由 + 懒加载 + ErrorBoundary
        ├── styles.css      # 设计系统（亮/暗 token、移动优先、响应式）
        ├── store.js        # useAuth（登录态/身份，持久化）、usePatrol（选中点位等）、useSync
        ├── lib/
        │   ├── idb.js         # IndexedDB 封装 + queueBus 变更总线
        │   ├── api.js         # fetch 客户端（token 取自持久化登录态）
        │   ├── sync.js        # 队列同步引擎 + outbox 回放 + 冲突裁决回写
        │   ├── photo.js       # Canvas 照片压缩 <200KB + 示例现场照
        │   ├── geo.js         # GPS / 点位坐标兜底
        │   ├── version-check.js
        │   ├── useQueue.js    # React 订阅 hook
        │   └── util.js
        ├── components/     # CampMap(SVG 营区图)、ConflictGate、Sheet、PhotoImg、
        │                    # SyncPill、UpdateBanner、Toaster、SentinelShell、
        │                    # RequireRole、ErrorBoundary、icons
        └── pages/          # Login、Patrol(+CheckinSheet)、Alarms、Handover、Monitor
```

---

## 三、快速开始

> 环境要求：Node.js ≥ 22（开发机为 Node v26，使用内置 `node:sqlite`，**无需 Python/编译工具链**）。
> 仓库已安装好 `node_modules`（根与 client）；如在新环境先执行 `npm run setup`。

```bash
# 1. 安装依赖（根服务端 + 客户端）
npm run setup

# 2. 构建前端（会先重新生成 PWA 图标，产物在 client/dist，含 sw.js / manifest）
npm run build

# 3. 启动本地接口服务（同时托管前端构建产物）
npm start
```

打开：

- 本机：<http://localhost:8080>
- 手机（与电脑同一局域网）：启动日志会打印局域网地址，例如 <http://10.100.13.35:8080>
- HTTPS（自签证书，默认另起 8443）：<https://localhost:8443> 或 `https://<局域网IP>:8443`
  - 手机使用真实 GPS 与 Service Worker 离线能力需要安全上下文：局域网 HTTP 下浏览器禁用 `geolocation` 与 SW，
    应用会自动用点位坐标兜底、PWA 缓存不注册；用 HTTPS 并在手机上信任自签证书后即可获得完整能力。
  - 仅想启动 HTTP：`ENABLE_HTTPS=0 npm start`；改端口：`PORT=3000 npm start`。

开发模式（热更新，Vite 5173 把 `/api` 代理到 8080）：

```bash
npm run dev        # 一个命令同时启动 server/index.js 与 client Vite
# 或分别：npm run dev:server   /   npm run dev:client
```

### 演示账号（口令均为 `1234`）

| 工号 | 姓名 | 角色 | 入口 |
| --- | --- | --- | --- |
| `S001` | 王强 | 哨兵 · 白班巡更一组 | 巡更打卡 / 报警处置 / 交接班 |
| `S002` | 李军 | 哨兵 · 白班巡更二组（种子冲突的“对方”） | 同上 |
| `S003` | 陈晨 | 哨兵 · 夜班巡更组 | 同上 |
| `D001` | 赵磊 | 值班员 | 监控大屏（轨迹 + 漏打） |

快捷登录（自动化/演示）：<http://localhost:8080/?as=S001#/patrol>、<http://localhost:8080/?as=D001#/monitor>。

---

## 四、推荐演示路径（约 3 分钟）

1. 以 **王强 S001** 登录（口令 1234），进入巡更页：可见当前班次、12 点位 SVG 地图、顺序列表、
   漏打红色脉冲（计划时间围绕启动时刻锚定，任何真实时间启动都能看到“已漏打 / 宽限内 / 未到点”混合状态）。
2. 选中 **1 号 东门哨位 P01** →「现场打卡」→「使用示例现场照」（或拍照/选图）：
   照片经 Canvas 压缩到约 25KB（徽章显示 `xx KB ≤ 200KB`）→「确认打卡」。
   记录立即写入 IndexedDB，约 1 秒后自动同步；服务端发现 **李军 S002 已在同点位有种子打卡（带现场照）**，
   冲突门自动逐条弹出：左右对比王强 vs 李军的时间、坐标、备注、照片。
3. 分别体验三个裁决：
   - **保留我方（王强）**：P01 以本机记录为有效，李军种子记录置 superseded，立即回写；
   - 对 **P04 北围墙中段** 再打一次卡可触发第二条冲突，选 **合并成一条**，监控轨迹中会出现带 `mergeInfo` 的合并记录；
   - **保留对方** 则本机记录 discarded。
4. 继续按顺序打卡 **P02 东围墙段**（无冲突，直接新增）；观察顶栏同步胶囊从「待同步 N」变为「已同步」。
5. 切到 **报警处置**：查看种子报警；对“周界越界”点「接单处置」→「提交处置结果」（写操作走 outbox，离线也可提交）。
6. 切到 **交接班**：统计卡自动汇总本班巡更/同步/未同步/冲突数；选择接班人、清点装备、手写签名（Canvas 鼠标/触摸）
   → 提交；下方出现交接单（含签名图、装备、统计）。
7. 在三个模块间来回切换：选中点位（如 P03 东北角楼）与未同步条数保持不变。
8. 另开一个浏览器/设备，以 **赵磊 D001** 登录：监控大屏只显示已同步且裁决生效的轨迹（绿色连线按打卡时间排序）、
   漏打红卡（逾期分钟数）、统计卡；点击点位/轨迹可看详情与大图。手机宽度下为两列统计 + 单列布局。
9. 离线验证（可选）：DevTools → Network → Offline 后继续打卡，记录停留在队列（顶栏“离线模式”+角标）；
   恢复网络后自动推送。也可在 Application → IndexedDB 查看 `camp-patrol-cache`。
10. 版本提示（可选）：修改 `shared/version.json` 的 `version` 并重启服务端 / 重新构建客户端后，
    客户端轮询发现新版本即出现刷新条；Workbox 检测到新 SW 也会提示刷新。

---

## 五、同步与冲突机制

- **本地队列 `queue`**：每条记录 `clientId`（客户端 UUID）为主键，状态机
  `queued → syncing → done`；冲突项 `→ conflict`（携带服务端冲突载荷）；网络/服务失败 `→ failed`（可重试）。
- **发件箱 `outbox`**：报警上报/接单/处置、交接班等写操作同样先入 IndexedDB，由同步引擎按 kind 回放，成功删除。
- **触发时机**：入队后 1.2s 防抖、`online` 事件、`visibilitychange`（可见时）、每 15s 轮询、顶栏/按钮手动。
- **批量协议**：`POST /api/sync/checkins { records: [...] }` → `{ results: [{ clientId, outcome, ... }] }`，
  `outcome ∈ created | conflict | exists | error`；冲突载荷含 `conflictId` 与 `incoming/existing` 两条 `publicCheckin`。
- **裁决回写**：`POST /api/conflicts/:id/resolve { decision }`，SQLite 事务内更新记录状态与冲突状态，返回 canonical 记录；
  客户端把对应队列项置 `done` 并记录 `resolution`，冲突门自动推进到下一条。
- **值班视图隔离**：`/api/monitor` 仅取 `status='valid'`；`pending_conflict / superseded / discarded / merged`
  均不进入轨迹，合并产生的新 valid 记录带 `merge_info` 可供审计。

---

## 六、数据模型（SQLite）

`users`（4 个演示账号）、`points`（12 点位，含 x/y/经纬度/seq/wall_seq）、
`shifts`（班次）、`shift_points`（班次点位计划时间）、
`checkins`（打卡：client_id 唯一幂等、照片 BLOB、状态、merge_info、conflict_id）、
`conflicts`（冲突与裁决）、`alarms`（报警与处置）、`handovers`（交接单 + 签名 PNG BLOB）、
`meta`（引导时间等）。数据库文件默认 `server/data/patrol.db`（WAL 模式），
可用环境变量 `PATROL_DB` 指定路径（自动化测试使用独立库）。

---

## 七、主要 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/version` | 应用版本 / 缓存 schema 版本 |
| POST | `/api/auth/login` | `{userId, code}` 模拟登录，返回 token + 用户 |
| GET | `/api/users` | 账号名册（不含口令） |
| GET | `/api/points` | 12 点位共享模型 |
| GET | `/api/shift/current` | 当前班次 + 按班次生成的点位计划 |
| POST | `/api/sync/checkins` | 批量推送打卡队列，逐条返回 created/conflict/exists |
| GET | `/api/conflicts?status=open` | 冲突列表（含双方记录/照片 URL） |
| POST | `/api/conflicts/:id/resolve` | `{decision: keep_local\|keep_remote\|merge}` |
| GET | `/api/monitor?shiftId=current` | 值班视图：点位状态、轨迹、漏打、统计 |
| GET | `/api/photos/checkin/:id` | 打卡现场照（BLOB） |
| GET | `/api/handovers/:id/signature` | 交接签名 PNG |
| GET/POST | `/api/alarms` | 报警列表 / 上报（clientId 幂等） |
| POST | `/api/alarms/:id/action` | `{action:'claim'\|'resolve', ...}` |
| GET/POST | `/api/handovers` | 交接列表 / 提交（含签名 dataURL） |

生产模式下 Express 同时托管 `client/dist` 并对非 `/api` 路径回退 `index.html`（应用本身使用 HashRouter）。

---

## 八、自动化验证

```bash
# 接口端到端：自动以独立临时 SQLite 在 3099 端口启动服务，
# 覆盖登录、班次、同步冲突、三种裁决、幂等、监控漏打、报警、交接签名（27 项断言）
npm run test:api

# 浏览器 UI 全流程（需本机 Chrome/Edge；先在 8090 起一个测试服务）：
PORT=8090 ENABLE_HTTPS=0 PATROL_DB=server/data/ui-flow.db node server/index.js &
UI_BASE=http://127.0.0.1:8090 npm run test:ui
# 脚本通过 CDP 驱动真实 Chrome：登录→压缩照片→打卡→冲突门→保留我方→
# P02→报警接单→手写签名交接→跨模块状态保持→D001 监控（桌面+手机），
# 24 项检查并输出 shots/00..11 截图，同时收集页面异常/console.error。
```

`shots/` 目录保留了本次交付的验证截图（登录、巡更、打卡弹层、照片就绪、冲突裁决、
裁决后记录、报警、交接、切回保持、监控桌面/手机）。

---

## 九、设计说明与边界

- **坐标模型**：营区使用本地平面坐标（x 东向米 / y 北向米），以 `(39.92N, 116.46E)` 为原点
  等距近似换算经纬度；服务端种子坐标与客户端 GPS 可在同一张 SVG 地图叠加。
- **班次计划时间锚定**：为保证任意真实时间启动都能演示“漏打 >15 分钟标红”，当前班次的路线计划
  锚定在“启动时刻前 75 分钟”起、每点间隔 15 分钟（`shared/camp.mjs` 的 `buildShiftSchedule`）；
  班次窗口（白/夜、起止）仍按真实时间判定。正式排程可改为固定时刻表。
- **定位兜底**：桌面/无 GPS/HTTP 局域网下使用点位坐标加 ±5m 抖动并标记 `simulated`，
  保证每条记录都有经纬度；真机 HTTPS 下优先真实 GPS。
- **模拟接口**：登录为演示口令校验 + mock token，无真实鉴权中间件；数据全部落在本机 SQLite，
  可随时删除 `server/data/` 重新初始化（种子会重建演示账号、当前班次、李军的 P01/P04 冲突记录、
  3 条报警与 1 条历史交接）。
- 浏览器要求：现代 Chromium / Safari / Edge（支持 IndexedDB、Canvas、Service Worker、dvh）。
