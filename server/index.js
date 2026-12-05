/**
 * 营区巡更 —— 本地模拟接口服务（Node + Express + SQLite）。
 *
 * 启动：npm start            （HTTP  :8080，HTTPS :8443 自签证书，供手机 GPS/SW）
 * 开发：npm run dev          （另起 Vite :5173，/api 代理到 :8080）
 *
 * 主要接口：
 *   GET  /api/version                 版本协商（本地缓存版本号比对）
 *   POST /api/auth/login              模拟登录（工号 + 口令 1234）
 *   GET  /api/users                   哨兵/值班员名册
 *   GET  /api/shift/current           当前班次 + 按班次生成的点位计划
 *   POST /api/sync/checkins           批量推送本地打卡队列，逐条返回 created / conflict
 *   GET  /api/conflicts               冲突列表（含双方记录与照片地址）
 *   POST /api/conflicts/:id/resolve   冲突裁决：keep_local | keep_remote | merge，立即回写
 *   GET  /api/monitor                 值班员视图：仅已同步有效轨迹 + 漏打点位（>15min 标红由客户端渲染）
 *   GET  /api/photos/checkin/:id      打卡现场照
 *   GET/POST /api/alarms              报警处置
 *   GET/POST /api/handovers           交接班
 */
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { db, bootstrap, uid, nowIso, ensureShift } from './db.js';
import { CAMP_POINTS, CAMP_USERS, userPublic, resolveShiftWindow, MISSED_GRACE_MS } from '../shared/camp.mjs';
import versionInfo from '../shared/version.json' with { type: 'json' };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 8080);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 8443);

const app = express();
app.use(cors());
app.use(express.json({ limit: '20mb' }));

// ---------- 工具 ----------
function parseDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return { buf: null, type: null, size: 0 };
  const m = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
  if (!m) return { buf: null, type: null, size: 0 };
  const buf = Buffer.from(m[2], 'base64');
  return { buf, type: m[1] || 'image/jpeg', size: buf.length };
}

function publicCheckin(row) {
  if (!row) return null;
  let mergeInfo = null;
  if (row.merge_info) {
    try { mergeInfo = JSON.parse(row.merge_info); } catch { mergeInfo = null; }
  }
  return {
    id: row.id,
    clientId: row.client_id,
    shiftId: row.shift_id,
    pointId: row.point_id,
    pointName: CAMP_POINTS.find((p) => p.id === row.point_id)?.name || row.point_id,
    sentinelId: row.sentinel_id,
    sentinelName: row.sentinel_name,
    lat: row.lat,
    lng: row.lng,
    accuracy: row.accuracy,
    locationSource: row.location_source,
    checkinAt: row.checkin_at,
    receivedAt: row.received_at,
    photoUrl: row.photo ? `/api/photos/checkin/${row.id}` : null,
    photoSize: row.photo_size,
    note: row.note,
    status: row.status,
    mergeInfo,
    conflictId: row.conflict_id,
    device: row.device,
  };
}

function conflictPayload(conf) {
  const incoming = db.prepare('SELECT * FROM checkins WHERE id=?').get(conf.incoming_id);
  const existing = db.prepare('SELECT * FROM checkins WHERE id=?').get(conf.existing_id);
  return {
    conflictId: conf.id,
    shiftId: conf.shift_id,
    pointId: conf.point_id,
    pointName: CAMP_POINTS.find((p) => p.id === conf.point_id)?.name || conf.point_id,
    status: conf.status,
    resolution: conf.resolution,
    createdAt: conf.created_at,
    resolvedAt: conf.resolved_at,
    incoming: publicCheckin(incoming), // 本机刚推上来的一条
    existing: publicCheckin(existing),  // 别人同点位的记录
  };
}

function getCurrentShiftRow() {
  const win = resolveShiftWindow(new Date());
  return ensureShift(win, { demoAnchor: true });
}

// ---------- 基础 ----------
app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/version', (_req, res) => {
  res.json({
    version: versionInfo.version,
    minClient: versionInfo.minClient,
    cacheSchemaVersion: versionInfo.cacheSchemaVersion,
    releasedAt: versionInfo.releasedAt,
    serverTime: new Date().toISOString(),
  });
});

app.get('/api/users', (_req, res) => {
  res.json(CAMP_USERS.map(userPublic));
});

