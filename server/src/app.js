import express from 'express';
import { db, migrate } from './db.js';
import { findConflicts, moveSession, remainingOfCourse, WORK_START, WORK_END } from './schedule.js';

migrate();

const app = express();
app.use(express.json({ limit: '2mb' }));

// ---------- 极简 mock 鉴权: 登录发 token, 之后 Authorization: Bearer ----------
const TOKENS = new Map();

function auth(roles) {
  return (req, res, next) => {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const user = TOKENS.get(token);
    if (!user) return res.status(401).json({ error: '未登录或登录已过期' });
    if (roles && !roles.includes(user.role)) {
      return res.status(403).json({ error: '当前角色无权访问该功能' });
    }
    req.user = user;
    next();
  };
}

app.post('/api/auth/login', (req, res) => {
  const { username } = req.body || {};
  const user = db.prepare('SELECT id, username, name, role FROM users WHERE username = ?').get(username);
  if (!user) return res.status(401).json({ error: '用户名不存在，可用 admin / tech01 / doc01' });
  const token = Buffer.from(`${user.id}:${Date.now()}:${Math.random()}`).toString('base64url');
  TOKENS.set(token, user);
  res.json({ token, user });
});

app.get('/api/auth/me', auth(), (req, res) => res.json(req.user));

// ---------- 基础资料 ----------
app.get('/api/cabins', auth(), (req, res) => {
  res.json(db.prepare('SELECT * FROM cabins WHERE active = 1 ORDER BY id').all());
});

