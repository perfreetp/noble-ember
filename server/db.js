/**
 * SQLite 数据层(使用 Node 22+ 内置 node:sqlite,无需原生编译)。
 * 库文件:server/data/yearbook.db(首次启动自动建库并播种 12000 行)。
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { USERS, generateEntries } from './seed-data.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, 'data');
mkdirSync(DATA_DIR, { recursive: true });
export const DB_PATH = process.env.YB_DB_PATH || join(DATA_DIR, 'yearbook.db');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('chief','proofreader')),
      role_label TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      section TEXT NOT NULL,
      width REAL NOT NULL,
      height REAL NOT NULL,
      columns INTEGER NOT NULL,
      font_size REAL NOT NULL,
      line_height REAL NOT NULL,
      caption_chars INTEGER NOT NULL,
      status INTEGER NOT NULL DEFAULT 0,          -- 0 未核对 1 已提交
      assignee_id TEXT NOT NULL REFERENCES users(id),
      version INTEGER NOT NULL DEFAULT 1,          -- 乐观锁版本
      updated_by TEXT,
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_entries_assignee ON entries(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_entries_section ON entries(section);
    CREATE INDEX IF NOT EXISTS idx_entries_status ON entries(status);

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      user_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      row_count INTEGER NOT NULL,
      change_count INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'committed',   -- committed / rolled_back
      note TEXT,
      review_status TEXT NOT NULL DEFAULT 'pending', -- pending / approved / returned(主编终审)
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_note TEXT
    );

    CREATE TABLE IF NOT EXISTS change_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_id TEXT NOT NULL REFERENCES submissions(id),
      entry_id INTEGER NOT NULL,
      entry_name TEXT NOT NULL,
      field TEXT NOT NULL,
      field_label TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      conflict_resolution TEXT                     -- overwrite / keep_server / NULL
    );
    CREATE INDEX IF NOT EXISTS idx_logs_submission ON change_logs(submission_id);
    CREATE INDEX IF NOT EXISTS idx_logs_entry ON change_logs(entry_id);
    CREATE INDEX IF NOT EXISTS idx_logs_user ON change_logs(user_id);
  `);
}

export function seedIfEmpty() {
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (userCount === 0) {
    const insUser = db.prepare(
      'INSERT INTO users (id, username, password, name, role, role_label) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const u of USERS) insUser.run(u.id, u.username, u.password, u.name, u.role, u.roleLabel);
  }

  const entryCount = db.prepare('SELECT COUNT(*) AS n FROM entries').get().n;
  if (entryCount === 0) {
    const entries = generateEntries(Number(process.env.SEED_COUNT || 30000));
    const ins = db.prepare(`
      INSERT INTO entries
        (id, name, section, width, height, columns, font_size, line_height, caption_chars,
         status, assignee_id, version, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, NULL)
    `);
    try {
      db.exec('BEGIN');
      for (const e of entries) {
        ins.run(
          e.id, e.name, e.section, e.width, e.height, e.columns,
          e.fontSize, e.lineHeight, e.captionChars, e.status, e.assigneeId,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    console.log(`[db] 已播种 ${entries.length} 条版面核对清单`);
  }
}

/** 行映射为前端对象(驼峰) */
export function mapEntry(r) {
  return {
    id: r.id,
    name: r.name,
    section: r.section,
    width: r.width,
    height: r.height,
    columns: r.columns,
    fontSize: r.font_size,
    lineHeight: r.line_height,
    captionChars: r.caption_chars,
    status: r.status,
    assigneeId: r.assignee_id,
    version: r.version,
    updatedBy: r.updated_by,
    updatedAt: r.updated_at,
  };
}

const FIELD_COLUMN = {
  width: 'width',
  height: 'height',
  columns: 'columns',
  fontSize: 'font_size',
  lineHeight: 'line_height',
  captionChars: 'caption_chars',
};

export function getEntry(id) {
  return db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
}

export function listEntries({ userId, role, section, keyword, status } = {}) {
  const where = [];
  const args = [];
  if (role === 'proofreader') {
    where.push('assignee_id = ?');
    args.push(userId);
  }
  if (section) {
    where.push('section = ?');
    args.push(section);
  }
  if (keyword) {
    where.push('(name LIKE ? OR section LIKE ?)');
    const kw = `%${keyword}%`;
    args.push(kw, kw);
  }
  if (status !== undefined && status !== '' && status !== null) {
    where.push('status = ?');
    args.push(Number(status));
  }
  const sql = `SELECT * FROM entries ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id ASC`;
  return db.prepare(sql).all(...args).map(mapEntry);
}