app.post('/api/auth/login', (req, res) => {
  const { userId, code } = req.body || {};
  const user = CAMP_USERS.find((u) => u.id === userId);
  if (!user || String(code || '') !== user.code) {
    return res.status(401).json({ error: '工号或口令错误（演示口令 1234）' });
  }
  res.json({ token: `mock-token-${user.id}-${Date.now()}`, user: userPublic(user) });
});

app.get('/api/points', (_req, res) => res.json(CAMP_POINTS));

// ---------- 班次与点位计划 ----------
app.get('/api/shift/current', (_req, res) => {
  const shift = getCurrentShiftRow();
  const sps = db.prepare('SELECT * FROM shift_points WHERE shift_id=? ORDER BY seq').all(shift.id);
  res.json({
    shift: {
      id: shift.id, dateKey: shift.date_key, type: shift.type, title: shift.title,
      startAt: shift.start_at, endAt: shift.end_at, anchored: !!shift.anchored,
    },
    points: sps.map((sp) => ({
      ...CAMP_POINTS.find((p) => p.id === sp.point_id),
      scheduledAt: sp.scheduled_at,
    })),
    serverTime: new Date().toISOString(),
  });
});

// ---------- 打卡队列批量同步 ----------
app.post('/api/sync/checkins', (req, res) => {
  const records = Array.isArray(req.body?.records) ? req.body.records : [];
  const results = [];

  for (const rec of records) {
    try {
      if (!rec?.clientId || !rec.shiftId || !rec.pointId || !rec.sentinelId || !rec.checkinAt) {
        results.push({ clientId: rec?.clientId || null, outcome: 'error', error: '缺少必填字段' });
        continue;
      }

      // 幂等：同一 clientId 重放
      const dup = db.prepare('SELECT * FROM checkins WHERE client_id=?').get(rec.clientId);
      if (dup) {
        if (dup.status === 'pending_conflict') {
          const conf = db.prepare("SELECT * FROM conflicts WHERE incoming_id=? AND status='open'").get(dup.id);
          if (conf) { results.push({ clientId: rec.clientId, outcome: 'conflict', conflict: conflictPayload(conf) }); continue; }
        }
        results.push({ clientId: rec.clientId, outcome: 'exists', record: publicCheckin(dup) });
        continue;
      }

      // 同班次 + 同点位 + 不同哨兵 + 仍有效的记录 => 冲突
      const rival = db.prepare(
        `SELECT * FROM checkins WHERE shift_id=? AND point_id=? AND status='valid' AND sentinel_id<>?
         ORDER BY checkin_at ASC LIMIT 1`,
      ).get(rec.shiftId, rec.pointId, rec.sentinelId);

      const photo = parseDataUrl(rec.photoDataUrl);
      const id = uid('ck-');
      const receivedAt = nowIso();

      if (rival) {
        const confId = uid('cf-');
        db.exec('BEGIN');
        try {
          db.prepare(`INSERT INTO checkins
            (id,client_id,shift_id,point_id,sentinel_id,sentinel_name,lat,lng,accuracy,location_source,
             checkin_at,received_at,photo,photo_type,photo_size,note,status,device,conflict_id)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
            id, rec.clientId, rec.shiftId, rec.pointId, rec.sentinelId, rec.sentinelName || rec.sentinelId,
            rec.lat ?? null, rec.lng ?? null, rec.accuracy ?? null, rec.locationSource || 'unknown',
            rec.checkinAt, receivedAt, photo.buf, photo.type, photo.size, rec.note || null,
            'pending_conflict', rec.device || 'web', confId,
          );
          db.prepare(`INSERT INTO conflicts (id,shift_id,point_id,incoming_id,existing_id,status,created_at)
            VALUES (?,?,?,?,?,'open',?)`).run(confId, rec.shiftId, rec.pointId, id, rival.id, receivedAt);
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
        const conf = db.prepare('SELECT * FROM conflicts WHERE id=?').get(confId);
        results.push({ clientId: rec.clientId, outcome: 'conflict', conflict: conflictPayload(conf) });
      } else {
        db.prepare(`INSERT INTO checkins
          (id,client_id,shift_id,point_id,sentinel_id,sentinel_name,lat,lng,accuracy,location_source,
           checkin_at,received_at,photo,photo_type,photo_size,note,status,device)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          id, rec.clientId, rec.shiftId, rec.pointId, rec.sentinelId, rec.sentinelName || rec.sentinelId,
          rec.lat ?? null, rec.lng ?? null, rec.accuracy ?? null, rec.locationSource || 'unknown',
          rec.checkinAt, receivedAt, photo.buf, photo.type, photo.size, rec.note || null,
          'valid', rec.device || 'web',
        );
        const row = db.prepare('SELECT * FROM checkins WHERE id=?').get(id);
        results.push({ clientId: rec.clientId, outcome: 'created', record: publicCheckin(row) });
      }
    } catch (e) {
      results.push({ clientId: rec?.clientId || null, outcome: 'error', error: String(e?.message || e) });
    }
  }

  res.json({ ok: true, serverTime: new Date().toISOString(), results });
});

// ---------- 冲突列表与裁决 ----------
app.get('/api/conflicts', (req, res) => {
  const status = req.query.status || 'open';
  const confs = status === 'all'
    ? db.prepare('SELECT * FROM conflicts ORDER BY created_at DESC').all()
    : db.prepare('SELECT * FROM conflicts WHERE status=? ORDER BY created_at ASC').all(status);
  res.json({ conflicts: confs.map(conflictPayload) });
});

app.post('/api/conflicts/:id/resolve', (req, res) => {
  const { decision } = req.body || {};
  if (!['keep_local', 'keep_remote', 'merge'].includes(decision)) {
    return res.status(400).json({ error: 'decision 必须是 keep_local / keep_remote / merge' });
  }
  const conf = db.prepare('SELECT * FROM conflicts WHERE id=?').get(req.params.id);
  if (!conf) return res.status(404).json({ error: '冲突不存在' });
  if (conf.status === 'resolved') return res.status(409).json({ error: '该冲突已裁决', conflict: conflictPayload(conf) });

  const incoming = db.prepare('SELECT * FROM checkins WHERE id=?').get(conf.incoming_id);
  const existing = db.prepare('SELECT * FROM checkins WHERE id=?').get(conf.existing_id);
  if (!incoming || !existing) return res.status(409).json({ error: '冲突关联记录缺失' });

  const resolvedAt = nowIso();
  let canonical;

  db.exec('BEGIN');
  try {
    if (decision === 'keep_local') {
      db.prepare("UPDATE checkins SET status='valid' WHERE id=?").run(incoming.id);
      db.prepare("UPDATE checkins SET status='superseded' WHERE id=?").run(existing.id);
      canonical = db.prepare('SELECT * FROM checkins WHERE id=?').get(incoming.id);
    } else if (decision === 'keep_remote') {
      db.prepare("UPDATE checkins SET status='discarded' WHERE id=?").run(incoming.id);
      // existing 保持 valid
      canonical = existing;
    } else {
      // 合并：以本机新记录为主体生成一条合并记录，双方时间/人员/照片都保留在 merge_info
      const mergedId = uid('ck-merge-');
      const mergeInfo = {
        decision: 'merge',
        mergedAt: resolvedAt,
        incoming: {
          checkinAt: incoming.checkin_at, sentinelId: incoming.sentinel_id, sentinelName: incoming.sentinel_name,
          lat: incoming.lat, lng: incoming.lng, photoUrl: `/api/photos/checkin/${incoming.id}`, note: incoming.note,
        },
        existing: {
          checkinAt: existing.checkin_at, sentinelId: existing.sentinel_id, sentinelName: existing.sentinel_name,
          lat: existing.lat, lng: existing.lng, photoUrl: `/api/photos/checkin/${existing.id}`, note: existing.note,
        },
      };
      db.prepare(`INSERT INTO checkins
        (id,client_id,shift_id,point_id,sentinel_id,sentinel_name,lat,lng,accuracy,location_source,
         checkin_at,received_at,photo,photo_type,photo_size,note,status,merge_info,conflict_id,device)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        mergedId, `merge-of-${conf.id}`, conf.shift_id, conf.point_id,
        incoming.sentinel_id, incoming.sentinel_name,
        incoming.lat, incoming.lng, incoming.accuracy, incoming.location_source,
        // 合并后的打卡时间取较早的一条（实际到达点位的时间）
        incoming.checkin_at <= existing.checkin_at ? incoming.checkin_at : existing.checkin_at,
        resolvedAt, incoming.photo, incoming.photo_type, incoming.photo_size,
        `【合并记录】${incoming.sentinel_name} 与 ${existing.sentinel_name} 同点位打卡合并`,
        'valid', JSON.stringify(mergeInfo), conf.id, 'merge',
      );
      db.prepare("UPDATE checkins SET status='merged' WHERE id=?").run(incoming.id);
      db.prepare("UPDATE checkins SET status='merged' WHERE id=?").run(existing.id);
      canonical = db.prepare('SELECT * FROM checkins WHERE id=?').get(mergedId);
    }
    db.prepare("UPDATE conflicts SET status='resolved', resolution=?, resolved_at=? WHERE id=?")
      .run(decision, resolvedAt, conf.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }

  const updated = db.prepare('SELECT * FROM conflicts WHERE id=?').get(conf.id);
  res.json({ ok: true, conflict: conflictPayload(updated), canonical: publicCheckin(canonical) });
});

// ---------- 照片 ----------
app.get('/api/photos/checkin/:id', (req, res) => {
  const row = db.prepare('SELECT photo, photo_type FROM checkins WHERE id=?').get(req.params.id);
  if (!row?.photo) return res.status(404).end();
  res.setHeader('Content-Type', row.photo_type || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(row.photo);
});

app.get('/api/handovers/:id/signature', (req, res) => {
  const row = db.prepare('SELECT signature_png FROM handovers WHERE id=?').get(req.params.id);
  if (!row?.signature_png) return res.status(404).end();
  res.setHeader('Content-Type', 'image/png');
  res.send(row.signature_png);
});

// ---------- 值班员监控视图（只含同步完成且裁决有效的记录） ----------
app.get('/api/monitor', (req, res) => {
  const shiftId = req.query.shiftId || 'current';
  let shift;
  if (shiftId === 'current') shift = getCurrentShiftRow();
  else shift = db.prepare('SELECT * FROM shifts WHERE id=?').get(shiftId);
  if (!shift) return res.status(404).json({ error: '班次不存在' });

  const sps = db.prepare('SELECT * FROM shift_points WHERE shift_id=? ORDER BY seq').all(shift.id);
  const validRows = db.prepare(
    `SELECT * FROM checkins WHERE shift_id=? AND status='valid' ORDER BY checkin_at ASC`,
  ).all(shift.id);

  const nowMs = Date.now();
  const points = sps.map((sp) => {
    const point = CAMP_POINTS.find((p) => p.id === sp.point_id);
    // 一个点位取最新一条有效记录（合并/保留后每点至多一条 canonical）
    const checkin = validRows.filter((r) => r.point_id === sp.point_id).pop() || null;
    const scheduledMs = new Date(sp.scheduled_at).getTime();
    let state;
    if (checkin) state = 'done';
    else if (nowMs > scheduledMs + MISSED_GRACE_MS) state = 'missed';
    else if (nowMs >= scheduledMs) state = 'due';
    else state = 'upcoming';
    return { ...point, scheduledAt: sp.scheduled_at, state, checkin: publicCheckin(checkin) };
  });

  const trajectory = validRows.map(publicCheckin);
  const missed = points.filter((p) => p.state === 'missed');
  // 按哨兵工号去重（同一哨兵多条轨迹只算一人）
  const sentinelMap = new Map();
  for (const r of validRows) {
    if (!sentinelMap.has(r.sentinel_id)) sentinelMap.set(r.sentinel_id, { id: r.sentinel_id, name: r.sentinel_name });
  }
  const sentinels = [...sentinelMap.values()];

  res.json({
    shift: { id: shift.id, dateKey: shift.date_key, type: shift.type, title: shift.title, startAt: shift.start_at, endAt: shift.end_at },
    serverTime: new Date().toISOString(),
    points,
    trajectory,
    missedPoints: missed.map((p) => ({ id: p.id, name: p.name, category: p.category, scheduledAt: p.scheduledAt, overdueMin: Math.floor((nowMs - new Date(p.scheduledAt).getTime() - MISSED_GRACE_MS) / 60000) })),
    stats: {
      total: points.length,
      done: points.filter((p) => p.state === 'done').length,
      missed: missed.length,
      due: points.filter((p) => p.state === 'due').length,
      upcoming: points.filter((p) => p.state === 'upcoming').length,
      syncedRecords: trajectory.length,
      sentinels,
    },
  });
});

// ---------- 报警处置 ----------
app.get('/api/alarms', (_req, res) => {
  const rows = db.prepare('SELECT * FROM alarms ORDER BY created_at DESC').all();
  res.json({
    alarms: rows.map((a) => ({
      id: a.id, clientId: a.client_id, type: a.type, level: a.level, location: a.location,
      pointId: a.point_id, description: a.description, status: a.status,
      reporterId: a.reporter_id, reporterName: a.reporter_name,
      assigneeId: a.assignee_id, assigneeName: a.assignee_name, result: a.result,
      createdAt: a.created_at, updatedAt: a.updated_at,
    })),
  });
});

app.post('/api/alarms', (req, res) => {
  const b = req.body || {};
  if (!b.type || !b.description) return res.status(400).json({ error: '报警类型与描述必填' });
  if (b.clientId) {
    const dup = db.prepare('SELECT * FROM alarms WHERE client_id=?').get(b.clientId);
    if (dup) return res.json({ ok: true, alarm: mapAlarm(dup) });
  }
  const id = uid('al-');
  const ts = nowIso();
  db.prepare(`INSERT INTO alarms
    (id,client_id,type,level,location,point_id,description,status,reporter_id,reporter_name,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,'open',?,?,?,?)`).run(
    id, b.clientId || null, b.type, b.level || 'medium', b.location || '', b.pointId || null, b.description,
    b.reporterId || null, b.reporterName || '哨兵', ts, ts,
  );
  res.json({ ok: true, alarm: mapAlarm(db.prepare('SELECT * FROM alarms WHERE id=?').get(id)) });
});

function mapAlarm(a) {
  return {
    id: a.id, clientId: a.client_id, type: a.type, level: a.level, location: a.location,
    pointId: a.point_id, description: a.description, status: a.status,
    reporterId: a.reporter_id, reporterName: a.reporter_name,
    assigneeId: a.assignee_id, assigneeName: a.assignee_name, result: a.result,
    createdAt: a.created_at, updatedAt: a.updated_at,
  };
}

app.post('/api/alarms/:id/action', (req, res) => {
  const { action, userId, userName, result } = req.body || {};
  const a = db.prepare('SELECT * FROM alarms WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: '报警不存在' });
  const ts = nowIso();
  if (action === 'claim') {
    db.prepare("UPDATE alarms SET status='processing', assignee_id=?, assignee_name=?, updated_at=? WHERE id=?")
      .run(userId || null, userName || '哨兵', ts, a.id);
  } else if (action === 'resolve') {
    if (!result) return res.status(400).json({ error: '请填写处置结果' });
    db.prepare("UPDATE alarms SET status='resolved', result=?, assignee_id=COALESCE(assignee_id,?), assignee_name=COALESCE(assignee_name,?), updated_at=? WHERE id=?")
      .run(result, userId || null, userName || '哨兵', ts, a.id);
  } else {
    return res.status(400).json({ error: '未知操作' });
  }
  res.json({ ok: true, alarm: mapAlarm(db.prepare('SELECT * FROM alarms WHERE id=?').get(a.id)) });
});

// ---------- 交接班 ----------
app.get('/api/handovers', (req, res) => {
  const shiftId = req.query.shiftId;
  const rows = shiftId
    ? db.prepare('SELECT * FROM handovers WHERE shift_id=? ORDER BY created_at DESC').all(shiftId)
    : db.prepare('SELECT * FROM handovers ORDER BY created_at DESC LIMIT 50').all();
  res.json({
    handovers: rows.map((h) => ({
      id: h.id, clientId: h.client_id, shiftId: h.shift_id,
      fromId: h.from_id, fromName: h.from_name, toId: h.to_id, toName: h.to_name,
      equipment: safeJson(h.equipment, []), issues: h.issues, summary: h.summary,
      stats: safeJson(h.stats_json, null),
      signatureUrl: h.signature_png ? `/api/handovers/${h.id}/signature` : null,
      createdAt: h.created_at,
    })),
  });
});

function safeJson(s, fallback) {
  try { return s ? JSON.parse(s) : fallback; } catch { return fallback; }
}

app.post('/api/handovers', (req, res) => {
  const b = req.body || {};
  if (!b.fromId || !b.toId) return res.status(400).json({ error: '交班人与接班人必填' });
  if (b.clientId) {
    const dup = db.prepare('SELECT * FROM handovers WHERE client_id=?').get(b.clientId);
    if (dup) return res.json({ ok: true, handover: mapHandover(dup) });
  }
  const id = uid('ho-');
  const sig = parseDataUrl(b.signatureDataUrl);
  db.prepare(`INSERT INTO handovers
    (id,client_id,shift_id,from_id,from_name,to_id,to_name,equipment,issues,summary,stats_json,signature_png,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, b.clientId || null, b.shiftId || null, b.fromId, b.fromName, b.toId, b.toName,
    JSON.stringify(b.equipment || []), b.issues || '', b.summary || '',
    JSON.stringify(b.stats || null), sig.buf && sig.type === 'image/png' ? sig.buf : (sig.buf || null), nowIso(),
  );
  res.json({ ok: true, handover: mapHandover(db.prepare('SELECT * FROM handovers WHERE id=?').get(id)) });
});

function mapHandover(h) {
  return {
    id: h.id, clientId: h.client_id, shiftId: h.shift_id,
    fromId: h.from_id, fromName: h.from_name, toId: h.to_id, toName: h.to_name,
    equipment: safeJson(h.equipment, []), issues: h.issues, summary: h.summary,
    stats: safeJson(h.stats_json, null),
    signatureUrl: h.signature_png ? `/api/handovers/${h.id}/signature` : null,
    createdAt: h.created_at,
  };
}

// ---------- 静态托管构建产物（client/dist）+ SPA fallback ----------
const distDir = path.join(ROOT, 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { extensions: ['html'] }));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  console.log(`[server] 已托管前端构建产物: ${distDir}`);
} else {
  app.get('/', (_req, res) => res.status(200).send('巡更 API 服务运行中。前端尚未构建：请先运行 npm run build，或 npm run dev 启动 Vite 开发服务器。'));
}

// ---------- 启动（HTTP + 可选 HTTPS 自签，方便手机局域网 GPS / Service Worker） ----------
function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

bootstrap();

const server = http.createServer(app);
server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  营区周界巡更 · 本地接口服务已启动');
  console.log(`  HTTP  本机:  http://localhost:${PORT}`);
  for (const ip of lanIPs()) console.log(`  HTTP  手机:  http://${ip}:${PORT}   （同局域网；HTTP 下浏览器禁用 GPS/SW，将使用点位坐标兜底）`);
  console.log(`  API 版本:    v${versionInfo.version}（缓存 schema v${versionInfo.cacheSchemaVersion}）`);
  console.log('  演示账号:    王强 S001 / 李军 S002 / 陈晨 S003 / 赵磊 D001，口令均为 1234');
  console.log('');
});

