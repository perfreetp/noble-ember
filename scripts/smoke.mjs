// 端到端冒烟测试（复用系统 Chrome + SwiftShader）：node scripts/smoke.mjs
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = join(__dirname, 'shots');
mkdirSync(SHOT_DIR, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'http://127.0.0.1:5173/';
const STORAGE_KEY = 'pool-nozzle-layout-v1';

const results = [];
function check(name, cond, extra = '') {
  results.push({ name, ok: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  :: ${extra}` : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
  args: [
    '--no-sandbox',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
  ],
});

const page = await browser.newPage();
const consoleErrors = [];
const pageErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 500));
});
page.on('pageerror', (err) => pageErrors.push(err.message?.slice(0, 800) ?? String(err)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => {
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`) });
  console.log(`  screenshot -> shots/${name}.png`);
};
const handle = (id, kind) => page.evaluate(([id, kind]) => window.__controller.handleScreen(id, kind), [id, kind]);
const stateOf = (fn) => page.evaluate((fnSrc) => {
  // eslint-disable-next-line no-new-func
  return new Function(`const s = window.__app.state; return (${fnSrc})(s);`)();
}, fn.toString());

async function dragMouse(x0, y0, x1, y1, steps = 12) {
  await page.mouse.move(x0, y0);
  await sleep(80);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps });
  await sleep(80);
  await page.mouse.up();
  await sleep(180);
}

