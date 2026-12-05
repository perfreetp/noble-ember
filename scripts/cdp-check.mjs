// 最小 CDP 诊断/交互脚本：启动无头 Chrome，捕获页面异常与 console，执行诊断并截图。
// 用法: node scripts/cdp-check.mjs [url] [shotPath]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const URL = process.argv[2] ?? 'http://127.0.0.1:4176/';
const SHOT = process.argv[3] ?? 'C:/Users/Administrator/AppData/Local/Temp/box-shots/cdp.png';
const PORT = 9333;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const USER_DIR = 'C:/Users/Administrator/AppData/Local/Temp/box-shots/chrome-cdp-profile';

mkdirSync(dirname(SHOT), { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*',
  `--user-data-dir=${USER_DIR}`,
  '--window-size=1680,1000',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('CDP endpoint not ready');
}

const wsUrl = await getWsUrl();
const ws = new WebSocket(wsUrl);
await new Promise((r, e) => { ws.onopen = r; ws.onerror = e; });

let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method) {
    events.push(msg);
  }
};
function send(method, params = {}) {
  const myId = ++id;
  return new Promise((resolve) => {
    pending.set(myId, resolve);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });
}

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Page.navigate', { url: URL });

const errors = [];
const consoleLogs = [];
const deadline = Date.now() + 12000;
while (Date.now() < deadline) {
  await sleep(500);
  while (events.length) {
    const e = events.shift();
    if (e.method === 'Runtime.exceptionThrown') {
      const d = e.params.exceptionDetails;
      errors.push(`EXCEPTION: ${d.text} ${d.exception?.description ?? ''} @${d.lineNumber}:${d.columnNumber}`);
    } else if (e.method === 'Runtime.consoleAPICalled') {
      const text = (e.params.args ?? []).map((a) => a.value ?? a.description ?? a.type).join(' ');
      if (e.params.type === 'error' || e.params.type === 'warning') consoleLogs.push(`${e.params.type}: ${text}`);
    } else if (e.method === 'Log.entryAdded') {
      const entry = e.params.entry;
      if (entry.level === 'error') errors.push(`LOG: ${entry.text} ${entry.url ?? ''}`);
    }
  }
}

// 诊断：canvas 数量、各 lower canvas 非背景像素比例
const diag = await send('Runtime.evaluate', {
  expression: `(() => {
    const cs = [...document.querySelectorAll('.canvas-container canvas.lower-canvas')];
    return cs.map((c) => {
      let nonBg = 0, sampled = 0;
      try {
        const ctx = c.getContext('2d');
        const w = c.width, h = c.height;
        const data = ctx.getImageData(0, 0, w, h).data;
        for (let i = 0; i < data.length; i += 4 * 37) {
          sampled++;
          const r = data[i], g = data[i+1], b = data[i+2];
          // 非近灰背景 / 非透明
          if (data[i+3] > 10 && (Math.abs(r-g) > 12 || Math.abs(g-b) > 12 || r < 200 || b < 200)) nonBg++;
        }
      } catch (err) { return { w: c.width, h: c.height, err: String(err) }; }
      return { w: c.width, h: c.height, nonBgRatio: nonBg / sampled };
    });
  })()`,
  returnByValue: true,
});

const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) writeFileSync(SHOT, Buffer.from(shot.result.data, 'base64'));

console.log('=== ERRORS ===');
console.log(errors.length ? errors.join('\n') : '(none)');
console.log('=== CONSOLE ===');
console.log(consoleLogs.length ? consoleLogs.slice(0, 20).join('\n') : '(none)');
console.log('=== CANVAS DIAG ===');
console.log(JSON.stringify(diag.result?.value, null, 2));
console.log('SHOT:', SHOT);

ws.close();
chrome.kill();
process.exit(0);
