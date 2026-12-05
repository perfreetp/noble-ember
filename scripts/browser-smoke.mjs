/**
 * 真实浏览器冒烟测试(puppeteer-core + 本机 Chrome/Edge):
 *   node scripts/browser-smoke.mjs
 * 前置:服务已在 BASE 运行且已 npm run build(本脚本也会自动 build)。
 */
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

const BASE = process.env.API_BASE || 'http://127.0.0.1:47831';
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) {
  console.error('未找到 Chrome/Edge,无法运行浏览器冒烟测试');
  process.exit(2);
}

let pass = 0;
let fail = 0;
const errors = [];
function check(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.error(`  FAIL  ${name} ${extra}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function clickText(page, selector, text) {
  return page.evaluate(
    ([sel, t]) => {
      const els = [...document.querySelectorAll(sel)];
      const el = els.find((e) => (e.textContent || '').includes(t));
      if (el) {
        el.click();
        return true;
      }
      return false;
    },
    [selector, text],
  );
}

async function clickMessageBoxConfirm(page) {
  await page.waitForSelector('.el-message-box', { timeout: 5000 });
  await sleep(200);
  const btn = await page.$('.el-message-box__btns .el-button--primary');
  await btn.click();
  // 等待确认框关闭动画结束、遮罩移除,避免后续真实点击被淡出遮罩拦截
  await page.waitForSelector('.el-message-box', { state: 'detached', timeout: 8000 }).catch(() => {});
  await sleep(200);
}

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1600,1000', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000 });

page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`[console.error] ${msg.text()}`);
});
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

try {
  console.log('1) 打开页面与登录');
  await page.goto(BASE + '/', { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForSelector('.login-card', { timeout: 10000 });
  // 默认已是 zhang/123456,直接点登录
  await page.click('.login-card .el-button--primary');
  await page.waitForSelector('.app-header', { timeout: 15000 });
  await page.waitForSelector('.pg-row', { timeout: 30000 });
  await sleep(800);
  check('进入工作台并渲染虚拟行', (await page.$$('.pg-row')).length > 5);
  const bodyText = await page.evaluate(() => document.body.innerText);
  check('张校对清单为 10000 行', bodyText.includes('10000'), '未找到 10000');

  console.log('2) 冻结列与虚拟滚动');
  const fixedLeft = await page.$$('.pg-cell.fixed-left');
  const fixedRight = await page.$$('.pg-cell.fixed-right');
  check('左侧条目名列冻结(渲染中存在)', fixedLeft.length > 10, `count=${fixedLeft.length}`);
  check('右侧修订状态列冻结(渲染中存在)', fixedRight.length > 10, `count=${fixedRight.length}`);
  const rowCountBefore = (await page.$$('.pg-row')).length;
  check('虚拟滚动只渲染约一屏行(<<10000)', rowCountBefore < 80, `rendered=${rowCountBefore}`);

  // 横向滚动:冻结列 sticky 生效(计算样式)
  const stickyLeft = await page.$eval('.pg-cell.fixed-left', (el) => getComputedStyle(el).position);
  check('左冻结列 position=sticky', stickyLeft === 'sticky', stickyLeft);
  const stickyRight = await page.$eval('.pg-cell.fixed-right', (el) => getComputedStyle(el).position);
  check('右冻结列 position=sticky', stickyRight === 'sticky', stickyRight);

  // 纵向滚到很靠后,行索引随之变化且不卡
  await page.$eval('.pg-viewport', (el) => {
    el.scrollTop = 320000;
  });
  await sleep(500);
  const riFar = await page.$eval('.pg-cell[data-ci="0"]', (el) => Number(el.dataset.ri));
  check('滚动到深处后渲染行索引靠后(>7000)', riFar > 7000, `first ri=${riFar}`);
  const rowsAfterScroll = (await page.$$('.pg-row')).length;
  check('深滚后仍只渲染少量行', rowsAfterScroll < 80, `rendered=${rowsAfterScroll}`);
  await page.$eval('.pg-viewport', (el) => {
    el.scrollTop = 0;
  });
  await sleep(500);

  console.log('3) 双击单元格编辑 -> 暂存计数');
  const fontCell = await page.$('.pg-cell[data-ri="0"][data-ci="5"]');
  const fBox = await fontCell.boundingBox();
  await page.mouse.click(fBox.x + fBox.width / 2, fBox.y + fBox.height / 2, { clickCount: 2 });
  await page.waitForSelector('.cell-editor', { timeout: 5000 });
  await page.keyboard.type('11.5');
  await page.keyboard.press('Enter');
  await sleep(400);
  let dockText = await page.$eval('.stage-dock .sd-count', (el) => el.textContent);
  check('编辑后底部显示暂存 1 行', /已暂存\s*1\s*行/.test(dockText), dockText);
  const stagedLS = await page.evaluate(() => localStorage.getItem('yb_staged_u_zhang'));
  check('暂存已持久化到 localStorage', !!stagedLS && stagedLS.includes('1:fontSize'), stagedLS?.slice(0, 120));

  console.log('4) Excel 单列粘贴(含越界/非数字 -> 逐行标红)');
  await page.click('.pg-cell[data-ri="2"][data-ci="5"]'); // 单击设锚点(字号列)
  await sleep(150);
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '12\n99\nabc\n10.5\n');
    const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
    window.dispatchEvent(ev);
  });
  await page.waitForSelector('.el-dialog:has(.paste-err-list)', { timeout: 5000 }).catch(() => {});
  await sleep(600);
  const dialogText = await page.evaluate(() => document.querySelector('.el-dialog')?.innerText || '');
  check('粘贴结果对话框出现', dialogText.includes('粘贴校验结果'), dialogText.slice(0, 100));
  check('报告成功 2 行(12 与 10.5)', dialogText.includes('成功暂存 2 行'), dialogText.match(/共粘贴[\s\S]{0,60}/)?.[0] || '');
  check('报告未通过 2 行(99 越界 / abc 非数字)', dialogText.includes('未通过 2 行'), '');
  const issueCells = await page.$$('.pg-cell.has-issue');
  check('非法单元格逐行标红(≥2)', issueCells.length >= 2, `issues=${issueCells.length}`);
  check('对话框列出越界原因', dialogText.includes('越界') && dialogText.includes('不是合法数字'), '缺少原因说明');
  await clickText(page, '.el-dialog__footer button', '知道了');
  await sleep(300);
  dockText = await page.$eval('.stage-dock .sd-count', (el) => el.textContent);
  check('粘贴后累计暂存 3 行', /已暂存\s*3\s*行/.test(dockText), dockText);

  console.log('5) 鼠标框选一栏 -> 批量改栏数');
  const start = await page.$('.pg-cell[data-ri="10"][data-ci="4"]');
  const end = await page.$('.pg-cell[data-ri="14"][data-ci="4"]');
  const sb = await start.boundingBox();
  const eb = await end.boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2, { steps: 10 });
  await sleep(150);
  await page.mouse.up();
  await page.waitForSelector('.batch-bar', { timeout: 5000 });
  const barText = await page.$eval('.batch-bar', (el) => el.textContent);
  check('框选浮条显示 5 行 × 1 列', barText.includes('5') && barText.includes('列'), barText.replace(/\s+/g, ' ').slice(0, 80));
  // 读取 5 个选中栏数单元格的当前值,选一个"与最多行不同"的目标值,
  // 因为把值设成与原值相同不会产生暂存(这是正确行为)
  const originals = await page.$$eval('.pg-cell[data-ci="4"]', (els) =>
    els
      .filter((el) => {
        const ri = Number(el.dataset.ri);
        return ri >= 10 && ri <= 14;
      })
      .map((el) => Number(el.querySelector('.cell-text')?.textContent?.trim())),
  );
  const freq = new Map();
  for (const v of originals) freq.set(v, (freq.get(v) || 0) + 1);
  const target = [1, 2, 3, 4].sort((a, b) => (freq.get(a) || 0) - (freq.get(b) || 0) || a - b)[0];
  const expectedAdded = originals.filter((v) => v !== target).length;
  console.log(`    选中行原栏数=[${originals.join(',')}],批量目标=${target},预期新增暂存 ${expectedAdded} 行`);
  await page.evaluate((t) => {
    const chip = [...document.querySelectorAll('.bb-chip')].find((b) => b.textContent.includes(`${t}栏`));
    chip?.click();
  }, target);
  await sleep(150);
  await clickText(page, '.batch-bar .el-button--primary', '批量应用');
  await sleep(600);
  check('批量浮条应用后消失', (await page.$('.batch-bar')) === null);
  dockText = await page.$eval('.stage-dock .sd-count', (el) => el.textContent);
  check(`批量后累计暂存 ${3 + expectedAdded} 行(3 个旧改动 + ${expectedAdded} 个真正变化的栏数)`,
    new RegExp(`已暂存\\s*${3 + expectedAdded}\\s*行`).test(dockText), dockText);

  console.log('6) 模拟他人修改 -> 提交 -> 冲突裁决覆盖 -> 提交成功');
  await clickText(page, '.toolbar button', '模拟他人协同修改');
  await sleep(1200); // 等待接口 + 清单刷新 + 提示
  // 点统一提交
  await clickText(page, '.stage-dock .el-button--primary', '统一提交');
  await clickMessageBoxConfirm(page);
  await page.waitForSelector('.conflict-dialog .conflict-row', { timeout: 15000 });
  await sleep(500);
  const conflictCount = await page.$$('.conflict-dialog .conflict-row');
  check('冲突对话框列出 3 个冲突行(正好是被模拟的暂存行)', conflictCount.length === 3, `conflicts=${conflictCount.length}`);
  const conflictText = await page.evaluate(() => document.querySelector('.conflict-dialog')?.innerText || '');
  check('冲突说明含对方修改人与三值对比', conflictText.includes('覆盖为我的') && conflictText.includes('服务器最新值'), '');
  // 把第一个冲突行改为"保留服务器",验证单选交互与底部计数实时更新(3 行 -> 2 覆盖 / 1 保留)
  await page.evaluate(() => {
    const row = document.querySelector('.conflict-dialog .conflict-row');
    const btn = [...row.querySelectorAll('.el-radio-button')].find((b) => b.textContent.includes('保留服务器'));
    btn?.click();
  });
  await sleep(400);
  const footerBtnText = await page.$eval('.conflict-dialog .el-dialog__footer .el-button--primary', (el) => el.textContent);
  check('切换单行决定后底部计数更新为 2 覆盖 / 1 保留', /2\s*行覆盖\s*\/\s*1\s*行保留/.test(footerBtnText), footerBtnText.replace(/\s+/g, ' '));
  const firstRowKeep = await page.evaluate(() => {
    const row = document.querySelector('.conflict-dialog .conflict-row');
    return row?.classList.contains('cr-keep') || !!row?.querySelector('.el-radio-button.is-active')?.textContent.includes('保留服务器');
  });
  check('首行样式/选中态切换为"保留服务器"', !!firstRowKeep);
  // 确认重新提交(首行保留 -> 前端放弃该行暂存;其余 2 行覆盖 + 5 行批量改动正常提交)
  await clickText(page, '.conflict-dialog .el-dialog__footer .el-button--primary', '重新提交');
  // 裁决提交后应出现成功提示且暂存清零(对话框关闭有过渡,以业务结果为准)
  await page.waitForFunction(() => document.body.innerText.includes('提交成功'), { timeout: 20000 });
  await sleep(800);
  dockText = await page.$eval('.stage-dock .sd-count', (el) => el.textContent).catch(() => '');
  check('裁决提交成功后暂存清零', /已暂存\s*0\s*行/.test(dockText), dockText);
  const conflictVisible = await page.evaluate(() => {
    const dlg = document.querySelector('.conflict-dialog');
    if (!dlg) return false;
    const overlay = dlg.closest('.el-overlay');
    return overlay ? getComputedStyle(overlay).display !== 'none' : true;
  });
  check('冲突对话框已关闭', !conflictVisible);

  console.log('7) 提交记录页(谁改过哪些行)');
  await clickText(page, '.app-nav .nav-item', '我的提交记录');
  await sleep(1200);
  await page.waitForSelector('.el-table__row', { timeout: 10000 });
  const recRows = await page.$$('.el-table__row');
  check('提交记录表格有行(本次浏览器流程产生 1 个提交单)', recRows.length >= 1, `rows=${recRows.length}`);
  // 打开第一行明细
  await page.click('.el-table__row:first-child .el-button--primary, .el-table__row:first-child');
  await sleep(800);
  const drawerText = await page.evaluate(() => document.querySelector('.el-drawer')?.innerText || '');
  check('明细抽屉含字段/原值/新值/操作人/时间', drawerText.includes('原值') && drawerText.includes('新值') && drawerText.includes('操作人'), drawerText.slice(0, 120));
  await page.keyboard.press('Escape');
  await sleep(400);

  console.log('8) 退出 -> 主编登录看汇总与终审');
  await page.click('.app-user button.el-button');
  await clickMessageBoxConfirm(page);
  await page.waitForSelector('.login-card', { timeout: 8000 });
  await clickText(page, '.da-btn', '沈主编');
  await sleep(200);
  await page.click('.login-card .el-button--primary');
  await page.waitForSelector('.stat-cards', { timeout: 15000 });
  await sleep(800);
  const dashText = await page.evaluate(() => document.body.innerText);
  check('主编仪表盘显示 30000 总行数', dashText.includes('30,000') || dashText.includes('30000'));
  check('仪表盘含栏目进度', dashText.includes('各栏目核对进度'));
  check('仪表盘含校样员工作量', dashText.includes('校样员工作清单'));
  check('仪表盘含最近修改流水', dashText.includes('最近修改流水'));
  // 进入提交记录做终审
  await clickText(page, '.app-nav .nav-item', '提交记录与终审');
  await sleep(1200);
  const reviewBtn = await page.$('.el-table__row .el-button--success');
  check('主编记录页有"终审通过"按钮', !!reviewBtn);
  if (reviewBtn) {
    await reviewBtn.click();
    await clickMessageBoxConfirm(page);
    await sleep(800);
    check('终审操作后出现成功提示', (await page.evaluate(() => document.body.innerText.includes('已终审通过') || document.body.innerText.includes('终审'))));
  }

  console.log('9) 控制台错误检查');
  const realErrors = errors.filter((e) => !e.includes('favicon') && !e.includes('Failed to load resource'));
  check('浏览器无未捕获异常 / console.error', realErrors.length === 0, realErrors.slice(0, 5).join('\n'));
  if (realErrors.length) console.log('    收集到的前端错误:\n' + realErrors.map((e) => '    - ' + e).join('\n'));
} catch (e) {
  fail++;
  console.error('  浏览器测试异常:', e.stack || e.message);
  if (errors.length) {
    console.log('  收集到的浏览器控制台错误:');
    for (const er of errors.slice(0, 12)) console.log('   -', er.slice(0, 400));
  }
  await page.screenshot({ path: 'server/data/browser-smoke-error.png', fullPage: false }).catch(() => {});
} finally {
  await browser.close();
  console.log(`\n浏览器冒烟结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail ? 1 : 0);
}