app.get('/api/patients', auth(), (req, res) => {
  const { q, doctor_id } = req.query;
  let sql = `SELECT p.*, u.name AS doctor_name FROM patients p
    LEFT JOIN users u ON u.id = p.attending_doctor_id WHERE 1=1`;
  const args = [];
  if (q) { sql += ' AND (p.name LIKE ? OR p.code LIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
  if (doctor_id) { sql += ' AND p.attending_doctor_id = ?'; args.push(doctor_id); }
  sql += ' ORDER BY p.id LIMIT 200';
  res.json(db.prepare(sql).all(...args));
});

// ---------- 排程: 按天取全部疗次(含冲突标记) ----------
app.get('/api/schedules', auth(), (req, res) => {
  const date = req.query.date;
  if (!date) return res.status(400).json({ error: '缺少 date 参数 (YYYY-MM-DD)' });
  const rows = db.prepare(`
    SELECT s.*, p.name AS patient_name, p.code AS patient_code,
           c.body_part, c.modality, c.reaction_threshold, c.dose_mj AS planned_dose
    FROM sessions s
    JOIN patients p ON p.id = s.patient_id
    JOIN courses c ON c.id = s.course_id
    WHERE s.scheduled_date = ?
    ORDER BY s.cabin_id, s.start_min`).all(date);
  const conflicts = [...findConflicts(rows)];
  res.json({
    work_start: WORK_START,
    work_end: WORK_END,
    sessions: rows.map(r => ({ ...r, conflict: conflicts.includes(r.id) })),
  });
});

// 拖动/拉伸 -> 级联顺延重算
app.put('/api/sessions/:id/move', auth(['admin', 'technician']), (req, res) => {
  try {
    const result = moveSession({ id: Number(req.params.id), ...req.body });
    res.json(result);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// ---------- 执行记录: 技师填剂量 + 反应分级 ----------
app.put('/api/sessions/:id/execute', auth(['admin', 'technician']), (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: '疗次不存在' });
  const { actual_dose_mj, reaction_grade, note } = req.body || {};
  if (actual_dose_mj == null || reaction_grade == null) {
    return res.status(400).json({ error: '请填写本次照射剂量和皮肤反应分级' });
  }
  const course = db.prepare('SELECT reaction_threshold FROM courses WHERE id = ?').get(row.course_id);
  const needsReview = Number(reaction_grade) > course.reaction_threshold;
  db.prepare(`UPDATE sessions SET status = 'completed', actual_dose_mj = ?, reaction_grade = ?,
    note = ?, completed_at = datetime('now','localtime') WHERE id = ?`)
    .run(actual_dose_mj, reaction_grade, note ?? null, id);

  // 跨月剩余次数自动结转: 完成时间落在新月份而该月无计划行 -> 自动建结转行
  const doneMonth = new Date().toISOString().slice(0, 7);
  const row2 = db.prepare('SELECT * FROM monthly_remaining WHERE course_id = ? AND month = ?')
    .get(row.course_id, doneMonth);
  if (!row2) {
    const rem = remainingOfCourse(course);
    const last = db.prepare('SELECT * FROM monthly_remaining WHERE course_id = ? ORDER BY month DESC LIMIT 1')
      .get(row.course_id);
    db.prepare('INSERT INTO monthly_remaining (course_id, month, planned_sessions, carried_in) VALUES (?,?,?,?)')
      .run(row.course_id, doneMonth, rem.remaining, last ? last.planned_sessions : 0);
  }

  const updated = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  res.json({ session: updated, needs_review: needsReview, threshold: course.reaction_threshold });
});

// ---------- 患者详情: 疗程 + 剩余次数(跨月自动结转) ----------
app.get('/api/patients/:id/courses', auth(), (req, res) => {
  const pid = Number(req.params.id);
  const courses = db.prepare('SELECT * FROM courses WHERE patient_id = ? ORDER BY id').all(pid);
  const result = courses.map(c => {
    const rem = remainingOfCourse(c);
    const months = db.prepare('SELECT * FROM monthly_remaining WHERE course_id = ? ORDER BY month').all(c.id);
    return { ...c, ...rem, monthly: months };
  });
  res.json(result);
});

// ---------- 皮损照片: data URI, 配合前端视口懒加载 ----------
app.get('/api/patients/:id/photos', auth(), (req, res) => {
  const rows = db.prepare('SELECT id, patient_id, taken_on, caption, svg FROM photos WHERE patient_id = ? ORDER BY taken_on DESC')
    .all(Number(req.params.id));
  res.json(rows.map(r => ({
    id: r.id,
    patient_id: r.patient_id,
    taken_on: r.taken_on,
    caption: r.caption,
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svg)}`,
  })));
});

// ---------- 当日排程汇总提交 ----------
app.post('/api/daily-summaries', auth(['admin', 'technician']), (req, res) => {
  const date = req.body?.date || new Date().toISOString().slice(0, 10);
  const rows = db.prepare('SELECT * FROM sessions WHERE scheduled_date = ?').all(date);
  const completed = rows.filter(r => r.status === 'completed');
  const flagged = completed.filter(r => {
    const c = db.prepare('SELECT reaction_threshold FROM courses WHERE id = ?').get(r.course_id);
    return c && r.reaction_grade > c.reaction_threshold;
  });
  const payload = {
    summary_date: date,
    submitted_by: req.user.id,
    total_sessions: rows.length,
    completed_sessions: completed.length,
    cancelled_sessions: rows.filter(r => r.status === 'cancelled').length,
    flagged_sessions: flagged.length,
    total_dose_mj: completed.reduce((s, r) => s + (r.actual_dose_mj || 0), 0),
    note: req.body?.note ?? null,
  };
  db.prepare(`INSERT INTO daily_summaries
    (summary_date,submitted_by,total_sessions,completed_sessions,cancelled_sessions,flagged_sessions,total_dose_mj,note)
    VALUES (@summary_date,@submitted_by,@total_sessions,@completed_sessions,@cancelled_sessions,@flagged_sessions,@total_dose_mj,@note)
    ON CONFLICT(summary_date) DO UPDATE SET
      submitted_by=excluded.submitted_by, total_sessions=excluded.total_sessions,
      completed_sessions=excluded.completed_sessions, cancelled_sessions=excluded.cancelled_sessions,
      flagged_sessions=excluded.flagged_sessions, total_dose_mj=excluded.total_dose_mj,
      note=excluded.note, submitted_at=datetime('now','localtime')`).run(payload);
  const summary = db.prepare('SELECT * FROM daily_summaries WHERE summary_date = ?').get(date);
  res.json(summary);
});

app.get('/api/daily-summaries', auth(['admin', 'technician']), (req, res) => {
  res.json(db.prepare('SELECT ds.*, u.name AS submitted_by_name FROM daily_summaries ds LEFT JOIN users u ON u.id = ds.submitted_by ORDER BY summary_date DESC LIMIT 60').all());
});

// ---------- 管理员: 各舱占用 + 患者剩余次数 ----------
app.get('/api/admin/occupancy', auth(['admin']), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const cabins = db.prepare('SELECT * FROM cabins ORDER BY id').all();
  const rows = db.prepare(`SELECT cabin_id,
      COUNT(*) AS total,
      SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status='scheduled' THEN 1 ELSE 0 END) AS scheduled,
      COALESCE(SUM(duration_min),0) AS used_minutes
    FROM sessions WHERE scheduled_date = ? GROUP BY cabin_id`).all(date);
  const byCabin = new Map(rows.map(r => [r.cabin_id, r]));
  const capacity = WORK_END - WORK_START;
  res.json(cabins.map(c => {
    const r = byCabin.get(c.id) || { total: 0, completed: 0, scheduled: 0, used_minutes: 0 };
    return { ...c, ...r, occupancy_rate: Math.min(1, r.used_minutes / capacity) };
  }));
});

app.get('/api/admin/remaining', auth(['admin']), (req, res) => {
  const courses = db.prepare(`SELECT c.*, p.name AS patient_name, p.code AS patient_code
    FROM courses c JOIN patients p ON p.id = c.patient_id ORDER BY c.id`).all();
  res.json(courses.map(c => ({ ...c, ...remainingOfCourse(c) })));
});

// ---------- 医生: 只看自己患者当天排程与反应记录 ----------
app.get('/api/doctor/today', auth(['doctor']), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const rows = db.prepare(`
    SELECT s.*, p.name AS patient_name, p.code AS patient_code,
           c.body_part, c.modality, c.reaction_threshold, ca.name AS cabin_name
    FROM sessions s
    JOIN patients p ON p.id = s.patient_id
    JOIN courses c ON c.id = s.course_id
    JOIN cabins ca ON ca.id = s.cabin_id
    WHERE s.scheduled_date = ? AND p.attending_doctor_id = ?
    ORDER BY s.start_min`).all(date, req.user.id);
  res.json(rows);
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: '服务器内部错误' });
});

const PORT = process.env.PORT || 4301;
app.listen(PORT, () => console.log(`phototherapy API on http://localhost:${PORT}`));