try {
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => window.__app && window.__controller, { timeout: 30000 });
  // 确保从内置示例开始（无头临时 profile 通常无缓存，这里再兜底）
  await page.evaluate((k) => localStorage.removeItem(k), STORAGE_KEY);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__app && window.__controller, { timeout: 30000 });
  await sleep(2500);
  await shot('01-initial');

  const boot = await page.evaluate(() => ({
    nozzleCount: window.__app.state.nozzles.length,
    zoneCount: window.__app.state.pool.zones.length,
    activeZone: window.__app.state.activeZoneId,
    renderW: window.__controller.engine.getRenderWidth(),
    renderH: window.__controller.engine.getRenderHeight(),
    viewCount: window.__controller.views.size,
  }));
  check('初始加载 13 支示例喷头 / 4 分区', boot.nozzleCount === 13 && boot.zoneCount === 4, JSON.stringify(boot));
  check('Babylon 渲染尺寸正常', boot.renderW > 100 && boot.renderH > 100);
  check('13 个喷头视图已创建', boot.viewCount === 13, `views=${boot.viewCount}`);

  // ---- 干涉检查（默认 Z2 分区，只显示 Z2 相关冲突标记） ----
  await page.click('.switch-row');
  await sleep(900);
  const conflictState = await page.evaluate(() => ({
    enabled: window.__app.state.interferenceEnabled,
    count: window.__app.state.conflicts.length,
    pairs: window.__app.state.conflicts.map((c) => `${c.aId}/${c.bId}:${c.minDistance.toFixed(2)}`),
    markers: window.__controller.conflictDots.length,
  }));
  check('开启干涉检查后算出 2 对冲突', conflictState.enabled && conflictState.count === 2, JSON.stringify(conflictState.pairs));
  check('当前 Z2 冲突对生成 2 个红点标记', conflictState.markers === 2, `dots=${conflictState.markers}`);
  await shot('02-conflicts');

  // ---- 点击冲突条目 → 跳转 Z3 并选中一对 ----
  await page.click('.conflict-item');
  await sleep(1200);
  const locate = await page.evaluate(() => ({
    zone: window.__app.state.activeZoneId,
    selected: [...window.__app.state.selectedIds],
  }));
  check('点击冲突条目切换到 Z3 并选中一对', locate.zone === 'Z3' && locate.selected.length === 2, JSON.stringify(locate));
  await shot('03-conflict-locate');

  // ---- 分区切换 ----
  const tabs = await page.$$('.zone-tab');
  await tabs[0].click();
  await sleep(600);
  const zone1 = await page.evaluate(() => ({
    active: window.__app.state.activeZoneId,
    z1Visible: window.__controller.views.get('seed-1')?.root.isEnabled(),
    z2Hidden: window.__controller.views.get('seed-4')?.root.isEnabled(),
  }));
  check('切换到 Z1 后仅 Z1 喷头可见', zone1.active === 'Z1' && zone1.z1Visible === true && zone1.z2Hidden === false, JSON.stringify(zone1));
  await shot('04-zone-z1');

  const tabs2 = await page.$$('.zone-tab');
  await tabs2[1].click();
  await sleep(600);

  // ---- 3D 点击选中 NZ-004 ----
  const pBody = await handle('seed-4', 'body');
  await page.mouse.click(pBody.x, pBody.y);
  await sleep(500);
  const selected = await page.evaluate(() => ({
    primary: window.__app.state.primaryId,
    sel: [...window.__app.state.selectedIds],
    arc: !!window.__controller.views.get('seed-4')?.arcTube,
    gizmo: window.__controller.views.get('seed-4')?.headingShaft.isEnabled(),
  }));
  check('3D 点击选中 NZ-004 并显示抛物线/手柄', selected.primary === 'seed-4' && selected.arc === true && selected.gizmo === true, JSON.stringify(selected));
  await shot('05-selected-arc');

  // ---- 拖动本体移动 XZ，且右侧面板实时刷新 ----
  const beforeMove = await stateOf((s) => {
    const n = s.nozzles.find((x) => x.code === 'NZ-004');
    return { x: n.x, z: n.z };
  });
  await dragMouse(pBody.x, pBody.y, pBody.x + 90, pBody.y + 40);
  const afterMove = await stateOf((s) => {
    const n = s.nozzles.find((x) => x.code === 'NZ-004');
    return { x: n.x, z: n.z };
  });
  check('拖动本体改变 XZ 坐标', Math.abs(afterMove.x - beforeMove.x) > 0.5 || Math.abs(afterMove.z - beforeMove.z) > 0.5,
    `${JSON.stringify(beforeMove)} -> ${JSON.stringify(afterMove)}`);
  const panelX = await page.evaluate(() => document.querySelector('.side-right .num-input')?.value ?? '');
  check('右侧属性面板 X 输入实时刷新', Math.abs(parseFloat(panelX) - afterMove.x) < 0.01, `panel=${panelX} state=${afterMove.x}`);
  await shot('06-move');

  // ---- 拖动青色朝向箭头（底座高度，与仰角圆弧错开） ----
  const pHead = await handle('seed-4', 'heading');
  const beforeHead = await stateOf((s) => s.nozzles.find((x) => x.code === 'NZ-004').heading);
  await dragMouse(pHead.x, pHead.y, pHead.x + 130, pHead.y - 20);
  const afterHead = await stateOf((s) => s.nozzles.find((x) => x.code === 'NZ-004').heading);
  check('拖动朝向箭头改变朝向角', Math.abs(afterHead - beforeHead) > 5, `${beforeHead} -> ${afterHead} @(${pHead.x.toFixed(0)},${pHead.y.toFixed(0)})`);
  const panelHead = await page.evaluate(() => {
    const inputs = document.querySelectorAll('.side-right .num-input');
    return inputs[2]?.value ?? ''; // X, Z, 朝向
  });
  check('面板朝向输入实时刷新', Math.abs(parseFloat(panelHead) - afterHead) < 0.2, `panel=${panelHead} state=${afterHead}`);
  await shot('07-heading');

  // ---- 拖动橙色仰角圆弧旋钮 ----
  const pElev = await handle('seed-4', 'elevation');
  const beforeElev = await stateOf((s) => s.nozzles.find((x) => x.code === 'NZ-004').elevation);
  await dragMouse(pElev.x, pElev.y, pElev.x + 6, pElev.y - 120);
  const afterElev = await stateOf((s) => s.nozzles.find((x) => x.code === 'NZ-004').elevation);
  check('拖动仰角圆弧改变仰角', Math.abs(afterElev - beforeElev) > 3, `${beforeElev} -> ${afterElev} @(${pElev.x.toFixed(0)},${pElev.y.toFixed(0)})`);
  await shot('08-elevation');

  // ---- 框选多个 Z2 喷头 ----
  await page.evaluate(() => window.__app.actions.setBoxSelectMode(true));
  await sleep(200);
  const box = await page.evaluate(() => {
    const app = window.__app;
    const c = window.__controller;
    const rect = c.canvas.getBoundingClientRect();
    const pts = app.state.nozzles.filter((n) => n.zoneId === 'Z2').map((n) => c.handleScreen(n.id, 'body', 0.3));
    const xs = pts.map((p) => p.x - rect.left);
    const ys = pts.map((p) => p.y - rect.top);
    return { x0: Math.min(...xs) + rect.left - 30, y0: Math.min(...ys) + rect.top - 30, x1: Math.max(...xs) + rect.left + 30, y1: Math.max(...ys) + rect.top + 30 };
  });
  await dragMouse(box.x0, box.y0, box.x1, box.y1, 16);
  const boxSel = await page.evaluate(() => ({
    ids: [...window.__app.state.selectedIds],
    count: window.__app.state.selectedIds.length,
  }));
  check('框选选中 ≥2 个 Z2 喷头', boxSel.count >= 2, JSON.stringify(boxSel.ids));
  await shot('09-boxselect');

  // ---- 批量调仰角（朝向不变） ----
  const headingsBefore = await page.evaluate(() => {
    const ids = new Set(window.__app.state.selectedIds);
    return window.__app.state.nozzles.filter((n) => ids.has(n.id)).map((n) => ({ code: n.code, h: n.heading }));
  });
  await page.evaluate(() => window.__app.actions.batchSetElevation(58));
  await sleep(300);
  const batch = await page.evaluate(() => {
    const ids = new Set(window.__app.state.selectedIds);
    const list = window.__app.state.nozzles.filter((n) => ids.has(n.id));
    return { elevs: [...new Set(list.map((n) => n.elevation))], heads: list.map((n) => ({ code: n.code, h: n.heading })) };
  });
  const headsSame = JSON.stringify(headingsBefore) === JSON.stringify(batch.heads);
  check('批量仰角统一为 58° 且相对朝向不变', batch.elevs.length === 1 && batch.elevs[0] === 58 && headsSame,
    `elevs=${JSON.stringify(batch.elevs)} headsSame=${headsSame}`);
  await shot('10-batch');

  // ---- 导出坐标表弹窗 ----
  await page.evaluate(() => window.__app.actions.closeExport());
  await page.click('button.btn-primary');
  await sleep(700);
  const modal = await page.evaluate(() => ({
    open: !!document.querySelector('.modal-card'),
    rows: document.querySelectorAll('.coord-table tbody tr').length,
    headers: document.querySelectorAll('.coord-table thead th').length,
    firstRow: document.querySelector('.coord-table tbody tr')?.innerText.replace(/\s+/g, ' ').slice(0, 120),
  }));
  check('保存后打开坐标表且行数=喷头数、列数=15', modal.open && modal.rows === 13 && modal.headers === 15, JSON.stringify({ rows: modal.rows, headers: modal.headers }));
  console.log('  首行:', modal.firstRow);
  await shot('11-export-table');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- 导入新剖面（自定义起伏网格重建） ----
  const imported = await page.evaluate(() => {
    const ok = window.__app.actions.importPool({
      name: '自动化导入池',
      length: 20,
      width: 12,
      profile: [
        { x: -10, depth: 0.6 },
        { x: 0, depth: 1.1 },
        { x: 10, depth: 1.5 },
      ],
      trenches: [{ id: 'T1', name: '测试沟', path: [{ x: -8, z: -5 }, { x: 8, z: -5 }], width: 0.5, depth: 0.3, dn: 80 }],
    });
    return {
      ok,
      poolName: window.__app.state.pool.name,
      profile: window.__app.state.pool.profile.length,
      nozzles: window.__app.state.nozzles.length,
      zone: window.__app.state.activeZoneId,
      floorVerts: window.__controller.floorMesh.getTotalVertices(),
    };
  });
  check('导入剖面 JSON 重建水池并清空摆位', imported.ok && imported.profile === 3 && imported.nozzles === 0 && imported.floorVerts > 1000, JSON.stringify(imported));
  await sleep(800);
  await shot('12-imported-pool');

  // ---- 射线拾取池底并添加喷头 ----
  const add = await page.evaluate(() => {
    const c = window.__controller;
    const p = c.pickFloorClient(window.innerWidth / 2, window.innerHeight / 2 + 120);
    const n = window.__app.actions.addNozzle('Z-40', p.x, p.z);
    return { picked: p, code: n?.code, count: window.__app.state.nozzles.length };
  });
  check('射线拾取池底并添加喷头', !!add.code && add.count === 1, JSON.stringify(add));
  await sleep(400);
  await shot('13-added');
} catch (err) {
  console.error('SMOKE FATAL:', err);
  results.push({ name: 'script-execution', ok: false, extra: String(err) });
} finally {
  await sleep(500);
  const meaningfulErrors = consoleErrors.filter((e) => !/favicon|Failed to load resource/i.test(e));
  console.log('\n== 控制台 error（过滤 favicon）==');
  console.log(meaningfulErrors.slice(0, 10).join('\n') || '(none)');
  console.log('\n== 页面未捕获异常 ==');
  console.log(pageErrors.slice(0, 10).join('\n') || '(none)');
  const failed = results.filter((r) => !r.ok);
  console.log(`\n== 结果：${results.length - failed.length}/${results.length} 通过 ==`);
  await browser.close();
  process.exit(failed.length === 0 && pageErrors.length === 0 && meaningfulErrors.length === 0 ? 0 : 1);
}
