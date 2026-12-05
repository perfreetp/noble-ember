/**
 * 请求层集成测试（Node 直接运行 ESM，对 localhost:4000 真实接口）。
 * 运行前先启动 server：cd server && npm start
 * 运行：node test/request-layer.test.mjs
 */
import assert from 'node:assert/strict';

/* ---------- 浏览器 API 最小 mock（必须在 import 被测模块前安装） ---------- */
const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
  clear: () => memory.clear(),
};
class FakeChannel {
  constructor() { this.name = ''; }
  postMessage() {}
  addEventListener() {}
  removeEventListener() {}
}
globalThis.BroadcastChannel = FakeChannel;
globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true };
// Node 26 自带只读全局 navigator 且没有 onLine，补上供离线判断使用
Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true, writable: true });
globalThis.__API_BASE__ = 'http://localhost:4000/api';

const { session } = await import('../src/lib/session.js');
const { httpClient, ApiError, networkSim } = await import('../src/lib/httpClient.js');
const { queryClient } = await import('../src/lib/queryClient.js');
const { eventLog } = await import('../src/lib/events.js');
const offline = await import('../src/lib/offlineQueue.js');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}
const types = () => eventLog.list().map((e) => e.type);
const countType = (t) => types().filter((x) => x === t).length;

async function realLogin() {
  const res = await fetch('http://localhost:4000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'trainer', password: '123456' }),
  });
  assert.equal(res.status, 200, '前置：登录接口可用（server 是否已启动？）');
  return res.json();
}

console.log('— 测试 1：access token 过期，多个并发请求一起排队，刷新成功后按原顺序重放 —');
await test('4 个并发请求只触发 1 次刷新，且按 FIFO 顺序全部成功', async () => {
  const data = await realLogin();
  session.setSession(data);
  networkSim.expireAccessToken(); // 抹掉 access token，保留 refresh token
  assert.equal(session.getAccessToken(), null);
  eventLog.clear();

  const urls = ['/auth/me', '/patients', '/patients/1/program', '/patients/2/program'];
  const results = await Promise.all(urls.map((u) => httpClient.get(u)));
  assert.equal(results.length, 4);
  assert.ok(results.every(Boolean));

  assert.equal(countType('refresh:start'), 1, '刷新请求必须单飞（仅 1 次）');
  assert.equal(countType('refresh:success'), 1);
  assert.equal(countType('queue:enqueue'), 4, '4 个请求全部入队');
  assert.equal(countType('queue:replay'), 4, '4 个请求全部重放');

  const replays = eventLog.list().filter((e) => e.type === 'queue:replay');
  const order = replays.map((e) => e.detail.url);
  assert.deepEqual(order, urls, `重放顺序必须与发起顺序一致，实际：${order.join(' → ')}`);
  assert.ok(session.getAccessToken(), '刷新后新 access token 已落盘');
});

console.log('— 测试 2：刷新失败（refresh token 无效），队列统一拒绝并清空登录态 —');
await test('3 个并发请求统一拒绝 SESSION_EXPIRED，会话被清除', async () => {
  const data = await realLogin();
  session.setSession(data);
  // 写入无效 refresh token 并抹掉 access token
  const broken = { ...data, tokens: { refreshToken: 'eyJ6IjoxfQ.badsignature', accessToken: '' } };
  session.setSession(broken);
  eventLog.clear();

  const settled = await Promise.allSettled([
    httpClient.get('/patients'),
    httpClient.get('/patients/1/program'),
    httpClient.get('/auth/me'),
  ]);
  assert.ok(settled.every((r) => r.status === 'rejected'), '全部请求必须被拒绝');
  assert.ok(settled.every((r) => r.reason.code === 'SESSION_EXPIRED'), '拒绝原因统一为 SESSION_EXPIRED');
  assert.equal(countType('queue:reject-all'), 1);
  assert.equal(session.isAuthenticated(), false, '刷新失败后本地登录态已清空（路由守卫会跳登录）');
});

console.log('— 测试 3：同一 queryKey 的并发查询合并为一次请求 —');
await test('两个组件同时请求同一份疗程，fetcher 只执行 1 次', async () => {
  const data = await realLogin();
  session.setSession(data);
  queryClient.clearAll();
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return httpClient.get('/patients/3/program');
  };
  const [a, b] = await Promise.all([
    queryClient.fetchQuery({ key: 'program:3', fetcher }),
    queryClient.fetchQuery({ key: 'program:3', fetcher }),
  ]);
  assert.equal(calls, 1, '在途请求必须合并');
  assert.deepEqual(a, b);
  assert.equal(countType('query:dedup'), 1);
});

console.log('— 测试 4：缓存按 staleTime 失效后重取 —');
await test('失效时间内命中缓存，过期后重新请求', async () => {
  queryClient.clearAll();
  let calls = 0;
  const key = 'ttl-test';
  const fetcher = async () => { calls += 1; return { n: calls }; };

  await queryClient.fetchQuery({ key, fetcher, staleMs: 120 });
  await queryClient.fetchQuery({ key, fetcher, staleMs: 120 });
  assert.equal(calls, 1, '未过失效时间不应重取');
  assert.equal(countType('query:cache-hit') >= 1, true);

  await new Promise((r) => setTimeout(r, 160));
  const fresh = await queryClient.fetchQuery({ key, fetcher, staleMs: 120 });
  assert.equal(calls, 2, '过了失效时间必须重取');
  assert.equal(fresh.n, 2);
});

