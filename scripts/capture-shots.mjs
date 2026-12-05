/** 视觉 QA 截图脚本:生成关键页面截图到 server/data/shots/ 供人工检查 */
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:47831';
const OUT = 'server/data/shots';
mkdirSync(OUT, { recursive: true });
const exe = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => existsSync(p));

const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 1680, height: 1000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function clickText(sel, text) {
  await page.evaluate(([s, t]) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t))?.click(), [sel, text]);
  await sleep(300);
}

try {
  await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
  await page.click('.login-card .el-button--primary');
  await page.waitForSelector('.pg-row', { timeout: 20000 });
  await sleep(1000);
  await page.screenshot({ path: `${OUT}/01-workbench.png` });

  // 制造一个暂存编辑
  const c = await page.$('.pg-cell[data-ri="0"][data-ci="5"]');
  const b = await c.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { clickCount: 2 });
  await page.waitForSelector('.cell-editor');
  await page.keyboard.type('9');
  await page.keyboard.press('Enter');
  await sleep(400);

  // 粘贴一列含错误的值
  await page.click('.pg-cell[data-ri="3"][data-ci="5"]');
  await sleep(150);
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '12\n99\nabc\n10.5\n');
    window.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  });
  await sleep(800);
  await page.screenshot({ path: `${OUT}/02-paste-dialog.png` });
  await clickText('.el-dialog__footer button', '知道了');
  await sleep(400);
  // 滚动到顶部并把一个框选浮条也截进去
  await page.$eval('.pg-viewport', (el) => (el.scrollTop = 0));
  await sleep(400);
  await page.screenshot({ path: `${OUT}/03-staged-red.png` });

  // 提交记录
  await clickText('.app-nav .nav-item', '我的提交记录');
  await sleep(1200);
  await page.screenshot({ path: `${OUT}/04-records.png` });
  await page.click('.el-table__row:first-child');
  await sleep(900);
  await page.screenshot({ path: `${OUT}/05-record-detail.png` });
  await page.keyboard.press('Escape');
  await sleep(500);

  // 退出 -> 主编
  await page.click('.app-user button.el-button');
  await sleep(500);
  await page.waitForSelector('.el-message-box');
  await (await page.$('.el-message-box__btns .el-button--primary')).click();
  await page.waitForSelector('.el-message-box', { state: 'detached' }).catch(() => {});
  await sleep(600);
  await clickText('.da-btn', '沈主编');
  await page.click('.login-card .el-button--primary');
  await page.waitForSelector('.stat-cards', { timeout: 15000 });
  await sleep(1200);
  await page.screenshot({ path: `${OUT}/06-dashboard.png`, fullPage: false });

  console.log('截图完成 ->', OUT);
} catch (e) {
  console.error('截图脚本异常:', e.message);
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
