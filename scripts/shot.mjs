// 无头浏览器冒烟 + 引导流程截图（使用系统 Chrome）。
// 用法：node scripts/shot.mjs [url]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = path.resolve(__dirname, '..', 'shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const URL = process.argv[2] ?? 'http://127.0.0.1:5174/';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const errors = [];
const browser = await chromium.launch({
  executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
  headless: true,
  args: ['--no-sandbox', '--force-color-profile=srgb', '--use-gl=angle', '--use-angle=d3d11'],
});
const page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, deviceScaleFactor: 1 });
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.stack || err.message}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shot(name) {
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
  console.log('shot', name);
}
async function click(sel, label) {
  try {
    await page.locator(sel).first().click({ timeout: 12000 });
    console.log('click ok:', label ?? sel);
  } catch (e) {
    errors.push(`click failed [${label ?? sel}]: ${e.message.split('\n')[0]}`);
    console.log('click FAIL:', label ?? sel, e.message.split('\n')[0]);
  }
}
async function waitAnalysis() {
  await page.waitForFunction(() => {
    const el = document.querySelector('#hud-status');
    return !!el && /分析完成/.test(el.textContent || '');
  }, { timeout: 20000 }).catch(() => errors.push('analysis ready timeout'));
  await sleep(1000);
}
async function waitLayerCount(n) {
  await page.waitForFunction((cnt) => {
    const el = document.querySelector('#hud-status');
    return !!el && new RegExp(`${cnt}\\s*层网面`).test(el.textContent || '');
  }, n, { timeout: 20000 }).catch(() => errors.push(`wait layer count ${n} timeout`));
  await sleep(800);
}

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(2800);
  await waitAnalysis();
  await shot('01-initial-fold');

  // 1) 翻 PH-03 方位对照
  await click('[data-act="banner-photo"]', 'banner-photo');
  await sleep(2000);
  await shot('02-photo03-azimuth');
  // 收起照片卡，回到总览操作
  await click('photo-inspector [data-act="pi-close"]', 'close-inspector');
  await sleep(900);

  // 2) Z2 南移 0.6m（保持同一照片方位再看）
  await click('[data-act="banner-shift"]', 'banner-shift');
  await waitAnalysis();
  await sleep(1000);
  await shot('03-z2-shifted-resolved');

  // 3) 右栏逐层加挂加密层
  await click('[data-act="layer-enable"][data-order="2"]', 'enable L2');
  await waitLayerCount(2);
  await click('[data-act="layer-enable"][data-order="3"]', 'enable L3');
  await waitLayerCount(3);
  const layersNow = await page.evaluate(() => window.__CW.rigStore.state.layers.map((l) => `${l.id}=${l.enabled ? 1 : 0}`).join(' '));
  console.log('layers state:', layersNow);
  // 回到透视总览看三层网
  await click('[data-act="view-persp"]', 'view-persp');
  await sleep(2000);
  await shot('04-three-layers-persp');

  // 4) 露缝热力图（俯视）
  await click('[data-act="show-heat"]', 'show-heat');
  await sleep(2400);
  await shot('05-heatmap-top');

  // 5) 布置图弹窗
  await click('.top-actions [data-act="open-plan"]', 'open-plan');
  await sleep(1500);
  const planCount = await page.locator('.plan-svg-wrap svg').count();
  const planVisible = await page.locator('#plan-backdrop:not(.hidden)').count();
  console.log('plan svg:', planCount, 'backdrop visible:', planVisible);
  if (planCount !== 1) errors.push('plan SVG not rendered');
  await shot('06-plan-sheet');
  await click('[data-act="export-svg"]', 'export-svg');
  await sleep(800);
  await click('[data-act="close-plan"]', 'close-plan');
  await sleep(500);

  // 6) 匹配报告弹窗（首次会补算事故工况）
  await click('.top-actions [data-act="open-report"]', 'open-report');
  await sleep(4500);
  const reportLen = await page.locator('#report-doc').innerText().catch(() => '');
  console.log('report text length:', reportLen.length);
  if (reportLen.length < 2000) errors.push('report content too short');
  await shot('07-report');
  await click('[data-act="close-report"]', 'close-report');
  await sleep(500);

  // 7) 最终透视
  await click('[data-act="view-persp"]', 'view-persp-final');
  await sleep(1800);
  await shot('08-final-perspective');

  // 交互自检：滑块改高度
  await page.locator('input[data-bind="heightM"]').first().evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, '3.2');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await waitAnalysis();
  await sleep(800);
  await shot('09-height-32');
} catch (e) {
  errors.push('[fatal] ' + (e.stack || e.message));
  await shot('99-error').catch(() => {});
} finally {
  console.log('\n--- errors (' + errors.length + ') ---');
  for (const e of errors.slice(0, 30)) console.log(e);
  fs.writeFileSync(path.join(SHOT_DIR, 'errors.log'), errors.join('\n'));
  await browser.close();
  process.exit(0);
}
