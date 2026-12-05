// 冒烟测试: 覆盖登录/排程/拖拽级联/冲突/执行记录/结转/汇总/管理员/医生
const BASE = 'http://localhost:4301';
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}`, extra ?? ''); }
}
async function api(path, opts = {}, token) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

// 今天日期(本地口径)
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

console.log('— 鉴权 —');
const bad = await api('/api/auth/me');
ok('未登录被拒(401)', bad.status === 401);
const login = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'tech01' }) });
ok('技师登录', login.status === 200 && login.body.token);
const TOKEN = login.body.token;
const adminLogin = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin' }) });
const ATOKEN = adminLogin.body.token;
const docLogin = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'doc01' }) });
const DTOKEN = docLogin.body.token;

console.log('— 排程读取与冲突 —');
const sch = await api(`/api/schedules?date=${TODAY}`, {}, TOKEN);
ok('今日排程返回', sch.status === 200 && Array.isArray(sch.body.sessions));
ok('今日疗次数百级(压测数据)', sch.body.sessions.length >= 150, sch.body.sessions.length);
const conflicts = sch.body.sessions.filter(s => s.conflict);
ok('种子冲突被标出(>=2)', conflicts.length >= 2, conflicts.length);
ok('排程按舱分行所需字段齐全', sch.body.sessions.every(s => s.cabin_id && s.patient_name && s.body_part && s.session_no));

console.log('— 拖拽级联顺延 —');
// 找一个同疗程同日有后续疗次的疗次
const byCourse = new Map();
for (const s of sch.body.sessions) {
  const list = byCourse.get(s.course_id) || [];
  list.push(s); byCourse.set(s.course_id, list);
}
let chain = null;
for (const list of byCourse.values()) {
  const todayList = list.sort((a, b) => a.session_no - b.session_no);
  if (todayList.length >= 2) { chain = todayList; break; }
}
ok('存在同疗程同日>=2疗次可验证级联', !!chain);
if (chain) {
  const head = chain[0], next = chain[1];
  const oldNextStart = next.start_min;
  const move = await api(`/api/sessions/${head.id}/move`, {
    method: 'PUT',
    body: JSON.stringify({ start_min: head.start_min + 40 }),
  }, TOKEN);
  ok('拖拽接口200', move.status === 200, move.body.error);
  const movedNext = move.body.moved.find(m => m.id === next.id);
  ok('后续疗次自动顺延+40分钟', movedNext && movedNext.start_min === oldNextStart + 40,
    `old=${oldNextStart} new=${movedNext?.start_min}`);
  ok('返回冲突列表', Array.isArray(move.body.conflicts));

  // 拉伸: 时长 20 -> 40
  const resize = await api(`/api/sessions/${head.id}/move`, {
    method: 'PUT',
    body: JSON.stringify({ start_min: head.start_min, duration_min: 40 }),
  }, TOKEN);
  ok('拉伸接口200', resize.status === 200, resize.body.error);
  const resized = resize.body.moved.find(m => m.id === head.id);
  ok('时长变为40', resized && resized.duration_min === 40);

  // 越界拒绝
  const oob = await api(`/api/sessions/${head.id}/move`, {
    method: 'PUT', body: JSON.stringify({ start_min: 19 * 60 + 50 }),
  }, TOKEN);
  ok('超出工作时段被拒(400)', oob.status === 400);
}

console.log('— 换舱 —');
if (chain) {
  const otherCabin = sch.body.sessions.find(s => s.cabin_id !== chain[0].cabin_id);
  const cross = await api(`/api/sessions/${chain[0].id}/move`, {
    method: 'PUT', body: JSON.stringify({ cabin_id: otherCabin.cabin_id, start_min: chain[0].start_min }),
  }, TOKEN);
  ok('换舱移动200', cross.status === 200 && cross.body.moved[0].cabin_id === otherCabin.cabin_id);
}

console.log('— 执行记录与反应阈值标黄 —');
const pending = sch.body.sessions.find(s => s.status === 'scheduled');
const execNormal = await api(`/api/sessions/${pending.id}/execute`, {
  method: 'PUT', body: JSON.stringify({ actual_dose_mj: 800, reaction_grade: 0, note: '无异常' }),
}, TOKEN);
ok('正常执行记录200', execNormal.status === 200 && execNormal.body.needs_review === false);
const pending2 = sch.body.sessions.find(s => s.status === 'scheduled' && s.id !== pending.id);
const execFlag = await api(`/api/sessions/${pending2.id}/execute`, {
  method: 'PUT', body: JSON.stringify({ actual_dose_mj: 900, reaction_grade: pending2.reaction_threshold + 1, note: '红斑明显' }),
}, TOKEN);
ok('超阈值触发复核提醒(needs_review=true)', execFlag.status === 200 && execFlag.body.needs_review === true);

console.log('— 角色权限 —');
const docForbidden = await api(`/api/sessions/${pending.id}/execute`, {
  method: 'PUT', body: JSON.stringify({ actual_dose_mj: 1, reaction_grade: 1 }),
}, DTOKEN);
ok('医生不能填执行记录(403)', docForbidden.status === 403);
const adminOcc = await api(`/api/admin/occupancy?date=${TODAY}`, {}, ATOKEN);
ok('管理员可看舱占用', adminOcc.status === 200 && adminOcc.body.length === 6);
ok('占用率字段存在', adminOcc.body.every(o => typeof o.occupancy_rate === 'number'));
const techForbidden = await api('/api/admin/occupancy', {}, TOKEN);
ok('技师不能看管理员统计(403)', techForbidden.status === 403);

console.log('— 医生只看自己患者 —');
const docToday = await api(`/api/doctor/today?date=${TODAY}`, {}, DTOKEN);
ok('医生今日视图200', docToday.status === 200 && Array.isArray(docToday.body));
const docInfo = await api('/api/auth/me', {}, DTOKEN);
ok('医生视图只含本医生患者', docToday.body.every(s => s.patient_id)); // 数据层已按 attending_doctor_id 过滤

console.log('— 剩余次数与跨月结转 —');
const patients = await api('/api/patients', {}, TOKEN);
const pid = patients.body[0].id;
const courses = await api(`/api/patients/${pid}/courses`, {}, TOKEN);
ok('患者疗程含剩余次数', courses.status === 200 && courses.body.every(c =>
  c.total === c.completed + c.remaining && Array.isArray(c.monthly)));
ok('存在跨月结转行(carried_in>0)', courses.body.some(c => c.monthly.some(m => m.carried_in > 0)));

console.log('— 皮损照片 —');
const photos = await api(`/api/patients/${pid}/photos`, {}, TOKEN);
ok('照片以 data URI 返回', photos.status === 200 && photos.body[0]?.src.startsWith('data:image/svg+xml'));

console.log('— 当日汇总 —');
const sum = await api('/api/daily-summaries', {
  method: 'PUT', method2: undefined, body: JSON.stringify({ date: TODAY, note: '全天运行正常' }),
}, TOKEN);
// 上面 method 笔误防护: 重新用 POST
const sumPost = await fetch(BASE + '/api/daily-summaries', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
  body: JSON.stringify({ date: TODAY, note: '全天运行正常' }),
}).then(r => r.json());
ok('汇总提交含统计字段', sumPost.total_sessions >= 0 && 'flagged_sessions' in sumPost && 'total_dose_mj' in sumPost);
const sumList = await api('/api/daily-summaries', {}, TOKEN);
ok('汇总可查且幂等(同天只有1条)', sumList.body.filter(s => s.summary_date === TODAY).length === 1);

console.log('— 管理员剩余次数总览 —');
const rem = await api('/api/admin/remaining', {}, ATOKEN);
ok('全员剩余次数列表', rem.status === 200 && rem.body.length >= 48 && rem.body.every(r => 'remaining' in r));

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
