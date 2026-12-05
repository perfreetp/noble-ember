import { db, migrate } from './db.js';

const PARTS = ['面部', '颈部', '躯干', '双臂', '双手', '双下肢', '头皮', '背部'];
const MODALITIES = ['NB-UVB', 'UVA1', '308准分子', '全身UVB'];
const DIAGNOSES = ['寻常型银屑病', '白癜风', '特应性皮炎', '蕈样肉芽肿', '硬皮病', '湿疹'];
const SURNAMES = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林'];
const GIVEN = ['伟', '芳', '娜', '敏', '静', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超', '霞', '平', '刚', '桂英', '志强'];

function pick(arr, i) { return arr[i % arr.length]; }
function pad(n) { return String(n).padStart(2, '0'); }
function dateStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function monthStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }

// 确定性伪随机，保证每次种子数据可复现
let seed = 20261206;
function rnd() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}
function rint(max) { return Math.floor(rnd() * max); }

function photoSvg(pid, idx) {
  const hue = (pid * 37 + idx * 61) % 360;
  const spots = Array.from({ length: 4 + (idx % 3) }, (_, k) => {
    const cx = 20 + ((pid * 13 + k * 47) % 260);
    const cy = 20 + ((pid * 29 + k * 31) % 160);
    const r = 6 + ((pid + k) % 10);
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="hsla(${hue},55%,55%,0.55)"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">
<rect width="300" height="200" fill="hsl(${hue},28%,88%)"/>
${spots}
<text x="8" y="192" font-size="11" fill="#666">P${pid}-${idx} 皮损记录(示意图)</text>
</svg>`;
}

migrate();
db.exec('DELETE FROM photos; DELETE FROM daily_summaries; DELETE FROM monthly_remaining; DELETE FROM sessions; DELETE FROM courses; DELETE FROM patients; DELETE FROM cabins; DELETE FROM users;');
db.exec("DELETE FROM sqlite_sequence WHERE name IN ('users','cabins','patients','courses','sessions','monthly_remaining','daily_summaries','photos');");

const insUser = db.prepare('INSERT INTO users (username,name,role) VALUES (?,?,?)');
const insCabin = db.prepare('INSERT INTO cabins (name,device_type,wavelength_nm) VALUES (?,?,?)');
const insPatient = db.prepare('INSERT INTO patients (code,name,gender,age,diagnosis,attending_doctor_id) VALUES (?,?,?,?,?,?)');
const insCourse = db.prepare('INSERT INTO courses (patient_id,body_part,modality,total_sessions,start_month,dose_mj,reaction_threshold) VALUES (?,?,?,?,?,?,?)');
const insSession = db.prepare(`INSERT INTO sessions
  (course_id,patient_id,cabin_id,session_no,scheduled_date,start_min,duration_min,status,actual_dose_mj,reaction_grade,completed_at,note)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
const insRemain = db.prepare('INSERT INTO monthly_remaining (course_id,month,planned_sessions,carried_in) VALUES (?,?,?,?)');
const insPhoto = db.prepare('INSERT INTO photos (patient_id,taken_on,caption,svg) VALUES (?,?,?,?)');

// 用户：管理员 / 两名技师 / 两名医生
insUser.run('admin', '系统管理员', 'admin');
insUser.run('tech01', '陈技师', 'technician');
insUser.run('tech02', '林技师', 'technician');
const doctorIds = [];
doctorIds.push(Number(insUser.run('doc01', '王医生', 'doctor').lastInsertRowid));
doctorIds.push(Number(insUser.run('doc02', '赵医生', 'doctor').lastInsertRowid));

// 治疗舱
const cabins = [
  ['1号舱', '全身NB-UVB舱', 311],
  ['2号舱', '全身NB-UVB舱', 311],
  ['3号舱', 'UVA1舱', 365],
  ['4号舱', '半身UVB舱', 311],
  ['5号舱', '308准分子仪', 308],
  ['6号舱', '308准分子仪', 308],
];
const cabinIds = cabins.map(([n, t, w]) => Number(insCabin.run(n, t, w).lastInsertRowid));

const today = new Date();
today.setHours(0, 0, 0, 0);
const dates = Array.from({ length: 3 }, (_, i) => {
  const d = new Date(today);
  d.setDate(d.getDate() + i - 1); // 昨天/今天/明天
  return d;
});
const WORK_START = 8 * 60;       // 08:00
const WORK_END = 20 * 60;        // 20:00
const SLOT = 20;
const SLOTS_PER_DAY = (WORK_END - WORK_START) / SLOT; // 36

// 每个舱、每天的槽位游标（确定性轮转，保证六舱三天均匀有数据）
const nextSlot = new Map();
for (const cid of cabinIds) {
  for (const d of dates) nextSlot.set(`${cid}|${dateStr(d)}`, 0);
}

function findSlot(cabinId, dateKey) {
  const key = `${cabinId}|${dateKey}`;
  const s = nextSlot.get(key);
  if (s >= SLOTS_PER_DAY) return -1;
  // 留出约 8% 的空隙，模拟真实排程不连续
  nextSlot.set(key, s + 1 + (s % 7 === 3 ? 1 : 0));
  return s;
}

let sessionCount = 0;
const PATIENT_COUNT = 48;

for (let p = 1; p <= PATIENT_COUNT; p++) {
  const name = pick(SURNAMES, p * 3) + pick(GIVEN, p * 7);
  const pid = Number(insPatient.run(
    `P${String(1000 + p)}`, name, p % 2 ? '男' : '女',
    18 + rint(60), pick(DIAGNOSES, p), doctorIds[p % 2]
  ).lastInsertRowid);

  // 每名患者 1~2 个部位疗程
  const courseCount = 1 + (p % 3 === 0 ? 1 : 0);
  for (let c = 0; c < courseCount; c++) {
    const part = pick(PARTS, p * 2 + c * 5);
    const total = 8 + rint(18); // 8~25 次
    const dose = 300 + rint(9) * 100;
    const threshold = 1 + rint(2); // 反应阈值 1~2 级
    const courseId = Number(insCourse.run(
      pid, part, pick(MODALITIES, p + c), total, monthStr(dates[0]), dose, threshold
    ).lastInsertRowid);

    // 疗程疗次分布在 3 天内，顺序编号（同一疗程严格按次数先后）
    const perDay = Math.ceil(total / 3);
    let no = 1;
    for (let di = 0; di < 3 && no <= total; di++) {
      const day = dates[di];
      const dayCount = Math.min(perDay, total - no + 1);
      for (let k = 0; k < dayCount && no <= total; k++) {
        const cabinId = cabinIds[(p + c + di) % cabinIds.length];
        const slot = findSlot(cabinId, dateStr(day));
        if (slot < 0) continue;
        const isPast = di === 0; // 昨天的全部已完成
        const status = isPast ? 'completed' : 'scheduled';
        const reaction = isPast ? rint(4) : null;
        const actualDose = isPast ? dose + (rint(5) - 2) * 50 : null;
        insSession.run(
          courseId, pid, cabinId, no, dateStr(day),
          WORK_START + slot * SLOT, SLOT, status,
          actualDose, reaction,
          isPast ? `${dateStr(day)} ${pad(8 + (slot % 10))}:${slot % 2 ? '20' : '00'}:00` : null,
          isPast && reaction >= threshold ? '反应偏高，已复核并下调下次剂量' : null
        );
        no++;
        sessionCount++;
      }
    }

    // 月度结转表：起始月计划数 + 次月结转行
    const firstMonth = monthStr(dates[0]);
    const next = new Date(dates[0]);
    next.setMonth(next.getMonth() + 1);
    insRemain.run(courseId, firstMonth, Math.ceil(total / 2), 0);
    insRemain.run(courseId, monthStr(next), total - Math.ceil(total / 2), Math.ceil(total / 2));

    // 皮损照片（SVG 占位，接口以 data URI 返回）
    // 前两名患者给足 8 张, 用于验证长图墙的视口懒加载; 其余 2~3 张
    const photoCount = p <= 2 ? 8 : 2 + (p % 2);
    for (let k = 0; k < photoCount; k++) {
      const d = new Date(today);
      d.setDate(d.getDate() - rint(20));
      insPhoto.run(pid, dateStr(d), `${part}治疗前/中记录 ${k + 1}`, photoSvg(pid, k));
    }
  }
}

// 故意在今天制造两处同舱时间重叠，供前端实时冲突标红演示
const todayKey = dateStr(today);
const busyCabins = db.prepare(`SELECT cabin_id FROM sessions WHERE scheduled_date = ?
  GROUP BY cabin_id ORDER BY cabin_id LIMIT 2`).all(todayKey);
const anyCourse = db.prepare('SELECT id, patient_id FROM courses ORDER BY id LIMIT 2').all();
busyCabins.forEach(({ cabin_id }, i) => {
  const target = db.prepare(`SELECT id, start_min FROM sessions WHERE scheduled_date = ? AND cabin_id = ?
    ORDER BY start_min LIMIT 1`).get(todayKey, cabin_id);
  if (!target) return;
  const c = anyCourse[i];
  db.prepare(`INSERT INTO sessions
    (course_id,patient_id,cabin_id,session_no,scheduled_date,start_min,duration_min,status)
    VALUES (?,?,?,99,?,?,20,'scheduled')`)
    .run(c.id, c.patient_id, cabin_id, todayKey, target.start_min);
  sessionCount++;
});

console.log(`seed done: ${sessionCount} sessions, ${PATIENT_COUNT} patients, ${cabins.length} cabins`);