console.log('— 测试 4b：invalidate 标记过期，setQueryData 即时写入回显 —');
await test('invalidate 后同 key 强制重取；setQueryData 立即更新缓存且不发请求', async () => {
  queryClient.clearAll();
  let calls = 0;
  const key = 'echo-key';
  const fetcher = async () => { calls += 1; return { v: calls }; };

  await queryClient.fetchQuery({ key, fetcher, staleMs: 5000 });
  assert.equal(calls, 1);

  // invalidate 后即使未到 staleTime，普通读取也必须重取（updatedAt 已归零）
  queryClient.invalidate(key);
  await queryClient.fetchQuery({ key, fetcher, staleMs: 5000 });
  assert.equal(calls, 2, '失效标记必须强制重取');

  // 模拟提交成功后服务端回显写入：不再触发 fetcher
  queryClient.setQueryData(key, { v: 99, fromServer: true });
  const cached = await queryClient.fetchQuery({ key, fetcher, staleMs: 5000 });
  assert.equal(calls, 2, 'setQueryData 后应命中缓存，不发请求');
  assert.deepEqual(cached, { v: 99, fromServer: true });
});

console.log('— 测试 5：断网提交进入本地草稿，恢复后自动补传成功 —');
await test('离线草稿落盘并显示未同步，网络恢复后 FIFO 自动同步', async () => {
  const data = await realLogin();
  session.setSession(data);
  queryClient.clearAll();

  // 先拿患者 4 的当前版本号
  const program = await httpClient.get('/patients/4/program');
  const version = program.program.version;
  const before = program.weekCompleted;

  networkSim.setOffline(true);
  assert.equal(offline.isOnline(), false);
  const payload = {
    exercise: '离线草稿自动补传测试', sets: 3, reps: 10, painScore: 2,
    note: '断网期间写入', baseVersion: version,
  };
  const draft = offline.enqueueDraft({ patientId: 4, patientName: '测试患者', payload });
  assert.equal(draft.status, 'pending');
  const stored = offline.getDrafts();
  assert.equal(stored.length, 1, '草稿已落 localStorage');
  assert.equal(stored[0].status, 'pending', '状态为未同步');

  // 恢复网络（测试环境 window 事件为 mock，直接调用队列入口模拟浏览器 online 事件）
  networkSim.setOffline(false);
  window.dispatchEvent(new Event('app:online'));
  await offline.processQueue();

  assert.equal(offline.getDrafts().length, 0, '补传成功后草稿移除');
  const after = await httpClient.get('/patients/4/program');
  assert.equal(after.weekCompleted, before + 1, '服务端进度已更新，回显包含补传的打卡');
  assert.equal(after.program.version, version + 1, '乐观锁版本推进');
});

console.log('— 测试 6：离线草稿补传遇到 409 时挂起为 conflict 并保留差异 —');
await test('陈旧版本草稿补传 → conflict 挂起，rebase 后重提成功', async () => {
  const data = await realLogin();
  session.setSession(data);
  const program = await httpClient.get('/patients/5/program');
  const staleVersion = program.program.version;

  // 先用正确版本制造一次真实提交，把服务端版本顶上去
  await httpClient.post('/patients/5/checkins', {
    exercise: '先到的其他页签提交', sets: 2, reps: 8, painScore: 1, note: '',
    baseVersion: staleVersion,
  });

  networkSim.setOffline(true);
  const draft = offline.enqueueDraft({
    patientId: 5, patientName: '测试患者5',
    payload: {
      exercise: '陈旧版本的离线草稿', sets: 4, reps: 12, painScore: 4, note: '旧基准',
      baseVersion: staleVersion, // 已过期
    },
  });
  networkSim.setOffline(false);
  window.dispatchEvent(new Event('app:online'));
  await offline.processQueue();

  const stuck = offline.getDrafts().find((d) => d.id === draft.id);
  assert.ok(stuck, '草稿仍保留');
  assert.equal(stuck.status, 'conflict', '冲突草稿挂起，不自动重试');
  assert.ok(stuck.conflict?.currentVersion > staleVersion, '挂起信息带服务端当前版本');

  // 训练师确认合并：rebaseAndRetry 内部已自行触发 processQueue，等待其完成
  offline.rebaseAndRetry(draft.id);
  for (let i = 0; i < 20 && offline.getDrafts().length > 0; i += 1) {
    await new Promise((r) => setTimeout(r, 50));
  }
  const rest = offline.getDrafts();
  assert.equal(rest.length, 0, '合并重提成功，草稿清空');
});

console.log(`\n结果：${passed} 个测试通过${process.exitCode ? '，存在失败' : ''}`);
