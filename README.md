# 运动损伤康复训练打卡与进度记录系统

训练师工作台：患者疗程管理 + 本周训练打卡，重点打磨**前端登录态与请求层**。

- 前端：React 18 + Vite + Ant Design 5 + React Router
- 接口：纯 Node.js（零第三方依赖，内置 `node:sqlite`），HMAC 签名令牌
- 数据库：SQLite（`server/data/rehab.sqlite`，首次启动自动播种）

## 启动

需要 Node ≥ 22.5（开发环境为 Node 26，`node:sqlite` 已内置，无需编译原生模块）。

```bash
# 1. 接口服务（端口 4000）
cd server
npm start            # 首次启动自动建表并写入种子数据
npm run reset        # 可选：重建种子数据

# 2. 前端（端口 5173，/api 代理到 4000）
cd ../web
npm install
npm run dev
```

打开 http://localhost:5173 ，演示账号 **trainer / 123456**。

## 测试

```bash
cd web
npm test
```

11 个集成测试直接对运行中的接口验证请求层行为（启动 server 后执行）：
令牌排队与 FIFO 重放、刷新失败统一拒绝、查询在途合并、TTL 缓存失效重取、
离线草稿自动补传、409 冲突挂起与 rebase、跨页签登录态同步。

## 请求层与登录态设计（系统重点）

### 1. 双令牌与服务端校验

- 访问令牌 15 分钟过期（`ACCESS_TOKEN_TTL_MS` 可调），HMAC-SHA256 签名、常量时间比对；
- 刷新令牌 7 天，服务端白名单存储且**旋转式**：每次刷新旧 jti 立即作废，被盗重放会失败；
- 退出登录时未过期的访问令牌进入服务端黑名单，立即失效；
- 除 `/auth/login`、`/auth/refresh` 外，**每个接口**都经过 `verifyAccessToken` 中间件。

### 2. 过期排队、单飞刷新、按序重放（`web/src/lib/httpClient.js`）

- 请求收到 401 `TOKEN_EXPIRED` 后不各自刷新，而是进入 FIFO 等待队列“卡住”；
- 刷新请求全局单飞（single-flight），并发再多也只发一次；
- 刷新成功后按入队**原顺序串行重放**（调试面板可见 `queue:replay order 1..n`）；
- 刷新失败（刷新令牌被旋转/注销）→ 清空会话、队列统一拒绝，路由守卫统一跳登录页。

### 3. 查询合并与 TTL 缓存（`web/src/lib/queryClient.js`）

- 同一 `queryKey` 的在途请求合并为一次（同页多个组件共用一份疗程数据只发一次请求）；
- 成功结果缓存，按 `staleTime`（默认 30s，调试面板可调）判定失效，过期后后台重取、旧数据先渲染；
- 提交/补传成功后按 key 前缀主动失效，下次读取即重取。

### 4. 跨页签登录态同步（`web/src/lib/session.js`）

- `BroadcastChannel` 主通道 + `storage` 事件兜底；
- 一个页签退出登录或切换账号，另一个页签立刻收到事件并跳转登录页（带原因提示）；
- 令牌旋转是静默的，不打扰其他页签。

### 5. 离线草稿（`web/src/lib/offlineQueue.js`）

- 断网时提交打卡不报错，写入 localStorage 草稿并显示“未同步”；
- 浏览器 `online` 事件 / 模拟开关恢复后自动按 FIFO 补传；
- 补传遇 409 版本冲突则挂起，界面展示字段差异，确认后以服务端版本为基准 rebase 重提。

### 6. 乐观锁版本冲突

- 疗程带 `version`，打卡提交必须携带读取时的 `baseVersion`；
- 服务端版本已变则返回 409 + 双方数据，前端弹窗提示“记录已在别处被修改”并给出字段级差异。

## 页面

- **患者疗程页**：康复阶段、本周完成次数/计划、最近一次打卡时间、疼痛趋势迷你图；
  页头统计条与卡片列表是两个组件，共用 queryKey 演示请求合并。
- **本周训练打卡页**：疗程摘要、疼痛趋势、本周记录表（同一 queryKey 的三个消费者）、
  打卡表单（动作/组数/次数/疼痛 0-10 评分/备注），提交后服务端回显最新进度。
- **调试面板**（右上角）：实时事件流（请求/刷新/队列/缓存/草稿/会话）、
  模拟断网、模拟 access token 立即过期、调整缓存失效时间，便于直接演示上述机制。

## 目录

```
server/
  src/db.js       # node:sqlite 建表与连接
  src/tokens.js   # HMAC 令牌签发/校验/旋转/黑名单
  src/seed.js     # 种子数据（1 训练师 / 6 患者 / 5 周历史打卡）
  src/index.js    # 零依赖 HTTP 服务与全部接口
web/
  src/lib/        # session / httpClient / queryClient / offlineQueue / api / events
  src/context/    # AuthContext
  src/components/ # 布局、表单、冲突弹窗、草稿面板、疼痛趋势图、调试抽屉
  src/pages/      # 登录页、患者疗程页、本周打卡页
  test/           # 请求层与会话同步集成测试
```
