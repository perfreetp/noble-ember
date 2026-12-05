/**
 * SQLite 数据层（Node 内置 node:sqlite，无需原生编译依赖）。
 * 数据库文件：server/data/patrol.db（可用 PATROL_DB 环境变量覆盖，供自动化测试）。
 * 照片以 BLOB 直接落库；结构化数据全部在 SQLite 表中。
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAMP_POINTS, CAMP_USERS, resolveShiftWindow, buildShiftSchedule } from '../shared/camp.mjs';
import { renderScenePhoto } from '../shared/png-paint.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.PATROL_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = process.env.PATROL_DB || path.join(DATA_DIR, 'patrol.db');
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  team TEXT,
  shift_type TEXT,
  code TEXT NOT NULL,
  title TEXT
);

CREATE TABLE IF NOT EXISTS points (
  id TEXT PRIMARY KEY,
  code TEXT,
  name TEXT NOT NULL,
  category TEXT,
  seq INTEGER NOT NULL,
  wall_seq INTEGER,
  x REAL NOT NULL,
  y REAL NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  desc TEXT
);

CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  anchored INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shift_points (
  shift_id TEXT NOT NULL,
  point_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  scheduled_at TEXT NOT NULL,
  PRIMARY KEY (shift_id, point_id)
);

CREATE TABLE IF NOT EXISTS checkins (
  id TEXT PRIMARY KEY,
  client_id TEXT UNIQUE,
  shift_id TEXT NOT NULL,
  point_id TEXT NOT NULL,
  sentinel_id TEXT NOT NULL,
  sentinel_name TEXT NOT NULL,
  lat REAL,
  lng REAL,
  accuracy REAL,
  location_source TEXT,
  checkin_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  photo BLOB,
  photo_type TEXT,
  photo_size INTEGER,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'valid',   -- valid | pending_conflict | superseded | discarded | merged
  merge_info TEXT,
  conflict_id TEXT,
  device TEXT
);
CREATE INDEX IF NOT EXISTS idx_checkins_shift_point ON checkins(shift_id, point_id, status);
CREATE INDEX IF NOT EXISTS idx_checkins_sentinel ON checkins(sentinel_id);

CREATE TABLE IF NOT EXISTS conflicts (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL,
  point_id TEXT NOT NULL,
  incoming_id TEXT NOT NULL,
  existing_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',   -- open | resolved
  resolution TEXT,                       -- keep_local | keep_remote | merge
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_conflicts_status ON conflicts(status);

CREATE TABLE IF NOT EXISTS alarms (
  id TEXT PRIMARY KEY,
  client_id TEXT UNIQUE,
  type TEXT NOT NULL,
  level TEXT NOT NULL,
  location TEXT,
  point_id TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open',    -- open | processing | resolved
  reporter_id TEXT,
  reporter_name TEXT,
  assignee_id TEXT,
  assignee_name TEXT,
  result TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS handovers (
  id TEXT PRIMARY KEY,
  client_id TEXT UNIQUE,
  shift_id TEXT,
  from_id TEXT,
  from_name TEXT,
  to_id TEXT,
  to_name TEXT,
  equipment TEXT,
  issues TEXT,
  summary TEXT,
  stats_json TEXT,
  signature_png BLOB,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);
`);

export function uid(prefix = '') {
  const rand = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
  return prefix ? `${prefix}${rand}` : rand;
}

function nowIso() {
  return new Date().toISOString();
}

/** 种子用户与点位（幂等） */
function seedCatalog() {
  const insUser = db.prepare(`INSERT OR IGNORE INTO users (id,name,role,team,shift_type,code,title)
    VALUES (?,?,?,?,?,?,?)`);
  for (const u of CAMP_USERS) insUser.run(u.id, u.name, u.role, u.team, u.shiftType, u.code, u.title);

  const insPoint = db.prepare(`INSERT OR IGNORE INTO points
    (id,code,name,category,seq,wall_seq,x,y,lat,lng,desc) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  for (const p of CAMP_POINTS) {
    insPoint.run(p.id, p.code, p.name, p.category, p.seq, p.wallSeq ?? null, p.x, p.y, p.lat, p.lng, p.desc);
  }
}

/**
 * 确保某个班次存在并生成点位计划。
 * 当前班次使用“演示锚定”时间，让漏打/到期状态在任意启动时刻都可演示。
 */
export function ensureShift(shiftWindow, { demoAnchor = false, seedDemoData = false } = {}) {
  let shift = db.prepare('SELECT * FROM shifts WHERE id=?').get(shiftWindow.id);
  if (!shift) {
    db.prepare(`INSERT INTO shifts (id,date_key,type,title,start_at,end_at,anchored,created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(
      shiftWindow.id, shiftWindow.dateKey, shiftWindow.type, shiftWindow.title,
      shiftWindow.startIso, shiftWindow.endIso, demoAnchor ? 1 : 0, nowIso(),
    );
    const schedule = buildShiftSchedule(shiftWindow.startIso, new Date(), { demoAnchor });
    const insSP = db.prepare('INSERT INTO shift_points (shift_id,point_id,seq,scheduled_at) VALUES (?,?,?,?)');
    for (const s of schedule) insSP.run(shiftWindow.id, s.pointId, s.seq, s.scheduledAt);
    shift = db.prepare('SELECT * FROM shifts WHERE id=?').get(shiftWindow.id);
  }
  if (seedDemoData) seedDemoCheckins(shift);
  return shift;
}

/**
 * 种子：另一名哨兵（李军 S002）已在 P01 东门、P04 北围墙中段打卡，
 * 带生成的现场照片 —— 王强（S001）对同点位打卡同步时会产生两条冲突。
 * 同时种子 3 条报警与 1 条历史交接记录。
 */
function seedDemoCheckins(shift) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM checkins WHERE shift_id=?').get(shift.id).n;
  if (count > 0) return;

  const sp = (pointId) => db.prepare('SELECT * FROM shift_points WHERE shift_id=? AND point_id=?').get(shift.id, pointId);
  const seedOne = (pointId, kind, minutesAfter) => {
    const plan = sp(pointId);
    const at = new Date(new Date(plan.scheduled_at).getTime() + minutesAfter * 60000);
    const photo = renderScenePhoto(kind);
    const p = CAMP_POINTS.find((x) => x.id === pointId);
    const id = uid('ck-');
    db.prepare(`INSERT INTO checkins
      (id,client_id,shift_id,point_id,sentinel_id,sentinel_name,lat,lng,accuracy,location_source,
       checkin_at,received_at,photo,photo_type,photo_size,note,status,device)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, `seed-${shift.id}-${pointId}`, shift.id, pointId, 'S002', '李军',
      p.lat + 0.00002, p.lng - 0.00001, 12, 'gps',
      at.toISOString(), nowIso(), photo, 'image/png', photo.length,
      kind === 0 ? '东门人车正常，道闸与监控在线。' : '北围墙巡查正常，红外对射无报警。',
      'valid', 'seed-device',
    );
  };
  seedOne('P01', 0, 2);
  seedOne('P04', 1, 3);

  // 报警种子（时间相对当前，保证列表鲜活）
  const alarmIns = db.prepare(`INSERT OR IGNORE INTO alarms
    (id,client_id,type,level,location,point_id,description,status,reporter_id,reporter_name,assignee_id,assignee_name,result,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const t = Date.now();
  const iso = (minAgo) => new Date(t - minAgo * 60000).toISOString();
  alarmIns.run('alarm-seed-1', 'seed-alarm-1', '周界越界', 'high', '东北角楼（P03）', 'P03',
    '红外对射连续触发 3 次，热成像疑似人员靠近围墙，已通知就近哨兵前往核查。',
    'open', 'SYS', '周界报警系统', null, null, null, iso(38), iso(38));
  alarmIns.run('alarm-seed-2', 'seed-alarm-2', '设备故障', 'medium', '变电所（P08）', 'P08',
    'P08 点位摄像头画面离线，交换机心跳正常，需现场检查供电与接线。',
    'processing', 'SYS', '设备监测', 'S001', '王强', null, iso(95), iso(20));
  alarmIns.run('alarm-seed-3', 'seed-alarm-3', '可疑人员', 'medium', '南门哨位（P11）', 'P11',
    '南门外侧发现无登记车辆停留，已劝离并记录车牌。',
    'resolved', 'S002', '李军', 'S002', '李军',
    '已到场核查，车辆为附近施工队临时停靠，登记后劝离，现场无异常。', iso(200), iso(150));

  // 历史交接班记录（昨天白班 → 夜班）
  const sig = renderScenePhoto(2, 200, 80);
  db.prepare(`INSERT OR IGNORE INTO handovers
    (id,client_id,shift_id,from_id,from_name,to_id,to_name,equipment,issues,summary,stats_json,signature_png,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    'ho-seed-1', 'seed-ho-1', shift.id.replace('-night', '-day'), 'S001', '王强', 'S003', '陈晨',
    JSON.stringify([{ name: '对讲机', count: 2, ok: true }, { name: '巡更棒', count: 1, ok: true }, { name: '强光手电', count: 2, ok: true }, { name: '防暴叉', count: 1, ok: true }]),
    '东北角红外对射偶有误报（野猫），已在报警本登记；P08 摄像头待维修。',
    '白班 12 个点位全部按序打卡完成，无冲突遗留；装备齐全。',
    JSON.stringify({ total: 12, done: 12, missed: 0, conflicts: 0 }),
    sig, iso(60 * 10),
  );
}

/** 首次启动引导：目录 + 当前演示班次 + 种子 */
export function bootstrap() {
  seedCatalog();
  const win = resolveShiftWindow(new Date());
  const shift = ensureShift(win, { demoAnchor: true, seedDemoData: true });
  db.prepare('INSERT OR REPLACE INTO meta (k,v) VALUES (?,?)').run('booted_at', nowIso());
  return shift;
}

export { nowIso };
