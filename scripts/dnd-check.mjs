// 验证目录卡片 → 画布的原生 HTML5 拖放链路：node scripts/dnd-check.mjs
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  defaultViewport: { width: 1600, height: 900 },
  args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__app && window.__controller, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 2000));
await page.evaluate(() => localStorage.removeItem('pool-nozzle-layout-v1'));
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__app && window.__controller, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 2000));

const result = await page.evaluate(() => {
  const app = window.__app;
  const before = app.state.nozzles.length;
  const card = document.querySelector('.cat-card');
  const cardName = card.querySelector('.cat-name')?.textContent;
  const dt = new DataTransfer();
  card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
  const mime = dt.getData('application/x-nozzle-model') || dt.getData('text/plain');

  const wrap = document.querySelector('.canvas-wrap');
  const r = wrap.getBoundingClientRect();
  // 选一个能命中池底的客户坐标
  let cx = r.left + r.width / 2;
  let cy = r.top + r.height * 0.6;
  let floor = window.__controller.pickFloorClient(cx, cy);
  for (const [fx, fy] of [[0.5, 0.55], [0.5, 0.7], [0.4, 0.6], [0.6, 0.6], [0.5, 0.45]]) {
    cx = r.left + r.width * fx;
    cy = r.top + r.height * fy;
    floor = window.__controller.pickFloorClient(cx, cy);
    if (floor) break;
  }
  wrap.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: cx, clientY: cy }));
  wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: cx, clientY: cy }));

  const after = app.state.nozzles.length;
  const added = app.state.nozzles[app.state.nozzles.length - 1];
  return {
    before, after, mime, cardName, floor,
    addedCode: added?.code, addedModel: added?.modelId, addedZone: added?.zoneId,
    addedX: added?.x, addedZ: added?.z,
    selected: app.state.primaryId === added?.id,
  };
});

console.log(JSON.stringify(result, null, 2));
const ok = result.before === 13 && result.after === 14 && result.mime === 'Q-25' &&
  result.addedModel === 'Q-25' && result.addedZone === 'Z2' && result.selected && !!result.floor && errors.length === 0;
console.log(ok ? 'DND CHECK PASS' : 'DND CHECK FAIL');
if (errors.length) console.log('pageerrors:', errors);
await page.screenshot({ path: new URL('./shots/14-dnd-added.png', import.meta.url).pathname.replace(/^\//, '') });
await browser.close();
process.exit(ok ? 0 : 1);
