/**
 * 接口端到端自检：自动以独立临时 SQLite 启动服务 → 登录 → 同步（含冲突）→
 * 三种裁决 → 监控视图 → 报警 → 交接 → 幂等重放。
 * 运行：npm run test:api
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderScenePhoto } from '../shared/png-paint.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3099;
const BASE = `http://127.0.0.1:${PORT}`;
const dbPath = path.join(root, 'server', 'data', `e2e-${process.pid}.db`);

const log = (...a) => console.log(...a);
let failures = 0;
function assert(cond, msg) {
  if (cond) { log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { failures++; log(`  \x1b[31m✗ ${msg}\x1b[0m`); }
}

const server = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT), ENABLE_HTTPS: '0', PATROL_DB: dbPath },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function waitReady() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('server did not start\n' + serverLog);
}

const photoDataUrl = (kind) => `data:image/png;base64,${renderScenePhoto(kind, 120, 90).toString('base64')}`;

async function main() {
  await waitReady();
  log('\n[1] 版本与健康检查');
  const ver = await (await fetch(`${BASE}/api/version`)).json();
  assert(ver.version === '1.0.0', `GET /api/version → v${ver.version}，缓存 schema v${ver.cacheSchemaVersion}`);

  log('\n[2] 模拟登录');
  const bad = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'S001', code: '0000' }) });
  assert(bad.status === 401, '错误口令被拒绝 401');
  const login = await (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'S001', code: '1234' }) })).json();
  assert(login.user?.name === '王强' && !!login.token, `王强登录成功，token 已签发`);

  log('\n[3] 当前班次与点位计划（按班次生成，12 点位）');
  const shift = await (await fetch(`${BASE}/api/shift/current`)).json();
  assert(shift.points.length === 12, `班次 ${shift.shift.id} 生成 ${shift.points.length} 个点位计划`);
  assert(!!shift.points[0].scheduledAt && shift.points[0].lat != null, '点位含计划时间与经纬度');

  log('\n[4] 批量同步打卡队列：P01 与李军种子记录冲突，P02 新增');
  const ts = Date.now();
  const records = [
    { clientId: `e2e-${ts}-p01`, shiftId: shift.shift.id, pointId: 'P01', sentinelId: 'S001', sentinelName: '王强', lat: shift.points[0].lat, lng: shift.points[0].lng, accuracy: 10, locationSource: 'gps', checkinAt: new Date().toISOString(), note: 'e2e 东门', photoDataUrl: photoDataUrl(0), device: 'e2e' },
    { clientId: `e2e-${ts}-p02`, shiftId: shift.shift.id, pointId: 'P02', sentinelId: 'S001', sentinelName: '王强', lat: shift.points[1].lat, lng: shift.points[1].lng, accuracy: 10, locationSource: 'gps', checkinAt: new Date().toISOString(), note: 'e2e 东围墙', photoDataUrl: photoDataUrl(1), device: 'e2e' },
  ];
  const sync = await (await fetch(`${BASE}/api/sync/checkins`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ records }) })).json();
  const r01 = sync.results.find((r) => r.clientId === records[0].clientId);
  const r02 = sync.results.find((r) => r.clientId === records[1].clientId);
  assert(r01.outcome === 'conflict', `P01 返回 conflict（实际：${r01.outcome}）`);
  assert(r01.conflict?.existing?.sentinelName === '李军', '冲突对方是同点位的另一名哨兵李军');
  assert(!!r01.conflict.existing.photoUrl, '冲突对方记录携带现场照 URL');
  assert(r02.outcome === 'created' && r02.record.status === 'valid', 'P02 无冲突 → created/valid');

  log('\n[5] 冲突逐条裁决：P01 保留我方');
  const cid = r01.conflict.conflictId;
  const resolve1 = await (await fetch(`${BASE}/api/conflicts/${cid}/resolve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'keep_local' }) })).json();
  assert(resolve1.ok && resolve1.canonical.sentinelId === 'S001', 'keep_local 后 canonical 为王强记录');
  const photoMine = await fetch(`${BASE}${resolve1.canonical.photoUrl}`);
  assert(photoMine.status === 200 && (photoMine.headers.get('content-type') || '').includes('image'), '我方现场照可访问');

  log('\n[6] P04 冲突 → 合并成一条');
  const recP04 = { clientId: `e2e-${ts}-p04`, shiftId: shift.shift.id, pointId: 'P04', sentinelId: 'S001', sentinelName: '王强', lat: shift.points[3].lat, lng: shift.points[3].lng, locationSource: 'simulated', checkinAt: new Date().toISOString(), photoDataUrl: photoDataUrl(1) };
  const sync2 = await (await fetch(`${BASE}/api/sync/checkins`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ records: [recP04] }) })).json();
  const c4 = sync2.results[0];
  assert(c4.outcome === 'conflict', 'P04 同样检出与李军的冲突');
  const resolve2 = await (await fetch(`${BASE}/api/conflicts/${c4.conflict.conflictId}/resolve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'merge' }) })).json();
  assert(resolve2.canonical.status === 'valid' && resolve2.canonical.mergeInfo?.incoming?.sentinelName === '王强' && resolve2.canonical.mergeInfo?.existing?.sentinelName === '李军', 'merge 生成合并记录并保留双方时间/人员/照片引用');

  log('\n[7] 幂等重放（断网重试不产生重复）');
  const replay = await (await fetch(`${BASE}/api/sync/checkins`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ records: [records[0]] }) })).json();
  assert(['exists', 'conflict'].includes(replay.results[0].outcome), `同一 clientId 重放返回 ${replay.results[0].outcome}（不重复入库）`);

  log('\n[8] 值班员监控视图：仅同步完成轨迹 + 漏打点位');
  const mon = await (await fetch(`${BASE}/api/monitor?shiftId=current`)).json();
  const p03 = mon.points.find((p) => p.id === 'P03');
  assert(p03.state === 'missed', `P03 无打卡且超过计划 15 分钟 → missed（state=${p03.state}）`);
  assert(mon.missedPoints.some((p) => p.id === 'P03'), '漏打列表包含 P03（客户端将标红）');
  const doneIds = mon.points.filter((p) => p.state === 'done').map((p) => p.id).sort();
  assert(JSON.stringify(doneIds) === JSON.stringify(['P01', 'P02', 'P04']), `已完成点位 P01/P02/P04（实际：${doneIds.join(',')}）`);
  assert(mon.trajectory.every((c) => c.status === 'valid'), '轨迹只含 status=valid 的裁决后记录');
  assert(mon.stats.done === 3 && mon.stats.total === 12, `统计 done=${mon.stats.done}/total=${mon.stats.total}`);

  log('\n[9] 报警处置流程');
  const alarm = await (await fetch(`${BASE}/api/alarms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: `e2e-al-${ts}`, type: '周界越界', level: 'high', location: 'P03', pointId: 'P03', description: 'e2e 测试报警', reporterId: 'S001', reporterName: '王强' }) })).json();
  assert(alarm.alarm.status === 'open', '报警上报成功');
  const claim = await (await fetch(`${BASE}/api/alarms/${alarm.alarm.id}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim', userId: 'S001', userName: '王强' }) })).json();
  assert(claim.alarm.status === 'processing' && claim.alarm.assigneeName === '王强', '接单 → 处置中');
  const resolveA = await (await fetch(`${BASE}/api/alarms/${alarm.alarm.id}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'resolve', userId: 'S001', userName: '王强', result: 'e2e 已处置' }) })).json();
  assert(resolveA.alarm.status === 'resolved', '提交处置结果 → 已处置');

  log('\n[10] 交接班（含签名图片）');
  const sig = renderScenePhoto(2, 200, 80).toString('base64');
  const ho = await (await fetch(`${BASE}/api/handovers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: `e2e-ho-${ts}`, shiftId: shift.shift.id, fromId: 'S001', fromName: '王强', toId: 'S003', toName: '陈晨', equipment: [{ name: '对讲机', count: 2, ok: true }], issues: 'e2e 遗留', summary: 'e2e 交接', stats: { total: 12, done: 3, missed: 1 }, signatureDataUrl: `data:image/png;base64,${sig}` }) })).json();
  assert(ho.handover.id && !!ho.handover.signatureUrl, '交接单创建且签名已存');
  const sigResp = await fetch(`${BASE}${ho.handover.signatureUrl}`);
  assert(sigResp.status === 200, '签名图片可访问');
  const hoList = await (await fetch(`${BASE}/api/handovers?shiftId=${shift.shift.id}`)).json();
  assert(hoList.handovers.some((h) => h.clientId === `e2e-ho-${ts}`), '交接班列表包含新记录');

  log(`\n${failures === 0 ? '\x1b[32m全部接口自检通过 ✅\x1b[0m' : `\x1b[31m${failures} 项断言失败 ❌\x1b[0m`}\n`);
}

main().catch((e) => { console.error('E2E 异常:', e); console.error(serverLog); failures++; })
  .finally(() => {
    server.kill();
    setTimeout(() => {
      for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) {
        try { fs.rmSync(f, { force: true }); } catch { /* ignore */ }
      }
      process.exit(failures ? 1 : 0);
    }, 800);
  });
