# 保护区巡护事件与隐患记录系统

面向保护区管理局与一线巡护员的巡护事件 / 隐患记录系统。前端 React + Ant Design,后端 Node(Express)模拟接口,同一套设计规范,三档断点布局,三套主题。

## 启动

```bash
# 后端模拟接口(端口 4000)
cd server && npm install && npm start

# 前端开发服务(端口 5173,/api 代理到 4000)
cd web && npm install && npm run dev
```

打开 http://localhost:5173 。数据在服务端启动时确定性生成:**1000 条隐患记录、300 个巡护点位**,内存存储,重启即重置。

## 功能与实现要点

### 响应式三档断点(手机 <768px / 平板 768–1199px / 桌面 ≥1200px)
- **总览页**:桌面左右分栏(地图 + 统计侧栏);平板地图收起为可展开卡片;手机上下堆叠单列。
- **导航**:手机为底部导航栏,平板收起为图标侧边栏,桌面为完整侧边栏。
- **隐患台账**:宽屏为密集表格(antd `virtual` 虚拟滚动,1000 条流畅滚动,滚动到底自动加载下一页);窄屏自动折叠为卡片列表,IntersectionObserver 无限加载。

### 三套主题统一变量管理(亮色 / 暗色 / 品牌绿)
- antd token 与 CSS 变量同源定义于 `web/src/theme.js`,切换只改 `data-theme` + `ConfigProvider`。
- 全局 0.3s 颜色过渡,切换连贯;`index.html` 内联脚本在 React 加载前还原主题背景,**不闪白屏**。

### 离线打卡与补传(`web/src/offlineQueue.js`)
- 断网(或顶栏打开“断网模拟”)时打卡进入 localStorage 本地队列,断网 8 小时后恢复仍在。
- 恢复网络后**按打卡时间升序逐条补传**,每条显示三态:排队 / 上传中 / 已同步。
- 每条打卡创建时生成客户端唯一编号 `clientId`(UUID),服务端按 `clientId` 幂等去重——同一次打卡重复提交/补传不会产生第二条。

### 隐患并发编辑冲突(不静默覆盖)
- 记录带 `version`,服务端按字段维护 `fieldVersions`。
- 提交携带 `baseVersion`;若某字段在你读取后被他人修改,服务端返回 409 及冲突字段清单(我的值 / 对方的值)。
- 前端弹出合并对话框,**逐字段选择保留哪边**后,以服务端最新版本为基准合并提交。

## 接口一览

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/overview` | 总览统计 |
| GET | `/api/hazards?page&pageSize&status&level&region&keyword` | 隐患分页/筛选 |
| PUT | `/api/hazards/:id` | `{baseVersion, changes}`;冲突返回 409 + 字段清单 |
| GET | `/api/points` | 300 个巡护点位 |
| POST | `/api/checkins` | 打卡,按 `clientId` 幂等 |
| GET | `/api/checkins` | 已接收打卡 |
