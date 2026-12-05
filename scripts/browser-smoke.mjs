// 浏览器冒烟测试：playwright-core 驱动系统 Chrome，验证加载/渲染/交互/导出无运行时错误
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shotDir = join(root, 'scripts', 'shots');
mkdirSync(shotDir, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const errors = [];
const consoleErrors = [];

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.stack));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

const results = [];
const check = (name, cond, extra = '') => { results.push({ name, ok: !!cond, extra }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`); };

await page.goto('http://127.0.0.1:5180/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

// 1. 基础渲染
const canvasCount = await page.locator('.canvas-wrap canvas').count();
check('Konva canvas 已挂载', canvasCount >= 3, `canvas=${canvasCount}`);
await page.screenshot({ path: join(shotDir, '01-initial.png') });

const segCount = await page.locator('.seg-item').count();
check('侧栏 5 个桩号段', segCount === 5, `seg=${segCount}`);
const violCount = await page.locator('.viol-item').count();
check('合规清单列出预置超限', violCount >= 4, `viol=${violCount}`);
const layerRows = await page.locator('.layer-row').count();
check('3 个图层行', layerRows === 3, `rows=${layerRows}`);

const runtime = await page.evaluate(() => {
  const r = window.__ramp;
  if (!r) return null;
  const p = r.getProject();
  return {
    layers: r.stage.children.length,
    totalNodes: r.stage.children.reduce((n, l) => n + l.children.length, 0),
    lanes: p.laneMarks.length, hatches: p.hatchAreas.length, arrows: p.arrows.length,
    selected: r.getUi().selectedIds.length, tool: r.getUi().tool
  };
});
check('运行时桥接可读', !!runtime, JSON.stringify(runtime));
check('Konva 图层节点已构建', runtime && runtime.totalNodes > 40, `nodes=${runtime?.totalNodes}`);

// 2. 点击违规项 → 定位
await page.locator('.viol-item').first().click();
await page.waitForTimeout(700);
await page.screenshot({ path: join(shotDir, '02-violation-locate.png') });
const selAfterViol = await page.evaluate(() => window.__ramp.getUi().selectedIds.length);
check('点击违规项选中对应标线', selAfterViol === 1, `sel=${selAfterViol}`);

// 3. 图层锁定箭头层
const arrowRow = page.locator('.layer-row').nth(2);
await arrowRow.locator('.icon-btn').nth(1).click(); // lock button
await page.waitForTimeout(200);
const locked = await arrowRow.locator('.icon-btn').nth(1).getAttribute('class');
check('箭头层锁定按钮状态切换', /locked/.test(locked), locked);
await arrowRow.locator('.icon-btn').nth(1).click(); // unlock back

// 4. 插入箭头工具 + 画布点击
await page.getByRole('button', { name: /插箭头/ }).click();
await page.waitForTimeout(200);
const toolArrow = await page.evaluate(() => window.__ramp.getUi().tool);
check('切换到插箭头工具', toolArrow === 'arrow-add', toolArrow);
await page.mouse.click(560, 460);
await page.waitForTimeout(300);
const arrowsAfter = await page.evaluate(() => window.__ramp.getProject().arrows.length);
check('画布点击新增箭头 (6→7)', arrowsAfter === 7, `arrows=${arrowsAfter}`);
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
const toolBack = await page.evaluate(() => window.__ramp.getUi().tool);
check('Esc 回到选择工具', toolBack === 'select', toolBack);
await page.screenshot({ path: join(shotDir, '03-arrow-added.png') });

// 5. 绘制导流区
await page.getByRole('button', { name: /画导流区/ }).click();
await page.waitForTimeout(200);
const pts = [[420, 300], [760, 320], [800, 560], [460, 580]];
for (const [x, y] of pts) { await page.mouse.click(x, y); await page.waitForTimeout(60); }
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
const hatchesAfter = await page.evaluate(() => window.__ramp.getProject().hatchAreas.length);
check('回车完成导流区 (3→4)', hatchesAfter === 4, `hatches=${hatchesAfter}`);
await page.screenshot({ path: join(shotDir, '04-hatch-created.png') });

// 6. 框选拖拽
await page.mouse.move(350, 300);
await page.mouse.down();
await page.mouse.move(900, 640, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
const boxSel = await page.evaluate(() => window.__ramp.getUi().selectedIds.length);
check('框选产生选择集', boxSel > 0, `selected=${boxSel}`);
await page.screenshot({ path: join(shotDir, '05-box-select.png') });

// 7. 侧栏属性编辑：改选中线宽（若选中含车道线则验证联动）
await page.locator('.card').filter({ hasText: '选中属性' }).locator('input[type=number]').first().fill('0.22');
await page.locator('.card').filter({ hasText: '选中属性' }).locator('input[type=number]').first().dispatchEvent('input');
await page.waitForTimeout(200);

// 8. 导出 SVG（下载事件）
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 8000 }),
  page.getByRole('button', { name: /导出标线布置图 SVG/ }).click()
]);
check('SVG 导出触发下载', !!download.suggestedFilename().endsWith('.svg'), download.suggestedFilename());
const dlPath = join(shotDir, 'exported-layout.svg');
await download.saveAs(dlPath);
const { readFile } = await import('node:fs/promises');
const svgHead = await readFile(dlPath, 'utf8');
check('导出 SVG 内容完整', svgHead.includes('立交匝道标线布置图') && svgHead.length > 50000, `${(svgHead.length / 1024).toFixed(0)}KB`);

// 9. 导入控制点 JSON
const samplePath = join(root, 'public', 'sample-control-points.json');
await page.locator('input[type=file]').first().setInputFiles(samplePath);
await page.waitForTimeout(800);
const importedName = await page.locator('.card').first().locator('input[type=text]').first().inputValue();
check('导入控制点工程', importedName === '控制点示例匝道', importedName);
const impSegs = await page.locator('.seg-item').count();
check('导入后分段列表刷新', impSegs === 5, `segs=${impSegs}`);
await page.screenshot({ path: join(shotDir, '06-imported.png') });

// 10. 回到示例并测试 PNG 导出
await page.getByRole('button', { name: /载入示例匝道/ }).click();
await page.waitForTimeout(900);
const [pngDl] = await Promise.all([
  page.waitForEvent('download', { timeout: 8000 }),
  page.getByRole('button', { name: /PNG/ }).click()
]);
check('PNG 导出触发下载', pngDl.suggestedFilename().endsWith('.png'), pngDl.suggestedFilename());

await page.waitForTimeout(300);
check('无未捕获页面错误', errors.length === 0, errors.slice(0, 3).join(' || '));
check('无 console error（Konva/React 警告除外需人工看）', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' || '));

await browser.close();
console.log('\n==== 冒烟结果 ====');
const failed = results.filter((r) => !r.ok);
console.log(`共 ${results.length} 项，失败 ${failed.length} 项`);
if (failed.length) process.exit(1);