if (process.env.ENABLE_HTTPS !== '0') {
  try {
    const selfsigned = (await import('selfsigned')).default;
    const certDir = path.join(__dirname, 'data');
    fs.mkdirSync(certDir, { recursive: true });
    const keyPath = path.join(certDir, 'cert-key.pem');
    const certPath = path.join(certDir, 'cert.pem');
    let pems;
    if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
      pems = { private: fs.readFileSync(keyPath, 'utf8'), cert: fs.readFileSync(certPath, 'utf8') };
    } else {
      pems = selfsigned.generate([{ name: 'commonName', value: 'camp-patrol-local' }, { name: 'organizationName', value: 'Camp Patrol Demo' }], { days: 825, keySize: 2048, algorithm: 'sha256' });
      fs.writeFileSync(keyPath, pems.private);
      fs.writeFileSync(certPath, pems.cert);
    }
    const httpsServer = https.createServer({ key: pems.private, cert: pems.cert }, app);
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`  HTTPS 本机:  https://localhost:${HTTPS_PORT}`);
      for (const ip of lanIPs()) console.log(`  HTTPS 手机:  https://${ip}:${HTTPS_PORT}   （首次需信任自签证书，之后可用真实 GPS 与离线缓存）`);
      console.log('');
    });
  } catch (e) {
    console.warn('[server] HTTPS 未启动：', e.message);
  }
}

process.on('SIGINT', () => { console.log('\n[server] 已停止'); process.exit(0); });
