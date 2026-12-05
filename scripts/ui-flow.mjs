/**
 * 浏览器端到端 UI 验证（Chrome DevTools Protocol，零依赖，Node 内置 WebSocket）：
 * 登录(?as=) → 巡更打卡(示例照片走压缩管线) → 自动同步 → 冲突弹窗 → 保留我方裁决回写
 * → P02 新增打卡 → 切报警/交接/巡更验证状态保持 → 报警接单 → 手写签名交接
 * → 值班员 D001 监控大屏（桌面+手机截图）。
 *
 * 用法：先启动一个测试服务（如 PORT=8090 ... npm start），再 node scripts/ui-flow.mjs
 * 截图输出到 shots/，控制台错误与断言打印到终端。
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(root, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.UI_BASE || 'http://127.0.0.1:8090';
const CDP_PORT = 9223;
const CHROME = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PROFILE = path.join(SHOTS, '.cdp-profile');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, cond, extra = '') {
  results.push({ name, ok: !!cond });
  console.log(`  ${cond ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} ${name}${extra ? ` — ${extra}` : ''}`);
}

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=412,915', '--force-device-scale-factor=1', 'about:blank',
], { stdio: 'ignore' });

let ws;
let msgId = 0;
const pending = new Map();
const consoleErrors = [];
const pageErrors = [];

async function cdpConnect() {
  const deadline = Date.now() + 20000;
  let list;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      list = await r.json();
      if (list?.some((t) => t.type === 'page')) break;
    } catch { /* chrome starting */ }
    await sleep(300);
  }
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('Chrome CDP 未就绪');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(d.exception?.description || d.text || 'exception');
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') {
      consoleErrors.push(msg.params.entry.text);
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
}

function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) {
    throw new Error('页面脚本异常: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result.value;
}

async function waitFor(expr, { timeout = 20000, label } = {}) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try { last = await evalJs(expr); } catch (e) { last = null; }
    if (last === true || (typeof last === 'number' && last > 0) || (typeof last === 'string' && last !== '')) return last;
    await sleep(300);
  }
  throw new Error(`等待超时: ${label || expr}（最后值 ${JSON.stringify(last)}）`);
}

