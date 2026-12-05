import { db } from './db.js';

/**
 * 排程引擎
 * 规则:
 * 1. 同一疗程(course)的疗次按 session_no 严格有序, 一次只能排在同一天内移动
 * 2. 拖动/拉伸某疗次 -> 该疗程当天编号更大的后续疗次按 delta 整体顺延,
 *    顺延会跳过非工作时段(08:00-20:00), 超出当天则推到次日
 * 3. 同一治疗舱同一天时间重叠的疗次实时标记冲突(仅标记, 不阻止保存)
 */

export const WORK_START = 8 * 60;
export const WORK_END = 20 * 60;
export const SLOT = 20;

export function addMinutesClamped(startMin, delta, dateStr) {
  let min = startMin + delta;
  let dayOffset = 0;
  while (min >= WORK_END) { min -= (WORK_END - WORK_START); dayOffset++; }
  while (min < WORK_START) { min += (WORK_END - WORK_START); dayOffset--; }
  if (dayOffset === 0) return { date: dateStr, startMin: min };
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + dayOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return { date: `${y}-${m}-${day}`, startMin: min };
}

/** 计算同舱同日的重叠冲突，返回冲突 session id 集合 */
export function findConflicts(sessions) {
  const byCabin = new Map();
  for (const s of sessions) {
    if (s.status === 'cancelled') continue;
    const key = `${s.cabin_id}|${s.scheduled_date}`;
    if (!byCabin.has(key)) byCabin.set(key, []);
    byCabin.get(key).push(s);
  }
  const conflictIds = new Set();
  for (const list of byCabin.values()) {
    list.sort((a, b) => a.start_min - b.start_min);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (b.start_min >= a.start_min + a.duration_min) break;
        conflictIds.add(a.id).add(b.id);
      }
    }
  }
  return conflictIds;
}

/**
 * 移动/拉伸疗次并级联重算。
 * payload: { id, cabin_id?, start_min?, duration_min? }
 * 返回 { moved: [...更新后的疗次], conflicts: id[] }
 */
export function moveSession(payload) {
  const target = db.prepare('SELECT * FROM sessions WHERE id = ?').get(payload.id);
  if (!target) throw Object.assign(new Error('疗次不存在'), { status: 404 });

  const newCabin = payload.cabin_id ?? target.cabin_id;
  const newStart = payload.start_min ?? target.start_min;
  const newDuration = payload.duration_min ?? target.duration_min;

  if (newStart < WORK_START || newStart + newDuration > WORK_END) {
    throw Object.assign(new Error('超出工作时段 08:00–20:00'), { status: 400 });
  }

  // 同疗程、同天、编号更大的后续疗次（按编号升序）
  const followers = db.prepare(`
    SELECT * FROM sessions WHERE course_id = ? AND scheduled_date = ? AND session_no > ?
    ORDER BY session_no ASC`).all(target.course_id, target.scheduled_date, target.session_no);

  const deltaStart = newStart - target.start_min;
  const deltaDuration = newDuration - target.duration_min;

  const updates = [{
    id: target.id,
    cabin_id: newCabin,
    scheduled_date: target.scheduled_date,
    start_min: newStart,
    duration_min: newDuration,
  }];

  // 后续疗次: 起点顺延 deltaStart(+拉伸带来的尾部增量), 保持各自时长
  let prevEnd = newStart + newDuration;
  for (const f of followers) {
    let nextStart = f.start_min + deltaStart + deltaDuration;
    if (nextStart < prevEnd) nextStart = prevEnd; // 保证疗程内不重叠
    const moved = addMinutesClamped(nextStart, 0, f.scheduled_date);
    updates.push({
      id: f.id,
      cabin_id: f.cabin_id,
      scheduled_date: moved.date,
      start_min: moved.startMin,
      duration_min: f.duration_min,
    });
    prevEnd = moved.startMin + f.duration_min;
  }

  const tx = db.prepare(`UPDATE sessions SET cabin_id = ?, scheduled_date = ?,
    start_min = ?, duration_min = ? WHERE id = ?`);
  db.exec('BEGIN');
  try {
    for (const u of updates) tx.run(u.cabin_id, u.scheduled_date, u.start_min, u.duration_min, u.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  const daySessions = db.prepare(`SELECT * FROM sessions
    WHERE scheduled_date = ? AND status != 'cancelled'`).all(target.scheduled_date);
  const conflicts = [...findConflicts(daySessions)];
  const movedRows = db.prepare(`SELECT * FROM sessions WHERE id IN (${updates.map(() => '?').join(',')})`)
    .all(...updates.map(u => u.id));
  return { moved: movedRows, conflicts };
}

/** 剩余次数 = 总次数 - 已完成次数；跨月时月度表自动结转 */
export function remainingOfCourse(course) {
  const done = db.prepare(
    "SELECT COUNT(*) AS n FROM sessions WHERE course_id = ? AND status = 'completed'"
  ).get(course.id).n;
  return {
    course_id: course.id,
    total: course.total_sessions,
    completed: done,
    remaining: course.total_sessions - done,
  };
}
