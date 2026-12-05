// 最终验收：关键截图、CSV 导出、点击放置新灯
import puppeteer from 'puppeteer-core';
import { readFileSync, existsSync } from 'node:fs';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1680, height: 950 }
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 5000));

// 1) 默认首屏
await page.screenshot({ path: 'shots/final-01-default.png' });

// 2) DOM 点击 L-01 行 → 右侧参数面板 + 3D gizmo
await page.evaluate(() => document.querySelectorAll('.lamp-row')[0]?.click());
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: 'shots/final-02-selected.png' });
const selCode = await page.evaluate(() => document.querySelector('.panel-right .lamp-code')?.textContent);
console.log('SELECTED:', selCode);

// 3) 整体分析页
const tabs = await page.$$('.seg button');
await tabs[1].click();
await new Promise((r) => setTimeout(r, 1600));
await page.screenshot({ path: 'shots/final-03-overall.png' });

// 4) 导出 CSV（顶栏主按钮）
const csvPath = 'shots/施工清单验收.csv';
try {
  const downloadPromise = new Promise((resolve) => page.once('download', resolve));
  await page.click('.topbar .btn-primary');
  const download = await downloadPromise;
  await download.saveAs(csvPath);
  await new Promise((r) => setTimeout(r, 500));
  const csv = readFileSync(csvPath, 'utf-8');
  console.log('CSV bytes:', csv.length, 'hasBOM:', csv.charCodeAt(0) === 0xfeff);
  console.log('CSV head:', csv.split('\r\n').slice(0, 4).join(' | ').slice(0, 400));
  console.log('CSV has L-12:', csv.includes('L-12'), 'has 采购汇总:', csv.includes('采购汇总'), 'has 设计校验:', csv.includes('设计校验摘要'));
} catch (e) {
  console.log('CSV EXPORT FAILED:', e.message);
  errors.push('csv: ' + e.message);
}

// 5) 回到编辑页，测试「点击放置」：点第一张目录卡的「点击放置」→ 点画布桥底
await tabs[0].click();
await new Promise((r) => setTimeout(r, 600));
const beforeCount = await page.evaluate(() => window.__bridgeScene.project.lamps.length);
await page.click('.cat-card .cat-actions .btn-primary');
await new Promise((r) => setTimeout(r, 500));
const banner = await page.evaluate(() => !!document.querySelector('.placement-banner'));
const canvasBox = await page.evaluate(() => {
  const c = document.querySelector('.gl-canvas');
  const r = c.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
const dropX = canvasBox.x + canvasBox.w * 0.5;
const dropY = canvasBox.y + canvasBox.h * 0.40;
const surface = await page.evaluate(({ x, y }) => window.__bridgeScene.pickSurfaceAt(x, y), { x: dropX, y: dropY });
console.log('PLACEMENT surface:', JSON.stringify(surface));
await page.mouse.click(dropX, dropY);
await new Promise((r) => setTimeout(r, 1200));
const afterCount = await page.evaluate(() => window.__bridgeScene.project.lamps.length);
const newCode = await page.evaluate(() => document.querySelector('.panel-right .lamp-code')?.textContent);
console.log('PLACE:', { banner, beforeCount, afterCount, newCode });
await page.screenshot({ path: 'shots/final-04-placed.png' });

console.log('ERRORS:', errors.length, errors.slice(0, 5));
await browser.close();
process.exit(errors.length ? 1 : 0);
