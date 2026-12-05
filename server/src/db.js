/**
 * SQLite 数据访问层。
 * 使用 Node 内置 node:sqlite（Node >= 22.5 实验内置，26 已稳定可用），
 * 无需 better-sqlite3 等原生编译依赖。
 */
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'rehab.sqlite'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS trainers (
  id          INTEGER PRIMARY KEY,
  username    TEXT NOT NULL UNIQUE,
  password    TEXT NOT NULL,              -- 演示环境明文，生产应哈希
  name        TEXT NOT NULL,
  title       TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patients (
  id          INTEGER PRIMARY KEY,
  trainer_id  INTEGER NOT NULL REFERENCES trainers(id),
  name        TEXT NOT NULL,
  gender      TEXT NOT NULL,
  age         INTEGER NOT NULL,
  injury      TEXT NOT NULL,              -- 损伤部位/诊断
  avatar_color TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS programs (
  id              INTEGER PRIMARY KEY,
  patient_id      INTEGER NOT NULL UNIQUE REFERENCES patients(id),
  stage           TEXT NOT NULL,          -- 康复阶段
  goal            TEXT NOT NULL,
  plan_per_week   INTEGER NOT NULL,       -- 计划每周训练次数
  version         INTEGER NOT NULL DEFAULT 1,  -- 乐观锁版本号
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS checkins (
  id          INTEGER PRIMARY KEY,
  program_id  INTEGER NOT NULL REFERENCES programs(id),
  trainer_id  INTEGER NOT NULL REFERENCES trainers(id),
  checkin_date TEXT NOT NULL,             -- 训练日期 YYYY-MM-DD
  exercise    TEXT NOT NULL,              -- 动作名称
  sets        INTEGER NOT NULL CHECK (sets > 0),
  reps        INTEGER NOT NULL CHECK (reps > 0),
  pain_score  INTEGER NOT NULL CHECK (pain_score BETWEEN 0 AND 10),
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkins_program_date ON checkins(program_id, checkin_date);

-- 刷新令牌（白名单，服务端可主动撤销；旋转式，每次 refresh 旧 jti 作废）
CREATE TABLE IF NOT EXISTS refresh_tokens (
  jti         TEXT PRIMARY KEY,
  trainer_id  INTEGER NOT NULL REFERENCES trainers(id),
  expires_at  INTEGER NOT NULL,
  revoked     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

-- 已注销的访问令牌黑名单（未过期就退出登录时，令其立即失效）
CREATE TABLE IF NOT EXISTS revoked_access (
  jti        TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
`);

// 周期性清理过期令牌行，防止表无限增长
setInterval(() => {
  try {
    const now = Date.now();
    db.prepare('DELETE FROM refresh_tokens WHERE expires_at < ?').run(now);
    db.prepare('DELETE FROM revoked_access WHERE expires_at < ?').run(now);
  } catch { /* 忽略清理错误 */ }
}, 10 * 60 * 1000).unref();

module.exports = { db };
