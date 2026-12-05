// 验证导出打样 ZIP：配置下载目录，点击顶栏「导出打样包」，等待并列出下载文件。
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, statSync } from 'node:fs';

const URL = 'http://127.0.0.1:4176/';
const DL = 'C:/Users/Administrator/AppData/Local/Temp/box-shots/downloads';
const PORT = 9366;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const USER_DIR = 'C:/Users/Administrator/AppData/Local/Temp/box-shots/cdp-profile-export';
mkdirSync(DL, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  `--user-data-dir=${USER_DIR}`, '--window-size=1680,1000', 'about:blank',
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
  throw new Error('CDP not ready');
}

const ws = new WebSocket(await getWsUrl());
await new Promise((r, e) => { ws.onopen = r; ws.onerror = e; });
let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method) events.push(msg);
};
const send = (method, params = {}) => new Promise((resolve) => {
  const myId = ++id;
  pending.set(myId, resolve);
  ws.send(JSON.stringify({ id: myId, method, params }));
});
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.text + ' ' + (r.result.exceptionDetails.exception?.description ?? '') };
  return r.result?.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
// 允许下载到指定目录
const db = await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
console.log('setDownloadBehavior:', JSON.stringify(db.result ?? db.error));
await send('Page.navigate', { url: URL });
await sleep(7000);

const clicked = await evalJs(`(() => { const b=[...document.querySelectorAll('header.topbar button')].find(x=>x.textContent.includes('导出打样包')); if(!b) return 'not found'; b.click(); return 'clicked'; })()`);
console.log('export click:', clicked);

// 等待 ZIP 落盘（含两张 PNG 光栅化，给足时间）
let files = [];
for (let i = 0; i < 30; i++) {
  await sleep(1000);
  files = readdirSync(DL).filter((f) => !f.endsWith('.crdownload'));
  if (files.some((f) => f.endsWith('.zip'))) {
    await sleep(1500); // 等写入完成
    break;
  }
}
const errors = [];
while (events.length) {
  const e = events.shift();
  if (e.method === 'Runtime.exceptionThrown') errors.push(e.params.exceptionDetails.text);
}
console.log('ERRORS:', errors.length ? errors.join('\n') : '(none)');
console.log('DOWNLOAD DIR:', DL);
for (const f of readdirSync(DL)) {
  const st = statSync(`${DL}/${f}`);
  console.log(`  ${f}  ${(st.size / 1024).toFixed(1)} KB`);
}
ws.close();
chrome.kill();
process.exit(0);
