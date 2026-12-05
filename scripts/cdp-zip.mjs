// 在页面内调用导出管线构建 ZIP，回传 base64 落盘并打印条目。
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const URL = process.argv[2] ?? 'http://127.0.0.1:4176/';
const OUT = 'C:/Users/Administrator/AppData/Local/Temp/box-shots/box-dieline-proof.zip';
const PORT = 9377;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const USER_DIR = 'C:/Users/Administrator/AppData/Local/Temp/box-shots/cdp-profile-zip';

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
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
const send = (method, params = {}) => new Promise((resolve) => {
  const myId = ++id;
  pending.set(myId, resolve);
  ws.send(JSON.stringify({ id: myId, method, params }));
});

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: URL });
await sleep(7000);

const r = await send('Runtime.evaluate', {
  expression: `window.__studio.buildProofZipB64()`,
  awaitPromise: true,
  returnByValue: true,
});
if (r.result?.exceptionDetails) {
  console.log('EVAL ERROR:', JSON.stringify(r.result.exceptionDetails, null, 2));
  chrome.kill();
  process.exit(1);
}
const data = r.result.result.value;
console.log('zip blob size:', data.size, 'entries:', data.entries.length);
console.log(data.entries.join('\n'));
writeFileSync(OUT, Buffer.from(data.b64, 'base64'));
console.log('WROTE:', OUT);
ws.close();
chrome.kill();
process.exit(0);