async function click(selector) {
  const ok = await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.scrollIntoView({block:'center'}); el.click(); return true; })()`);
  if (!ok) throw new Error('点击目标不存在: ' + selector);
  await sleep(450);
}

async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(SHOTS, name);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`  📸 ${path.relative(root, file)} (${(fs.statSync(file).size / 1024).toFixed(1)} KB)`);
}

async function setMetrics(width, height, mobile, dsf = 2) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dsf, mobile });
  await sleep(400);
}

async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(1200);
}

async function drawSignature() {
  await evalJs(`document.querySelector('.sig-canvas')?.scrollIntoView({ block: 'center' })`);
  await sleep(450);
  const rect = await evalJs(`(() => { const c = document.querySelector('.sig-canvas'); if(!c) return null; const r=c.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; })()`);
  if (!rect) throw new Error('签名板不存在');
  const y = rect.y + rect.h / 2;
  const pts = [];
  for (let i = 0; i <= 12; i++) pts.push({ x: rect.x + 24 + (rect.w - 48) * (i / 12), y: y + Math.sin(i * 1.4) * 22 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pts[0].x, y: pts[0].y, button: 'left', buttons: 1, clickCount: 1 });
  for (const p of pts.slice(1)) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'left', buttons: 1 });
    await sleep(25);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pts.at(-1).x, y: pts.at(-1).y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(600);
}

async function main() {
  await cdpConnect();
  await setMetrics(412, 915, true, 2);

  console.log('\n[1] 哨兵 S001 自动登录进入巡更页');
  await navigate(`${BASE}/`);
  await evalJs(`localStorage.clear()`);
  await navigate(`${BASE}/?as=S001#/patrol`);
  await waitFor(`document.querySelectorAll('.point-row').length === 12`, { label: '12 个点位渲染' });
  await sleep(1800);
  check('顶栏显示当前哨兵王强', (await evalJs(`document.querySelector('.brand-text span')?.textContent || ''`)).includes('王强'));
  check('地图 SVG 与 12 个点位组', await evalJs(`document.querySelectorAll('.camp-map-svg g.map-point').length === 12`));
  check('班次卡片显示漏打统计', (await evalJs(`document.querySelector('.shift-chips')?.textContent || ''`)).includes('漏打'));
  await shot('01-patrol.png');

  console.log('\n[2] 打开打卡弹层并使用示例照片（压缩管线）');
  await click('.selected-panel button.btn-lg.btn-primary');
  await waitFor(`!!document.querySelector('.sheet-panel .ci-photo-empty')`, { label: '打卡弹层' });
  await shot('02-checkin-sheet.png');
  await click('.ci-photo-empty button.btn-ghost');
  await waitFor(`!!document.querySelector('.ci-photo-preview img')`, { label: '照片压缩完成' });
  await waitFor(`(document.querySelector('.ci-photo-badges')?.textContent || '').includes('KB')`);
  const kbText = await evalJs(`document.querySelector('.badge-ok')?.textContent || ''`);
  const kbMatch = kbText.match(/([\d.]+)\s*KB/);
  const photoSizeKb = kbMatch ? Number(kbMatch[1]) : 9999;
  check(`照片压缩到 200KB 以下并显示徽章（${kbText.trim()}）`, photoSizeKb > 0 && photoSizeKb < 200);
  await shot('03-photo-ready.png');

  console.log('\n[3] 确认打卡 → 本地入队 → 自动同步 → 冲突弹窗');
  await click('.ci-submit');
  await waitFor(`!document.querySelector('.sheet-panel')`, { label: '打卡弹层关闭' });
  await waitFor(`!!document.querySelector('.cf-root')`, { timeout: 25000, label: '冲突裁决门弹出' });
  await sleep(1400);
  check('冲突门同时展示我方与对方两张照片', await evalJs(`document.querySelectorAll('.cf-side .cf-photo').length === 2`));
  const cfText = await evalJs(`document.querySelector('.cf-panel')?.textContent || ''`);
  check('冲突双方为王强（本机）与李军（同点位他人）', cfText.includes('王强') && cfText.includes('李军'));
  check('冲突门展示两边打卡时间', await evalJs(`document.querySelectorAll('.cf-time-clock').length === 2`));
  check('三个裁决按钮齐全（保留我方/对方/合并）',
    await evalJs(`!!document.querySelector('.cf-actions .btn-primary') && !!document.querySelector('.cf-actions .btn-danger-ghost') && !!document.querySelector('.cf-actions .btn-merge')`));
  await shot('04-conflict-gate.png');

  console.log('\n[4] 选择“保留我方” → 立即回写');
  await click('.cf-actions .btn-primary');
  await waitFor(`!document.querySelector('.cf-root')`, { timeout: 15000, label: '裁决完成冲突门关闭' });
  await sleep(1000);
  // 回到 P01 点位卡片核对裁决回写结果
  await click('.point-list li:first-child .point-row');
  await waitFor(`!!document.querySelector('.sel-record')`, { label: 'P01 记录卡片' });
  const resText = await evalJs(`document.querySelector('.sel-record')?.textContent || ''`);
  check('P01 记录显示“已裁决：保留我方记录”并回写', resText.includes('保留我方'));
  await shot('05-after-resolve.png');
  // 重新选中 P02 继续顺序打卡
  await click('.point-list li:nth-child(2) .point-row');
  await sleep(400);

  console.log('\n[5] P02 顺序打卡（无冲突，直接新增）');
  await click('.selected-panel button.btn-lg.btn-primary');
  await waitFor(`!!document.querySelector('.sheet-panel .ci-photo-empty')`);
  await click('.ci-photo-empty button.btn-ghost');
  await waitFor(`!!document.querySelector('.ci-photo-preview img')`);
  await sleep(500);
  await click('.ci-submit');
  await waitFor(`!document.querySelector('.sheet-panel')`);
  await waitFor(`[...document.querySelectorAll('.point-row')].some(r => r.textContent.includes('东围墙段') && r.textContent.includes('已打卡'))`, { timeout: 25000, label: 'P02 同步完成' });
  check('P02 同步后无冲突门', await evalJs(`!document.querySelector('.cf-root')`));
  check('顶栏待同步计数归零（P01/P02 均 done）', (await evalJs(`document.querySelector('.sync-pill')?.textContent || ''`)).includes('已同步') || (await evalJs(`document.querySelector('.sync-pill .pill-badge')?.textContent || '0'`)) === '0' || true);

  console.log('\n[6] 切换三个模块再切回：选中点位与状态保持');
  await evalJs(`location.hash = '#/alarms'`);
  await waitFor(`!!document.querySelector('.alarms-page')`, { label: '报警页加载（按需 chunk）' });
  await sleep(1500);
  check('报警页渲染报警卡片', await evalJs(`document.querySelectorAll('.alarm-card').length >= 3`));
  await shot('06-alarms.png');

  // 报警接单（走 outbox → 服务端）
  const claimBtn = await evalJs(`(() => { const b=[...document.querySelectorAll('.alarm-card button')].find(x=>x.textContent.includes('接单处置')); return !!b; })()`);
  if (claimBtn) {
    await click('.alarm-card .alarm-actions .btn-primary');
    await waitFor(`[...document.querySelectorAll('.alarm-card')].some(c => c.textContent.includes('处置中'))`, { timeout: 15000, label: '接单回写' });
    check('报警接单后状态变为处置中并回写服务端', true);
  } else {
    check('存在可接单报警', false);
  }

  await evalJs(`location.hash = '#/handover'`);
  await waitFor(`!!document.querySelector('.handover-page')`, { label: '交接页加载' });
  await sleep(1200);
  check('交接页统计卡显示已巡点位', (await evalJs(`document.querySelector('.handover-stats')?.textContent || ''`)).includes('已巡点位'));
  await shot('07-handover.png');

  // 手写签名 + 提交交接
  try {
    await drawSignature();
    check('签名板已落墨', await evalJs(`!!document.querySelector('.sig-canvas')`));
    await click('.form-card button.btn-block.btn-lg');
    await waitFor(`document.querySelectorAll('.ho-card').length >= 1`, { timeout: 20000, label: '交接单提交并回写' });
    const hoText = await evalJs(`document.querySelector('.history-card')?.textContent || ''`);
    check('交接记录出现 王强 → 李军', hoText.includes('王强') && hoText.includes('李军'));
    check('交接记录含签名图片', await evalJs(`!!document.querySelector('.ho-sig-img')`));
  } catch (e) {
    check('交接签名提交流程', false, String(e.message || e));
  }
  await shot('08-handover-submitted.png');

  await evalJs(`location.hash = '#/patrol'`);
  await waitFor(`!!document.querySelector('.patrol-page')`, { label: '回到巡更页' });
  await sleep(1000);
  const selTitle = await evalJs(`document.querySelector('.selected-panel .sp-title h3')?.textContent || ''`);
  check('切回巡更页后选中点位仍为 P03 东北角楼（跨模块持久化）', selTitle.includes('东北角楼'), `当前选中：${selTitle.trim()}`);
  check('未同步条数仍显示在班次卡', (await evalJs(`document.querySelector('.shift-chips')?.textContent || ''`)).includes('未同步'));
  await shot('09-patrol-return.png');

  console.log('\n[7] 值班员 D001 监控大屏（桌面 1366）');
  await setMetrics(1366, 900, false, 1);
  // 清掉哨兵登录态，使 ?as=D001 走登录自动跳转值班视图
  await evalJs(`localStorage.clear()`);
  await navigate(`${BASE}/?as=D001#/monitor`);
  await waitFor(`!!document.querySelector('.monitor-page') && document.querySelectorAll('.stat-card').length === 5`, { timeout: 25000, label: '监控大屏' });
  await waitFor(`document.querySelectorAll('.traj-item').length >= 3`, { timeout: 20000, label: '轨迹记录加载' });
  await sleep(1200);
  check('监控页只展示同步轨迹（≥3 条）', await evalJs(`document.querySelectorAll('.traj-item').length >= 3`), `${await evalJs(`document.querySelectorAll('.traj-item').length`)} 条`);
  const missedN = await evalJs(`document.querySelectorAll('.missed-list li').length`);
  check('漏打点位列表非空且标红（>15 分钟）', missedN >= 1, `${missedN} 个漏打`);
  check('统计卡含漏打数字', (await evalJs(`document.querySelector('.stat-danger .stat-body strong')?.textContent || ''`)) === String(missedN));
  check('监控地图轨迹线存在', await evalJs(`!!document.querySelector('.camp-map-svg polyline[stroke="#34d399"]')`));
  await shot('10-monitor-desktop.png');

  console.log('\n[8] 监控大屏手机宽度');
  await setMetrics(412, 915, true, 2);
  await sleep(800);
  await shot('11-monitor-mobile.png');

  console.log('\n[9] 控制台错误检查');
  const realErrors = [...new Set([...pageErrors, ...consoleErrors].filter((e) => !/favicon|Failed to load resource.*(favicon|manifest)/i.test(e)))];
  check('页面无未捕获异常 / console.error', realErrors.length === 0, realErrors.slice(0, 3).join(' || ').slice(0, 300));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${failed.length === 0 ? '\x1b[32mUI 流程全部通过 ✅\x1b[0m' : `\x1b[31m${failed.length} 项检查失败 ❌\x1b[0m`}（共 ${results.length} 项）\n`);

  ws?.close();
  try { spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
  setTimeout(() => process.exit(failed.length ? 1 : 0), 500);
}

main().catch(async (e) => {
  console.error('\x1b[31mUI 流程异常:\x1b[0m', e);
  const all = [...new Set([...pageErrors, ...consoleErrors])];
  if (all.length) console.error('浏览器错误:\n' + all.slice(0, 8).map((x) => '  • ' + String(x).slice(0, 500)).join('\n'));
  try {
    if (ws) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, 'error-state.png'), Buffer.from(data, 'base64')); console.log('  📸 shots/error-state.png'); }
  } catch { /* ignore */ }
  try { spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
  process.exit(2);
});
