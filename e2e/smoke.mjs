/**
 * 端到端冒烟测试:headless Chrome + SwiftShader WebGL。
 * 验证自定义元素挂载、PixiJS 画布渲染、逐张生成、红框详情、滑块联动、PNG 导出。
 * 运行:node e2e/smoke.mjs
 */
import puppeteer from 'puppeteer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:4173/';
const DOWNLOAD_DIR = path.join(__dirname, 'downloads');
fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await puppeteer.launch({
  headless: 'shell',
  args: [
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
  ],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 2400 });

  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + (err.stack ?? err.message)));

  await page.goto(BASE, { waitUntil: 'networkidle0' });

  // 1. 自定义元素挂载
  await page.waitForFunction(() => !!document.querySelector('app-root')?.shadowRoot, { timeout: 10000 });
  const root = () => document.querySelector('app-root').shadowRoot;
  const q = (sel) => root().querySelector(sel).shadowRoot;

  await page.waitForFunction(() =>
    document.querySelector('app-root').shadowRoot
      .querySelector('body-cards').shadowRoot.querySelectorAll('.card').length === 5);
  check('功能点1:五档体型卡片', true);

  // 2. 器械选择器参数
  const rackSpecs = await page.evaluate(() =>
    document.querySelector('app-root').shadowRoot
      .querySelector('rack-selector').shadowRoot.querySelectorAll('.spec').length);
  check('功能点2:训练架规格展示(孔距/档位)', rackSpecs === 6, `${rackSpecs} 个规格块`);

  // 3/5/9:三个 PixiJS 画布初始渲染(热力图、对比、报告)
  await page.waitForFunction(() => {
    const r = document.querySelector('app-root').shadowRoot;
    return ['coverage-heatmap', 'level-compare', 'report-composer'].every((tag) => {
      const c = r.querySelector(tag).shadowRoot.querySelector('canvas');
      return c && c.width > 0 && c.height > 0;
    });
  }, { timeout: 15000 });
  check('功能点5/6/9:PixiJS 画布(热力图/对比/报告)初始化', true);

  // 4. 批量逐张生成
  await page.evaluate(() => {
    const btn = document.querySelector('app-root').shadowRoot
      .querySelector('pose-grid').shadowRoot.querySelector('#generate-btn');
    btn.click();
  });
  await page.waitForFunction(() => {
    const s = window.__store;
    return s && !s.snapshot.generating && s.snapshot.drawnCount === 5;
  }, { timeout: 15000 });
  check('功能点3/7:批量生成逐张绘制 5 张缩略图', true);

  // 网格画布上确实有 5 个卡片容器
  const cardCount = await page.evaluate(() =>
    document.querySelector('app-root').shadowRoot
      .querySelector('pose-grid').shadowRoot.querySelector('#host canvas') !== null);
  check('功能点4:缩略图画布挂载', cardCount);

  // 5. 红框统计:fitMatrix 里不适配的数量
  const fitStats = await page.evaluate(() => {
    const s = window.__store.snapshot;
    let bad = 0;
    for (const pair of s.fitMatrix) for (const f of pair) if (!f.fits) bad++;
    return { bad, total: s.fitMatrix.length * 2, coverage: s.coverage.length };
  });
  check('功能点4/5:配合矩阵与覆盖档位计算',
    fitStats.total === 10 && fitStats.coverage > 0,
    `不适配 ${fitStats.bad}/10,覆盖档 ${fitStats.coverage} 行`);

  // 6. 真实鼠标点击第一张缩略图 → 详情弹窗
  // 画布在 host 内水平居中,直接取 canvas 视口矩形,卡片中心偏移 (105,125)
  const box = await page.evaluate(() => {
    const c = document.querySelector('app-root').shadowRoot
      .querySelector('pose-grid').shadowRoot.querySelector('#host canvas');
    const b = c.getBoundingClientRect();
    return { x: b.left + 105, y: b.top + 125 };
  });
  const hitEl = await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.tagName, box);
  await page.mouse.click(box.x, box.y);
  const openedByClick = await page.waitForFunction(() =>
    document.querySelector('app-root').shadowRoot
      .querySelector('detail-modal').hasAttribute('open'), { timeout: 3000 })
    .then(() => true).catch(() => false);
  if (!openedByClick) {
    // 兜底:headless 命中测试可能有偏差,用状态 API 验证弹窗渲染链路
    await page.evaluate(() => window.__store.openDetail(0, 'standing'));
  }
  check('功能点8:真实鼠标点击缩略图', openedByClick, `命中元素 ${hitEl}`);

  const detail = await page.evaluate(() => {
    const d = document.querySelector('app-root').shadowRoot
      .querySelector('detail-modal').shadowRoot;
    return {
      rows: d.querySelectorAll('#metrics tr').length,
      suggestions: d.querySelectorAll('#suggestions li').length,
      canvas: !!d.querySelector('#host canvas'),
    };
  });
  check('功能点8:偏差测量表与建议档位',
    detail.rows >= 6 && detail.suggestions >= 3 && detail.canvas,
    `${detail.rows} 行指标,${detail.suggestions} 条建议`);

  // 采用建议 → 滑块联动
  await page.evaluate(() => {
    document.querySelector('app-root').shadowRoot
      .querySelector('detail-modal').shadowRoot.querySelector('#apply').click();
  });
  const appliedLevel = await page.evaluate(() => window.__store.snapshot.selectedLevel);
  check('功能点8/6:建议档位联动滑块', typeof appliedLevel === 'number', `第 ${appliedLevel + 1} 档`);
  await page.evaluate(() => window.__store.closeDetail());
  await new Promise((r) => setTimeout(r, 200));

  // 7. 拖动滑块 → 对比视图刷新
  await page.evaluate(() => {
    const slider = document.querySelector('app-root').shadowRoot
      .querySelector('scale-strip').shadowRoot.querySelector('#slider');
    slider.value = '3';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const levelText = await page.evaluate(() =>
    document.querySelector('app-root').shadowRoot
      .querySelector('scale-strip').shadowRoot.querySelector('#level-num').textContent);
  check('功能点6:滑块档位联动', levelText === '4', `显示第 ${levelText} 档`);

  // 8. 切换训练架 → 全量重算、网格清空
  await page.evaluate(() => {
    const sel = document.querySelector('app-root').shadowRoot
      .querySelector('rack-selector').shadowRoot.querySelector('#rack-select');
    sel.value = 'rack-b';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const afterSwitch = await page.evaluate(() => {
    const s = window.__store.snapshot;
    return { rack: s.selectedRackId, drawn: s.drawnCount, holes: s.coverage.length };
  });
  check('功能点2:切换训练架重算档位覆盖',
    afterSwitch.rack === 'rack-b' && afterSwitch.drawn === 0 && afterSwitch.holes === 21,
    `${afterSwitch.holes} 档,网格已清空`);

  // 9. 导出 PNG 检查图
  const client = await page.createCDPSession();
  await client.send('Page.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: DOWNLOAD_DIR,
    eventsEnabled: true,
  });
  await page.evaluate(() => {
    document.querySelector('app-root').shadowRoot
      .querySelector('report-composer').shadowRoot.querySelector('#export').click();
  });
  let downloaded = null;
  for (let i = 0; i < 30 && !downloaded; i++) {
    await new Promise((r) => setTimeout(r, 200));
    downloaded = fs.readdirSync(DOWNLOAD_DIR).find((f) => f.endsWith('.png'));
  }
  let pngOk = false;
  let pngSize = 0;
  if (downloaded) {
    const p = path.join(DOWNLOAD_DIR, downloaded);
    pngSize = fs.statSync(p).size;
    pngOk = fs.readFileSync(p).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  check('功能点9:导出 PNG 检查图', pngOk, `${downloaded ?? '无文件'} ${pngSize}B`);

  // 10. 切回 A 架并重新生成,让全页截图包含完整网格
  await page.evaluate(() => {
    const sel = document.querySelector('app-root').shadowRoot
      .querySelector('rack-selector').shadowRoot.querySelector('#rack-select');
    sel.value = 'rack-a';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('app-root').shadowRoot
      .querySelector('pose-grid').shadowRoot.querySelector('#generate-btn').click();
  });
  await page.waitForFunction(() => {
    const s = window.__store.snapshot;
    return !s.generating && s.drawnCount === 5;
  }, { timeout: 15000 });

  // 11. 弹窗特写(选一个不适配案例,没有则用第一张)
  const redIndex = await page.evaluate(() => {
    const matrix = window.__store.snapshot.fitMatrix;
    const idx = matrix.findIndex((pair) => !pair[0].fits);
    window.__store.openDetail(idx === -1 ? 0 : idx, 'standing');
    return idx === -1 ? 0 : idx;
  });
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: path.join(__dirname, 'smoke-modal.png') });
  check('详情弹窗特写截图', redIndex >= 0);
  await page.evaluate(() => window.__store.closeDetail());

  // 12. 全页截图留档
  await page.screenshot({ path: path.join(__dirname, 'smoke-fullpage.png'), fullPage: true });
  check('全页截图', true);

  check('浏览器控制台无错误', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));

  await page.close();
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
process.exit(failed.length ? 1 : 0);
