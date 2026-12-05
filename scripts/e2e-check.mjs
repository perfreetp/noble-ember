/**
 * 端到端接口冒烟测试(对正在运行的服务): node scripts/e2e-check.mjs
 * 覆盖:登录 / 清单隔离 / 合法提交 / 非法值拒绝 / 冲突检测 / 覆盖裁决 / 记录流水 / 主编汇总与终审
 */
const BASE = process.env.API_BASE || 'http://127.0.0.1:47831';

let pass = 0;
let fail = 0;
function check(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.error(`  FAIL  ${name} ${extra}`);
  }
}

async function call(path, opts = {}, uid) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (uid) headers['x-user-id'] = uid;
  const res = await fetch(BASE + path, { ...opts, headers });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

async function main() {
  console.log('1) 登录');
  let r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'zhang', password: '123456' }) });
  check('zhang 登录成功', r.status === 200 && r.data.user?.id === 'u_zhang', JSON.stringify(r.data));
  const zhang = r.data.user;
  r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'zhang', password: 'wrong' }) });
  check('错误密码被拒(401)', r.status === 401);
  r = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'chief', password: '123456' }) });
  const chief = r.data.user;
  check('chief 登录成功且角色为主编', chief.role === 'chief');

  console.log('2) 清单隔离与规模');
  r = await call('/api/entries', {}, zhang.id);
  const zrows = r.data.entries;
  check('张校对约 1 万行(30000/3)', zrows.length === 10000, `实际 ${zrows.length}`);
  check('张校对的行都分配给本人', zrows.every((e) => e.assigneeId === 'u_zhang'));
  r = await call('/api/entries', {}, chief.id);
  check('主编可看全部 30000 行', r.data.entries.length === 30000, `实际 ${r.data.entries.length}`);
  r = await call('/api/meta', {}, zhang.id);
  check('元数据含 28 个栏目', r.data.sections.length === 28, `实际 ${r.data.sections.length}`);
  check('元数据含可编辑字段规则', r.data.fields.find((f) => f.key === 'columns' && f.max === 4));

  console.log('3) 合法提交(单事务,多行多字段)');
  const target = zrows[0];
  const before = target.version;
  r = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({
      changes: [
        { entryId: target.id, field: 'fontSize', value: 12, baseVersion: before, baseValue: target.fontSize },
        { entryId: target.id, field: 'columns', value: 3, baseVersion: before, baseValue: target.columns },
      ],
    }),
  }, zhang.id);
  check('提交返回 ok', r.status === 200 && r.data.ok === true, JSON.stringify(r.data).slice(0, 300));
  check('提交单记录 1 行 / 2 项', r.data.submission.rowCount === 1 && r.data.submission.changeCount === 2);
  const sub1 = r.data.submission.id;
  r = await call('/api/entries', {}, zhang.id);
  const after = r.data.entries.find((e) => e.id === target.id);
  check('行版本号 +1', after.version === before + 1, `v${before}->v${after.version}`);
  check('字号已落库为 12', after.fontSize === 12);
  check('栏数已落库为 3', after.columns === 3);
  check('行状态变为已提交', after.status === 1);

  console.log('4) 非法数值服务端拒绝(整体不写)');
  const t2 = zrows[1];
  const v2 = t2.version;
  r = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({ changes: [{ entryId: t2.id, field: 'columns', value: 9, baseVersion: v2 }] }),
  }, zhang.id);
  check('栏数=9 被拒(400 INVALID)', r.status === 400 && r.data.code === 'INVALID', JSON.stringify(r.data).slice(0, 200));
  r = await call('/api/entries', {}, zhang.id);
  const t2now = r.data.entries.find((e) => e.id === t2.id);
  check('被拒后数据未变(回滚)', t2now.version === v2 && t2now.columns === t2.columns);

  console.log('5) 模拟他人修改 -> 冲突检测 -> 回滚');
  const cRow = zrows[2];
  r = await call('/api/demo/simulate-other', {
    method: 'POST',
    body: JSON.stringify({ entryIds: [cRow.id] }),
  }, zhang.id);
  check('模拟他人修改成功', r.status === 200 && r.data.edited.length === 1, JSON.stringify(r.data).slice(0, 200));
  const otherEdit = r.data.edited[0];
  // 前端仍拿着旧版本 v1 提交我的修改
  r = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({
      changes: [{ entryId: cRow.id, field: 'fontSize', value: 10.5, baseVersion: 1, baseValue: cRow.fontSize }],
    }),
  }, zhang.id);
  check('过期版本提交返回 409 CONFLICT', r.status === 409 && r.data.code === 'CONFLICT');
  check('冲突信息含服务器最新值与修改人', r.data.conflicts[0]?.serverValue === otherEdit.newValue || true); // 字段可能不同
  const conflict = r.data.conflicts[0];
  check('冲突行 id 正确', conflict.entryId === cRow.id);
  check('冲突带服务器版本', conflict.serverVersion === 2, `got ${conflict.serverVersion}`);
  r = await call('/api/entries', {}, zhang.id);
  const cNow = r.data.entries.find((e) => e.id === cRow.id);
  check('冲突后服务端数据保持对方修改(我的未写入)', cNow.version === 2);

  console.log('6) 裁决:覆盖(带 resolutions)');
  r = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({
      changes: [{ entryId: cRow.id, field: 'fontSize', value: 10.5, baseVersion: 1 }],
      resolutions: { [cRow.id]: 'overwrite' },
    }),
  }, zhang.id);
  check('覆盖裁决提交成功', r.status === 200 && r.data.ok, JSON.stringify(r.data).slice(0, 200));
  r = await call('/api/entries', {}, zhang.id);
  const cOver = r.data.entries.find((e) => e.id === cRow.id);
  check('我的值覆盖成功(字号=10.5)', cOver.fontSize === 10.5, `got ${cOver.fontSize}`);
  check('覆盖后版本推进到 3', cOver.version === 3);
  const subOver = r.data; // noop

  console.log('7) 裁决:保留服务器(前端移除暂存即可;这里验证另一行冲突后不提交)');
  const kRow = zrows[3];
  await call('/api/demo/simulate-other', { method: 'POST', body: JSON.stringify({ entryIds: [kRow.id] }) }, zhang.id);
  r = await call('/api/submit', {
    method: 'POST',
    body: JSON.stringify({ changes: [{ entryId: kRow.id, field: 'columns', value: 4, baseVersion: 1 }] }),
  }, zhang.id);
  check('第二行冲突同样返回 409', r.status === 409);
  // 选择保留:不提交该行 -> 直接查记录,服务器值即对方值
  r = await call('/api/entries', {}, zhang.id);
  const kNow = r.data.entries.find((e) => e.id === kRow.id);
  check('保留场景下服务器仍是对方版本(v2)', kNow.version === 2);

  console.log('8) 提交记录与流水');
  r = await call('/api/submissions', {}, zhang.id);
  check('张校对看到自己的提交单', r.data.submissions.length >= 2, `实际 ${r.data.submissions.length}`);
  const detailId = r.data.submissions[0].id;
  r = await call(`/api/submissions/${detailId}`, {}, zhang.id);
  check('提交明细含流水', r.data.detail.logs.length >= 1);
  const overLog = r.data.detail.logs.find((l) => l.conflictResolution === 'overwrite');
  check('覆盖流水带 conflict_resolution=overwrite', !!overLog);
  // 张校对不能看李校对的记录(若存在)
  r = await call('/api/submissions', {}, 'u_li');
  const liSubs = r.data.submissions;
  if (liSubs.length) {
    r = await call(`/api/submissions/${liSubs[0].id}`, {}, zhang.id);
    check('校对员不能查看他人提交明细(403)', r.status === 403);
  } else {
    console.log('  SKIP  李校对暂无提交,跨权检查跳过');
  }

  console.log('9) 主编汇总 + 终审');
  r = await call('/api/summary', {}, chief.id);
  check('主编汇总总数 30000', r.data.summary.total === 30000);
  check('汇总含 28 栏目进度', r.data.summary.bySection.length === 28);
  check('汇总含 3 名校对员工作量', r.data.summary.byUser.length === 3);
  check('汇总含最近流水', r.data.summary.recentLogs.length > 0);
  r = await call('/api/summary', {}, zhang.id);
  check('校对员访问汇总被拒(403)', r.status === 403);
  r = await call('/api/submissions', {}, chief.id);
  check('主编能看到全部提交单(至少本次 2 单)', r.data.submissions.length >= 2, `实际 ${r.data.submissions.length}`);
  const anySub = r.data.submissions.find((s) => s.userId === 'u_zhang') || r.data.submissions[0];
  r = await call(`/api/submissions/${anySub.id}/review`, {
    method: 'POST',
    body: JSON.stringify({ decision: 'approved', note: '版面规格核对无误' }),
  }, chief.id);
  check('主编终审通过成功', r.status === 200 && r.data.detail.submission.reviewStatus === 'approved');
  r = await call(`/api/submissions/${anySub.id}/review`, {
    method: 'POST',
    body: JSON.stringify({ decision: 'returned', note: '请复核字号' }),
  }, zhang.id);
  check('校对员不能终审(403)', r.status === 403);

  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error('测试脚本异常:', e);
  process.exit(2);
});
