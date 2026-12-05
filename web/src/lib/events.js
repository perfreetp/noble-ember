/**
 * 全局调试事件总线：请求层 / 缓存层 / 离线队列把关键动作推到这里，
 * DebugDrawer 实时展示，便于观察令牌排队、重放顺序、缓存合并等行为。
 */
const MAX_EVENTS = 200;
const buffer = [];
const listeners = new Set();
let seq = 0;

export const eventLog = {
  log(type, detail = {}) {
    const event = { id: ++seq, time: new Date().toISOString(), type, detail };
    buffer.push(event);
    if (buffer.length > MAX_EVENTS) buffer.shift();
    listeners.forEach((fn) => fn(event));
  },
  list() {
    return [...buffer];
  },
  clear() {
    buffer.length = 0;
    listeners.forEach((fn) => fn({ id: 0, type: 'log:cleared', time: new Date().toISOString(), detail: {} }));
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