export function listSections() {
  return db.prepare('SELECT section, COUNT(*) AS n FROM entries GROUP BY section ORDER BY MIN(id)').all();
}

export function getUserByLogin(username, password) {
  return db.prepare('SELECT * FROM users WHERE username = ? AND password = ?').get(username, password);
}

export function getUser(id) {
  return db.prepare('SELECT id, username, name, role, role_label FROM users WHERE id = ?').get(id);
}

/**
 * 提交一批改动(单事务)。
 * changes: [{ entryId, field, value, baseVersion }]
 * options.resolutions: { [entryId]: 'overwrite' | 'keep_server' } 冲突行的本人决定
 * 成功返回 { submission, applied:[...], conflicts:[] }
 * 发现冲突且未给决定 → 回滚并返回 { conflicts:[...] }(不写任何数据)。
 */
export function commitChanges(user, changes, resolutions = {}, note = null) {
  const now = new Date().toISOString();
  const submissionId = `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  db.exec('BEGIN');
  try {
    // 1) 逐行读取并做乐观锁冲突检测
    const planned = [];
    const conflicts = [];
    const touchedEntryIds = new Set();

    for (const ch of changes) {
      const col = FIELD_COLUMN[ch.field];
      if (!col) throw new Error(`未知字段 ${ch.field}`);
      const row = getEntry(ch.entryId);
      if (!row) throw new Error(`条目 ${ch.entryId} 不存在`);
      touchedEntryIds.add(ch.entryId);

      const resolution = resolutions[ch.entryId];
      if (row.version !== ch.baseVersion && resolution !== 'overwrite') {
        // 版本不一致 = 该行在本人加载后被别人改过
        const serverValue = row[col];
        conflicts.push({
          entryId: row.id,
          name: row.name,
          field: ch.field,
          fieldLabel: fieldLabelOf(ch.field),
          baseVersion: ch.baseVersion,
          serverVersion: row.version,
          baseValue: ch.baseValue ?? null,
          myValue: ch.value,
          serverValue: serverValue === null || serverValue === undefined ? null : Number(serverValue),
          serverUpdatedBy: row.updated_by,
          serverUpdatedAt: row.updated_at,
          serverStatus: row.status,
        });
        continue;
      }
      planned.push({ ch, col, row, resolution: resolution || null });
    }

    if (conflicts.length > 0) {
      db.exec('ROLLBACK');
      return { ok: false, conflicts };
    }

    // 2) 无冲突(或冲突行已决定覆盖)→ 写入提交单与流水
    const insSub = db.prepare(`
      INSERT INTO submissions (id, user_id, user_name, created_at, row_count, change_count, status, note)
      VALUES (?, ?, ?, ?, ?, ?, 'committed', ?)
    `);
    const rowCount = new Set(planned.map((p) => p.ch.entryId)).size;
    insSub.run(submissionId, user.id, user.name, now, rowCount, planned.length, note);

    const insLog = db.prepare(`
      INSERT INTO change_logs
        (submission_id, entry_id, entry_name, field, field_label, old_value, new_value,
         user_id, user_name, created_at, conflict_resolution)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // 按条目聚合本次写入(同一行可能改多个字段)
    const byEntry = new Map();
    for (const p of planned) {
      if (!byEntry.has(p.ch.entryId)) {
        byEntry.set(p.ch.entryId, { row: p.row, sets: [], logs: [], resolution: p.resolution });
      }
      const g = byEntry.get(p.ch.entryId);
      const oldVal = p.row[p.col];
      g.sets.push(`${p.col} = ?`);
      g.logs.push({ p, oldVal });
      if (p.resolution === 'overwrite') g.resolution = 'overwrite';
    }

    const applied = [];
    for (const [entryId, g] of byEntry) {
      const nextVersion = g.row.version + 1;
      g.sets.push('version = ?', 'status = 1', 'updated_by = ?', 'updated_at = ?');
      const setCols = g.sets.join(', ');
      const vals = [];
      for (const log of g.logs) vals.push(log.p.ch.value);
      vals.push(nextVersion, user.id, now);
      db.prepare(`UPDATE entries SET ${setCols} WHERE id = ?`).run(...vals, entryId);

      for (const log of g.logs) {
        insLog.run(
          submissionId,
          entryId,
          g.row.name,
          log.p.ch.field,
          fieldLabelOf(log.p.ch.field),
          String(log.oldVal ?? ''),
          String(log.p.ch.value),
          user.id,
          user.name,
          now,
          g.resolution,
        );
      }
      applied.push({ entryId, version: nextVersion });
    }

    db.exec('COMMIT');
    return {
      ok: true,
      submission: {
        id: submissionId,
        userId: user.id,
        userName: user.name,
        createdAt: now,
        rowCount,
        changeCount: planned.length,
      },
      applied,
    };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* 已回滚 */
    }
    throw err;
  }
}

