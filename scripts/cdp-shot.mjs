// CDP 场景验证脚本：启动无头 Chrome，执行场景动作，收集异常，截图并打印状态摘要。
// 用法: node scripts/cdp-shot.mjs <url> <out.png> <scenario>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const URL = process.argv[2] ?? 'http://127.0.0.1:4177/';
const SHOT = process.argv[3] ?? 'C:/Users/Administrator/AppData/Local/Temp/box-shots/scene.png';
const SCENARIO = process.argv[4] ?? 'default';
const PORT = 9344 + Math.floor(Math.random() * 200);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const USER_DIR = `C:/Users/Administrator/AppData/Local/Temp/box-shots/cdp-profile-${SCENARIO}`;

mkdirSync(dirname(SHOT), { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--force-device-scale-factor=1', `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*', `--user-data-dir=${USER_DIR}`,
  '--window-size=1680,1000', 'about:blank',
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
  if (r.result?.exceptionDetails) return { __error: r.result.exceptionDetails.text };
  return r.result?.result?.value;
};
const clickText = async (selector, text) =>
  evalJs(`(() => { const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>x.textContent.includes(${JSON.stringify(text)})); if(!b) return false; b.click(); return true; })()`);
const mouse = async (type, x, y, buttons = 0) =>
  send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseReleased' ? 'left' : 'left', buttons, clickCount: 1 });

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: URL });
await sleep(7000); // 等 Solid + Fabric + SVG 图像就绪

const errors = [];
const drain = () => {
  while (events.length) {
    const e = events.shift();
    if (e.method === 'Runtime.exceptionThrown') {
      const d = e.params.exceptionDetails;
      errors.push(`EXCEPTION: ${d.text} ${d.exception?.description ?? ''}`);
    } else if (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !e.params.entry.url.includes('favicon')) {
      errors.push(`LOG: ${e.params.entry.text}`);
    }
  }
};

if (SCENARIO === 'three') {
  console.log('click 3/4:', await clickText('.preview-card .segmented button', '3/4'));
  await sleep(1800);
} else if (SCENARIO === 'palette') {
  console.log('click palette:', await evalJs(`(() => { const b=document.querySelector('button[title="森绿墨韵"]'); if(!b) return false; b.click(); return true; })()`));
  await sleep(1800);
} else if (SCENARIO === 'apply-hint') {
  console.log('click apply-all:', await clickText('button', '一键修正全部'));
  await sleep(1500);
} else if (SCENARIO === 'fold') {
  console.log('click fold step3:', await evalJs(`document.querySelectorAll('.fold-step-wrap button')[2]?.click() ?? false`));
  await sleep(1200);
} else if (SCENARIO === 'follow') {
  console.log('click follow toggle:', await clickText('button.toggle-row', '跟随按键'));
  await sleep(1800);
} else if (SCENARIO === 'add-element') {
  console.log('add logo to top:', await evalJs(`(() => {
    const sel=[...document.querySelectorAll('.inspector select')].find(s=>s.options.length===6);
    if(!sel) return 'no-face-select';
    sel.value='top'; sel.dispatchEvent(new Event('change',{bubbles:true}));
    const tile=[...document.querySelectorAll('.add-tile')].find(b=>b.textContent.includes('品牌Logo'));
    tile.click(); return 'added';
  })()`));
  await sleep(1500);
} else if (SCENARIO === 'import-sample') {
  // URL 已带 #sample-dieline
  await sleep(2500);
} else if (SCENARIO === 'draw-window') {
  console.log('select window tool:', await clickText('[data-view="unfold"] .tool-btn', '开窗'));
  await sleep(600);
  const geo = await evalJs(`(() => {
    const c = document.querySelector('[data-view="unfold"] canvas.lower-canvas');
    const r = c.getBoundingClientRect();
    const ctrl = window.__studio.registry.unfold;
    const vt = ctrl.canvas.viewportTransform;
    const fr = ctrl.model.faces.find(f=>f.id==='front').rect;
    const S = 3;
    const p1 = { x: (fr.x+18)*S, y: (fr.y+24)*S };
    const p2 = { x: (fr.x+96)*S, y: (fr.y+128)*S };
    return { rx: r.left, ry: r.top, vt,
      x1: r.left + vt[4] + p1.x*vt[0], y1: r.top + vt[5] + p1.y*vt[3],
      x2: r.left + vt[4] + p2.x*vt[0], y2: r.top + vt[5] + p2.y*vt[3] };
  })()`);
  console.log('drag geo:', JSON.stringify(geo));
  if (geo && !geo.__error) {
    await mouse('mousePressed', geo.x1, geo.y1, 1);
    for (let i = 1; i <= 10; i++) {
      await mouse('mouseMoved', geo.x1 + (geo.x2 - geo.x1) * (i / 10), geo.y1 + (geo.y2 - geo.y1) * (i / 10), 1);
      await sleep(40);
    }
    await mouse('mouseReleased', geo.x2, geo.y2, 0);
    await sleep(1500);
  }
}

drain();
const summary = await evalJs(`(() => {
  const s = window.__studio.state;
  return {
    tool: s.tool,
    window: s.window,
    product: { type: s.product.type, lx: s.product.lx, ly: s.product.ly, w: s.product.w, h: s.product.h },
    palette: s.paletteId,
    dielineImported: !!s.dieline,
    importName: s.importName,
    foldStep: s.foldStep,
    selection: s.selection,
    elementCount: s.elements.length,
    hints: (window.__studio ? null : null),
  };
})()`);
const hintCount = await evalJs(`(window.__studio ? (() => { const m = window.__studio; return null; })() : null)`);
void hintCount;

const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) writeFileSync(SHOT, Buffer.from(shot.result.data, 'base64'));
drain();
console.log('ERRORS:', errors.length ? '\n' + errors.join('\n') : '(none)');
console.log('STATE:', JSON.stringify(summary, null, 1));
console.log('SHOT:', SHOT);
ws.close();
chrome.kill();
process.exit(0);
