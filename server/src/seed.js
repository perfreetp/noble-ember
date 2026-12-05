/**
 * 种子数据：1 名训练师 + 6 名患者 + 疗程 + 最近 5 周历史打卡。
 * 重复执行安全：检测到已有数据时跳过，加 --force 重建。
 */
const { db } = require('./db');

const FORCE = process.argv.includes('--force');

const now = new Date();
const iso = (d) => new Date(d).toISOString();
const dateStr = (d) => new Date(d).toISOString().slice(0, 10);
function daysAgo(n, hour = 9) {
  const d = new Date(now);
  d.setDate(d.getDate() - n);
  d.setHours(hour, 30, 0, 0);
  return d;
}

const existing = db.prepare('SELECT COUNT(*) AS c FROM trainers').get().c;
if (existing > 0 && !FORCE) {
  console.log('数据库已有种子数据，跳过。使用 `npm run reset` 可重建。');
  // 被 require 时（随服务启动）只跳过播种，不能退出宿主进程；仅独立运行时才 exit
  if (require.main === module) process.exit(0);
  return;
}

db.exec('DELETE FROM checkins; DELETE FROM refresh_tokens; DELETE FROM revoked_access; DELETE FROM programs; DELETE FROM patients; DELETE FROM trainers;');
try { db.exec("DELETE FROM sqlite_sequence WHERE name IN ('trainers','patients','programs','checkins');"); } catch { /* 无 AUTOINCREMENT 时该表不存在 */ }

const trainer = {
  username: 'trainer',
  password: '123456',
  name: '林康复',
  title: '资深运动损伤康复训练师',
};
const trainerRes = db.prepare(
  'INSERT INTO trainers (username, password, name, title, created_at) VALUES (?, ?, ?, ?, ?)'
).run(trainer.username, trainer.password, trainer.name, trainer.title, iso(daysAgo(120)));
const trainerId = trainerRes.lastInsertRowid;

const PATIENTS = [
  { name: '王浩', gender: '男', age: 28, injury: '右膝前交叉韧带重建术后', color: '#1677ff',
    stage: '第二阶段 · 力量重建', goal: '恢复股四头肌力量与膝关节全角度活动', planPerWeek: 5 },
  { name: '陈雨桐', gender: '女', age: 24, injury: '踝关节急性扭伤（Ⅱ度）', color: '#722ed1',
    stage: '第三阶段 · 本体感觉与平衡', goal: '恢复单腿平衡与跑跳落地控制', planPerWeek: 4 },
  { name: '张磊', gender: '男', age: 35, injury: '腰椎间盘突出（L4-L5）', color: '#13c2c2',
    stage: '第一阶段 · 疼痛控制', goal: '缓解神经根症状，建立核心稳定', planPerWeek: 6 },
  { name: '李萌', gender: '女', age: 31, injury: '肩袖损伤（冈上肌部分撕裂）', color: '#fa8c16',
    stage: '第二阶段 · 活动度恢复', goal: '无痛全范围上举，恢复肩胛稳定', planPerWeek: 4 },
  { name: '赵鹏', gender: '男', age: 42, injury: '跟腱炎（慢性）', color: '#eb2f96',
    stage: '第四阶段 · 重返运动', goal: '逐步恢复跑步与变向训练负荷', planPerWeek: 5 },
  { name: '孙佳', gender: '女', age: 27, injury: '网球肘（肱骨外上髁炎）', color: '#52c41a',
    stage: '第一阶段 · 负荷管理', goal: '控制抓握疼痛，恢复伸肌腱耐受', planPerWeek: 3 },
];

const EXERCISE_POOL = [
  ['直腿抬高', 3, 12], ['靠墙静蹲', 4, 30], ['弹力带侧步', 3, 15],
  ['踝泵练习', 4, 20], ['单腿平衡垫站立', 3, 60], ['臀桥', 3, 15],
  ['死虫式核心训练', 3, 10], ['肩胛回缩训练', 3, 12], ['提踵练习', 4, 18],
  ['腕伸肌离心训练', 3, 12],
];

const insertPatient = db.prepare(
  'INSERT INTO patients (trainer_id, name, gender, age, injury, avatar_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
);
const insertProgram = db.prepare(
  'INSERT INTO programs (patient_id, stage, goal, plan_per_week, version, updated_at) VALUES (?, ?, ?, ?, 1, ?)'
);
const insertCheckin = db.prepare(
  `INSERT INTO checkins (program_id, trainer_id, checkin_date, exercise, sets, reps, pain_score, note, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
);

PATIENTS.forEach((p, idx) => {
  const pid = insertPatient.run(
    trainerId, p.name, p.gender, p.age, p.injury, p.color, iso(daysAgo(60 - idx * 2))
  ).lastInsertRowid;
  const progId = insertProgram.run(
    pid, p.stage, p.goal, p.planPerWeek, iso(daysAgo(40))
  ).lastInsertRowid;

  // 每人生成最近 5 周、约 2~4 次/周的历史打卡，疼痛整体呈下降趋势
  let checkinId = 0;
  for (let day = 35; day >= 1; day -= 2) {
    if ((day + idx) % 3 === 1) continue; // 制造不规则的训练频率
    const [exercise, sets, reps] = EXERCISE_POOL[(idx + checkinId) % EXERCISE_POOL.length];
    const trend = Math.max(0, Math.round(8 - (35 - day) * 0.18));
    const pain = Math.min(10, Math.max(0, trend + ((day * 7 + idx) % 3) - 1));
    const created = daysAgo(day, 9 + (checkinId % 3));
    insertCheckin.run(
      progId, trainerId, dateStr(created), exercise, sets, reps, pain,
      pain > 6 ? '疼痛较明显，已降低负荷' : '动作完成度良好', iso(created)
    );
    checkinId += 1;
  }
});

// 让第一个患者本周已有 2 次打卡，便于展示“本周完成次数”
const firstProgram = db.prepare('SELECT id FROM programs WHERE patient_id = 1').get();
for (let i = 0; i < 2; i++) {
  const d = daysAgo(2 + i * 2, 10);
  const [exercise, sets, reps] = EXERCISE_POOL[i];
  insertCheckin.run(
    firstProgram.id, trainerId, dateStr(d), exercise, sets, reps, 3 - i,
    '本周例行训练', iso(d)
  );
}

console.log(`种子数据完成：1 名训练师（${trainer.username} / ${trainer.password}），${PATIENTS.length} 名患者及历史打卡。`);
