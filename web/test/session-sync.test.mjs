/**
 * 跨页签登录态同步测试。
 * 模拟同一浏览器两个文档：A 页签退出/换号 → storage 事件 → B 页签订阅者立刻收到。
 */
import assert from 'node:assert/strict';

const store = new Map();
const storageListeners = [];
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  // 浏览器语义：同一文档写入不触发自己的 storage 事件；跨文档场景用 emitExternalStorage 模拟
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
  clear: () => store.clear(),
};
/** 模拟“另一个页签”写入本地存储后，本页签收到的 storage 事件 */
function emitExternalStorage(key, newValue) {
  storageListeners.forEach((fn) => fn({ key, oldValue: null, newValue }));
}
// BroadcastChannel 在 Node 单进程里无法跨实例，本测试走 storage 事件兜底通道
globalThis.BroadcastChannel = class {
  constructor() { this.onmessage = null; }
  postMessage() {}
  addEventListener() {}
  removeEventListener() {}
};
globalThis.window = {
  addEventListener: (type, fn) => { if (type === 'storage') storageListeners.push(fn); },
  removeEventListener() {},
  dispatchEvent: () => true,
};
Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true, writable: true });

const { session } = await import('../src/lib/session.js');

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed += 1; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}`); console.error(e); process.exitCode = 1; }
};

const sessionA = { id: 1, name: '林康复' };
const sessionB = { id: 2, name: '陈训练' };
const make = (user) => ({
  user,
  tokens: {
    accessToken: `acc-${user.id}`,
    refreshToken: `ref-${user.id}`,
    tokenType: 'Bearer',
    expiresIn: 900,
  },
});

console.log('— 跨页签登录态同步 —');

await test('A 页签登录后，本页签订阅者收到 login 事件', async () => {
  const events = [];
  const unsub = session.subscribe((e) => events.push(e));
  session.setSession(make(sessionA));
  assert.equal(session.isAuthenticated(), true);
  assert.equal(session.getUser().name, '林康复');
  assert.ok(events.some((e) => e.reason === 'login'));
  unsub();
});

await test('B 页签视角：A 页签退出导致存储被清空，B 立刻收到 external-clear', async () => {
  session.setSession(make(sessionA));
  const events = [];
  const unsub = session.subscribe((e) => events.push(e));

  // 模拟另一文档删除会话 key（A 页签退出）
  store.delete('rehab.session.v1');
  emitExternalStorage('rehab.session.v1', null);

  const evt = events.find((e) => e.reason === 'external-clear');
  assert.ok(evt, 'storage 事件必须转换为 external-clear 会话事件');
  assert.equal(evt.authenticated, false);
  assert.equal(session.isAuthenticated(), false);
  unsub();
});

await test('B 页签视角：A 页签切换账号，B 立刻读到新用户并收到 external-update', async () => {
  session.setSession(make(sessionA));
  const events = [];
  const unsub = session.subscribe((e) => events.push(e));

  const next = JSON.stringify(make(sessionB));
  store.set('rehab.session.v1', next);
  emitExternalStorage('rehab.session.v1', next);

  const evt = events.find((e) => e.reason === 'external-update');
  assert.ok(evt, '另一页签的登录写入必须通知本页签');
  assert.equal(session.getUser().id, 2);
  unsub();
});

await test('本页签切换账号，事件 reason 为 switch', async () => {
  session.setSession(make(sessionA));
  const events = [];
  const unsub = session.subscribe((e) => events.push(e));
  session.setSession(make(sessionB));
  assert.equal(session.getUser().id, 2);
  assert.ok(events.some((e) => e.reason === 'switch'), '不同账号登录必须标记 switch');
  unsub();
});

await test('令牌旋转只换 tokens，不产生会话广播事件，也不写 storage 事件', async () => {
  session.setSession(make(sessionA));
  const events = [];
  const unsub = session.subscribe((e) => events.push(e));
  session.setTokens({ accessToken: 'acc-new', refreshToken: 'ref-new', tokenType: 'Bearer', expiresIn: 900 });
  assert.equal(events.length, 0, '静默旋转不应触发本页签订阅者');
  assert.equal(session.getAccessToken(), 'acc-new');
  unsub();
});

console.log(`\n结果：${passed} 个测试通过${process.exitCode ? '，存在失败' : ''}`);
