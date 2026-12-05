// 浏览器冒烟 + 交互截图验证（puppeteer-core + 本机 Chrome）
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const SHOT_DIR = new URL('../shots/', import.meta.url).pathname.replace(/^\//, '');
mkdirSync('shots', { recursive: true });

const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => {
  try { return true; } catch { return false; }
});

const errors = [];
const consoleMsgs = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage'
  ],
  defaultViewport: { width: 1680, height: 950 }
});

const page = await browser.newPage();
page.on('console', (msg) => {
  const text = `[${msg.type()}] ${msg.text()}`;
  consoleMsgs.push(text);
  if (msg.type() === 'error') errors.push(text);
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.stack || err.message}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0', timeout: 60000 });
await sleep(4500);

// 基础运行态
const base = await page.evaluate(() => {
  const canvas = document.querySelector('.gl-canvas');
  const gl = canvas ? (canvas.getContext('webgl2') || canvas.getContext('webgl')) : null;
  const scene = window.__bridgeScene;
  const labels = scene ? scene.projectLabels() : [];
  const status = document.querySelector('.statusbar')?.textContent?.replace(/\s+/g, ' ').trim();
  const lampRows = document.querySelectorAll('.lamp-row').length;
  return {
    hasCanvas: !!canvas,
    canvasSize: canvas ? `${canvas.width}x${canvas.height}` : null,
    glRenderer: gl ? (gl.getParameter(gl.RENDERER) || 'unknown') : 'no-gl',
    labelCount: labels.length,
    labels: labels.slice(0, 12).map((l) => ({ code: l.code, x: Math.round(l.x), y: Math.round(l.y), visible: l.visible })),
    status,
    lampRows
  };
});
console.log('BASE:', JSON.stringify(base, null, 1));

await page.screenshot({ path: 'shots/01-initial.png' });

// 选中 L-01（通过左侧清单行；先真实点击，再用 DOM click 兜底诊断）
const rows = await page.$$('.lamp-row');
if (rows[0]) {
  await rows[0].click();
  await sleep(700);
}
let selState = await page.evaluate(() => ({
  selectedRows: document.querySelectorAll('.lamp-row.selected').length,
  rightCode: document.querySelector('.panel-right .lamp-code')?.textContent || null,
  sliders: document.querySelectorAll('.panel-right input[type=range]').length
}));
console.log('After real row click:', JSON.stringify(selState));
if (selState.rightCode !== 'L-01') {
  await page.evaluate(() => document.querySelectorAll('.lamp-row')[0]?.click());
  await sleep(700);
  selState = await page.evaluate(() => ({
    selectedRows: document.querySelectorAll('.lamp-row.selected').length,
    rightCode: document.querySelector('.panel-right .lamp-code')?.textContent || null,
    sliders: document.querySelectorAll('.panel-right input[type=range]').length
  }));
  console.log('After DOM row click:', JSON.stringify(selState));
}
const inspector = await page.evaluate(() => {
  const panel = document.querySelector('.panel-right');
  const sliders = document.querySelectorAll('.panel-right input[type=range]').length;
  const chart = document.querySelector('.curve-svg') ? true : false;
  const code = document.querySelector('.panel-right .lamp-code')?.textContent;
  return { panelText: panel?.textContent?.slice(0, 220), sliders, chart, code };
});
console.log('INSPECTOR:', JSON.stringify(inspector, null, 1));
await page.screenshot({ path: 'shots/02-selected.png' });

// 改 L-01 功率滑杆到 90W（直接设值并派发 input）
await page.evaluate(() => {
  const ranges = document.querySelectorAll('.panel-right input[type=range]');
  const power = ranges[0];
  power.value = '90';
  power.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(1200);
const afterPower = await page.evaluate(() => document.querySelector('.panel-right .stat-box .v')?.textContent);
console.log('AFTER POWER 90, first stat v:', afterPower);
await page.screenshot({ path: 'shots/03-param-change.png' });

// 切到整体分析页
const tabs = await page.$$('.seg button');
await tabs[1].click();
await sleep(1400);
const overall = await page.evaluate(() => {
  const kpis = [...document.querySelectorAll('.kpi')].map((k) => k.textContent.replace(/\s+/g, ' ').trim().slice(0, 80));
  const hotspots = document.querySelectorAll('.hotspot-row').length;
  const tableRows = document.querySelectorAll('.analysis-table tbody tr').length;
  const compliance = [...document.querySelectorAll('.compliance-item .ci-t')].map((e) => e.textContent);
  return { kpis, hotspots, tableRows, compliance };
});
console.log('OVERALL:', JSON.stringify(overall, null, 1));
await page.screenshot({ path: 'shots/04-overall.png' });

// 点击第一个眩光热点「定位」
const locateBtns = await page.$$('.hotspot-row .btn');
if (locateBtns[0]) {
  await locateBtns[0].click();
  await sleep(1200);
}
await page.screenshot({ path: 'shots/05-focus-hotspot.png' });

// 俯视相机（会自动桥体透视）
const camBtns = await page.$$('.tool-btn');
// 相机组是前 3 个 tool-btn
await camBtns[1].click();
await sleep(1600);
await page.screenshot({ path: 'shots/06-top.png' });

// 回到透视 + 编辑页，尝试在画布上点击 L-11 标签投影位置选中
await camBtns[0].click();
await sleep(1000);
await tabs[0].click();
await sleep(800);
const l11 = await page.evaluate(() => {
  const labels = window.__bridgeScene.projectLabels();
  return labels.find((l) => l.code === 'L-11') || null;
});
console.log('L-11 screen pos:', JSON.stringify(l11));
if (l11 && l11.visible) {
  const rect = await page.evaluate(() => {
    const c = document.querySelector('.gl-canvas');
    const r = c.getBoundingClientRect();
    return { left: r.left, top: r.top };
  });
  const cx = rect.left + l11.x;
  const cy = rect.top + l11.y;
  await page.mouse.click(cx, cy);
  await sleep(800);
  const sel = await page.evaluate(() => document.querySelector('.panel-right .lamp-code')?.textContent);
  console.log('Canvas click selected:', sel);
  await page.screenshot({ path: 'shots/07-canvas-select.png' });

  // 拖拽移动：在灯位按下，向右下拖 70px
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(cx + i * 9, cy + i * 6, { steps: 2 });
    await sleep(40);
  }
  await page.mouse.up();
  await sleep(1000);
  const posAfter = await page.evaluate(() => {
    const inputs = document.querySelectorAll('.panel-right input.num-input');
    return [...inputs].map((i) => i.value);
  });
  console.log('After drag, X/Z inputs:', JSON.stringify(posAfter));
  await page.screenshot({ path: 'shots/08-after-drag.png' });
}

// 拖放创建测试：模拟从目录卡片拖到画布中心偏桥底区域（用 dispatch 无法走原生 DnD 数据？puppeteer 支持 drag）
try {
  const card = await page.$('.cat-card');
  const canvas = await page.$('.gl-canvas');
  if (card && canvas) {
    const cb = await card.boundingBox();
    const vb = await canvas.boundingBox();
    // 直接调用引擎拾取验证 drop 路径所需坐标
    const dropResult = await page.evaluate(({ x, y }) => {
      const hit = window.__bridgeScene.pickSurfaceAt(x, y);
      return hit ? { mount: hit.mount, label: hit.mountLabel, x: +hit.x.toFixed(2), y: +hit.y.toFixed(2), z: +hit.z.toFixed(2) } : null;
    }, { x: vb.x + vb.width * 0.5, y: vb.y + vb.height * 0.42 });
    console.log('Surface pick at center-upper:', JSON.stringify(dropResult));
    await page.screenshot({ path: 'shots/09-final.png' });
  }
} catch (e) {
  console.log('drop probe failed:', e.message);
}

console.log('\n=== CONSOLE ERRORS (' + errors.length + ') ===');
for (const e of errors.slice(0, 30)) console.log(e.slice(0, 500));
const hardErrors = errors.filter((e) => !/favicon|SwiftShader|GL Driver|GPU|WebGL|swiftshader|ANGLE|fallback/i.test(e));
console.log('\nHARD ERRORS:', hardErrors.length);
for (const e of hardErrors.slice(0, 20)) console.log('*', e.slice(0, 600));

await browser.close();
process.exit(hardErrors.length ? 1 : 0);