function fieldLabelOf(key) {
  const map = {
    width: '版心宽(mm)', height: '版心高(mm)', columns: '栏数',
    fontSize: '字号(pt)', lineHeight: '行距(pt)', captionChars: '图注字数',
  };
  return map[key] || key;
}

/**
 * 模拟"别的校样员"在本人加载清单后修改若干行(用于演示冲突)。
 * 以另一名校对员身份写入,并推进 version。
 */
export function simulateOtherEdits(entryIds) {
  const others = USERS.filter((u) => u.role === 'proofreader');
  const now = new Date().toISOString();
  const results = [];
  db.exec('BEGIN');
  try {
    for (const id of entryIds) {
      const row = getEntry(id);
      if (!row) continue;
      // 用确定性方式挑字段与值,避免依赖随机数(服务端允许随机,这里用 Date 微调亦可)
      const alt = others.find((u) => u.id !== row.assignee_id) || others[0];
      const seq = row.version + id;
      const edits = [
        { col: 'font_size', field: 'fontSize', value: [9, 10.5, 12][seq % 3] },
        { col: 'columns', field: 'columns', value: 1 + (seq % 4) },
        { col: 'line_height', field: 'lineHeight', value: Math.round((13 + (seq % 8)) * 10) / 10 },
        { col: 'caption_chars', field: 'captionChars', value: (seq * 37) % 300 },
        { col: 'width', field: 'width', value: Math.round((145 + (seq % 12)) * 10) / 10 },
        { col: 'height', field: 'height', value: Math.round((220 + (seq % 18)) * 10) / 10 },
      ];
      const e = edits[id % edits.length];
      db.prepare(`
        UPDATE entries
        SET ${e.col} = ?, version = version + 1, status = 1, updated_by = ?, updated_at = ?
        WHERE id = ?
      `).run(e.value, alt.id, now, id);
      results.push({
        entryId: id,
        name: row.name,
        field: e.field,
        fieldLabel: fieldLabelOf(e.field),
        newValue: e.value,
        byUserId: alt.id,
        byUserName: alt.name,
        at: now,
        newVersion: row.version + 1,
      });
    }
    db.exec('COMMIT');
    return results;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** 提交记录列表(主编看全部;校对员只看自己) */
export function listSubmissions({ userId, role } = {}) {
  const sql = `
    SELECT s.*,
      (SELECT COUNT(*) FROM change_logs l WHERE l.submission_id = s.id) AS change_total,
      (SELECT COUNT(DISTINCT l.entry_id) FROM change_logs l WHERE l.submission_id = s.id) AS row_total,
      (SELECT COUNT(*) FROM change_logs l WHERE l.submission_id = s.id AND l.conflict_resolution = 'overwrite') AS overwrite_total
    FROM submissions s
    ${role === 'proofreader' ? 'WHERE s.user_id = ?' : ''}
    ORDER BY s.created_at DESC
    LIMIT 500
  `;
  const rows = role === 'proofreader' ? db.prepare(sql).all(userId) : db.prepare(sql).all();
  return rows.map((s) => ({
    id: s.id,
    userId: s.user_id,
    userName: s.user_name,
    createdAt: s.created_at,
    rowCount: s.row_count,
    changeCount: s.change_count,
    status: s.status,
    note: s.note,
    changeTotal: s.change_total,
    rowTotal: s.row_total,
    overwriteCount: s.overwrite_total || 0,
    reviewStatus: s.review_status,
    reviewedBy: s.reviewed_by,
    reviewedAt: s.reviewed_at,
    reviewNote: s.review_note,
  }));
}

/** 主编终审:通过 / 退回 */
export function reviewSubmission(id, chiefUser, decision, note = '') {
  const sub = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id);
  if (!sub) return null;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE submissions SET review_status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?
  `).run(decision === 'approved' ? 'approved' : 'returned', chiefUser.name, now, note || null, id);
  return getSubmissionDetail(id);
}

export function getSubmissionDetail(id) {
  const sub = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id);
  if (!sub) return null;
  const logs = db.prepare(`
    SELECT * FROM change_logs WHERE submission_id = ? ORDER BY id ASC
  `).all(id);
  return {
    submission: {
      id: sub.id,
      userId: sub.user_id,
      userName: sub.user_name,
      createdAt: sub.created_at,
      rowCount: sub.row_count,
      changeCount: sub.change_count,
      status: sub.status,
      note: sub.note,
      reviewStatus: sub.review_status,
      reviewedBy: sub.reviewed_by,
      reviewedAt: sub.reviewed_at,
      reviewNote: sub.review_note,
    },
    logs: logs.map((l) => ({
      id: l.id,
      entryId: l.entry_id,
      entryName: l.entry_name,
      field: l.field,
      fieldLabel: l.field_label,
      oldValue: l.old_value,
      newValue: l.new_value,
      userId: l.user_id,
      userName: l.user_name,
      createdAt: l.created_at,
      conflictResolution: l.conflict_resolution,
    })),
  };
}

/** 主编汇总统计 */
export function getSummary() {
  const total = db.prepare('SELECT COUNT(*) AS n FROM entries').get().n;
  const submitted = db.prepare('SELECT COUNT(*) AS n FROM entries WHERE status = 1').get().n;
  const pending = total - submitted;
  const subCount = db.prepare('SELECT COUNT(*) AS n FROM submissions').get().n;
  const changeCount = db.prepare('SELECT COUNT(*) AS n FROM change_logs').get().n;
  const reviewPending = db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE review_status = 'pending'").get().n;
  const reviewApproved = db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE review_status = 'approved'").get().n;
  const reviewReturned = db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE review_status = 'returned'").get().n;

  const bySection = db.prepare(`
    SELECT section, COUNT(*) AS total,
           SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS submitted
    FROM entries GROUP BY section ORDER BY MIN(id)
  `).all();

  const byUser = db.prepare(`
    SELECT u.id, u.name, u.role_label,
      COUNT(e.id) AS assigned,
      SUM(CASE WHEN e.status = 1 THEN 1 ELSE 0 END) AS done
    FROM users u LEFT JOIN entries e ON e.assignee_id = u.id
    WHERE u.role = 'proofreader'
    GROUP BY u.id ORDER BY u.id
  `).all();

  const recent = db.prepare(`
    SELECT s.id, s.user_name, s.created_at, s.row_count, s.change_count
    FROM submissions s ORDER BY s.created_at DESC LIMIT 8
  `).all();

  // 最近改动流水(跨提交,便于主编看"谁在什么时候改过哪些行")
  const recentLogs = db.prepare(`
    SELECT l.entry_id, l.entry_name, l.field_label, l.old_value, l.new_value,
           l.user_name, l.created_at, l.conflict_resolution, l.submission_id
    FROM change_logs l ORDER BY l.id DESC LIMIT 30
  `).all();

  return {
    total, submitted, pending, subCount, changeCount,
    reviewPending, reviewApproved, reviewReturned,
    bySection: bySection.map((s) => ({ section: s.section, total: s.total, submitted: s.submitted })),
    byUser: byUser.map((u) => ({ id: u.id, name: u.name, roleLabel: u.role_label, assigned: u.assigned, done: u.done })),
    recent: recent.map((s) => ({
      id: s.id, userName: s.user_name, createdAt: s.created_at,
      rowCount: s.row_count, changeCount: s.change_count,
    })),
    recentLogs: recentLogs.map((l) => ({
      entryId: l.entry_id, entryName: l.entry_name, fieldLabel: l.field_label,
      oldValue: l.old_value, newValue: l.new_value, userName: l.user_name,
      createdAt: l.created_at, conflictResolution: l.conflict_resolution, submissionId: l.submission_id,
    })),
  };
}
