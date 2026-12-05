/** 快速诊断：启动 Chrome → 打开页面 → 打印控制台错误/异常与 #root 状态 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL = process.env.DIAG_URL || 'http://127.0.0.1:8090/#/login';
const PORT = 9224;
const CHROME = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PROFILE = path.join(root, 'shots', '.diag-profile');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=412,915', 'about:blank',
], { stdio: 'ignore' });

const list = await (async () => {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); const l = await r.json(); if (l.some((t) => t.type === 'page')) return l; } catch {}
    await sleep(300);
  }
  throw new Error('cdp not ready');
})();
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
const logs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    logs.push('EXCEPTION: ' + (d.exception?.description || d.text));
  }
  if (m.method === 'Runtime.consoleAPICalled') {
    logs.push(`CONSOLE.${m.params.type}: ` + m.params.args.map((a) => a.value || a.description || a.preview?.url || '').join(' '));
  }
  if (m.method === 'Log.entryAdded') logs.push('LOG: ' + JSON.stringify(m.params.entry));
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
if (process.env.SHOT_PATH) {
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
}
await send('Page.navigate', { url: URL });
await sleep(9000);
if (process.env.SHOT_PATH) {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(process.env.SHOT_PATH, Buffer.from(shot.data, 'base64'));
  console.log('SHOT saved:', process.env.SHOT_PATH);
}
const state = await send('Runtime.evaluate', { expression: `(() => ({ href: location.href, rootLen: document.getElementById('root')?.innerHTML?.length || 0, rootHead: (document.getElementById('root')?.innerHTML||'').slice(0,200), scripts: [...document.scripts].map(s=>s.src) }))()`, returnByValue: true });
console.log('STATE:', JSON.stringify(state.result.value, null, 2));
console.log('\n--- 浏览器日志 ---');
console.log(logs.length ? logs.join('\n') : '(无控制台输出/异常)');
try { spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
process.exit(0);
