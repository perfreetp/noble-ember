/**
 * 零依赖 HTTP 服务：路由 + token 校验中间件 + 业务接口。
 * 启动： node src/index.js   （端口 4000，可用 PORT 覆盖）
 */
const http = require('node:http');
const { URL } = require('node:url');
const { db } = require('./db');
require('./seed'); // 首次启动自动播种（已有数据则跳过）

const {
  ACCESS_TTL_MS,
  issueTokens,
  verifyAccessToken,
  rotateRefreshToken,
  revokeSession,
} = require('./tokens');

const PORT = Number(process.env.PORT || 4000);
const JSON_CT = { 'Content-Type': 'application/json; charset=utf-8' };

function send(res, status, body, extraHeaders = {}) {
  res.writeHead(status, { ...JSON_CT, ...extraHeaders });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1e6) reject(Object.assign(new Error('payload too large'), { status: 413 }));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch { reject(Object.assign(new Error('invalid json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

/* ---------------- 业务查询 ---------------- */

function mondayOf(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const dow = (x.getDay() + 6) % 7; // 周一=0
  x.setDate(x.getDate() - dow);
  return x;
}
const fmtDate = (d) => new Date(d).toISOString().slice(0, 10);

function patientList(trainerId) {
  const patients = db.prepare(
    `SELECT p.id, p.name, p.gender, p.age, p.injury, p.avatar_color,
            pr.stage, pr.goal, pr.plan_per_week, pr.version, pr.updated_at
       FROM patients p JOIN programs pr ON pr.patient_id = p.id
      WHERE p.trainer_id = ? ORDER BY p.id`
  ).all(trainerId);

  const monday = fmtDate(mondayOf());
  const sunday = fmtDate(new Date(mondayOf().getTime() + 6 * 864e5));

  return patients.map((p) => {
    const weekCount = db.prepare(
      `SELECT COUNT(*) AS c FROM checkins
        WHERE program_id = (SELECT id FROM programs WHERE patient_id = ?)
          AND checkin_date BETWEEN ? AND ?`
    ).get(p.id, monday, sunday).c;

    const last = db.prepare(
      `SELECT created_at, pain_score FROM checkins
        WHERE program_id = (SELECT id FROM programs WHERE patient_id = ?)
        ORDER BY created_at DESC LIMIT 1`
    ).get(p.id);

    // 疼痛趋势：最近 8 次打卡的疼痛分（旧→新）
    const painTrend = db.prepare(
      `SELECT pain_score FROM checkins
        WHERE program_id = (SELECT id FROM programs WHERE patient_id = ?)
        ORDER BY created_at DESC LIMIT 8`
    ).all(p.id).map((r) => r.pain_score).reverse();

    return {
      id: p.id,
      name: p.name,
      gender: p.gender,
      age: p.age,
      injury: p.injury,
      avatarColor: p.avatar_color,
      stage: p.stage,
      goal: p.goal,
      planPerWeek: p.plan_per_week,
      version: p.version,
      updatedAt: p.updated_at,
      weekCompleted: weekCount,
      lastCheckinAt: last ? last.created_at : null,
      painTrend,
    };
  });
}

function programDetail(patientId, trainerId) {
  const p = db.prepare(
    `SELECT p.*, pr.stage, pr.goal, pr.plan_per_week, pr.version, pr.updated_at
       FROM patients p JOIN programs pr ON pr.patient_id = p.id
      WHERE p.id = ? AND p.trainer_id = ?`
  ).get(patientId, trainerId);
  if (!p) return null;

  const monday = fmtDate(mondayOf());
  const sunday = fmtDate(new Date(mondayOf().getTime() + 6 * 864e5));

  const weekCheckins = db.prepare(
    `SELECT id, checkin_date, exercise, sets, reps, pain_score, note, created_at
       FROM checkins
      WHERE program_id = (SELECT id FROM programs WHERE patient_id = ?)
        AND checkin_date BETWEEN ? AND ?
      ORDER BY created_at DESC`
  ).all(patientId, monday, sunday);

  const painTrend = db.prepare(
    `SELECT checkin_date, pain_score FROM checkins
      WHERE program_id = (SELECT id FROM programs WHERE patient_id = ?)
      ORDER BY created_at DESC LIMIT 12`
  ).all(patientId).reverse();

  const weekCount = db.prepare(
    `SELECT COUNT(*) AS c FROM checkins
      WHERE program_id = (SELECT id FROM programs WHERE patient_id = ?)
        AND checkin_date BETWEEN ? AND ?`
  ).get(patientId, monday, sunday).c;

  return {
    patient: {
      id: p.id, name: p.name, gender: p.gender, age: p.age,
      injury: p.injury, avatarColor: p.avatar_color,
    },
    program: {
      stage: p.stage, goal: p.goal, planPerWeek: p.plan_per_week,
      version: p.version, updatedAt: p.updated_at,
    },
    weekRange: { start: monday, end: sunday },
    weekCompleted: weekCount,
    weekCheckins,
    painTrend,
  };
}

/* ---------------- 路由 ---------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;

  // CORS（演示用，允许前端 5173 端口）
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  try {
    /* ---- 无需 token ---- */
    if (req.method === 'POST' && path === '/api/auth/login') {
      const { username, password } = await readJson(req);
      const trainer = db.prepare('SELECT * FROM trainers WHERE username = ?').get(username || '');
      if (!trainer || trainer.password !== password) {
        return send(res, 401, { code: 'BAD_CREDENTIALS', message: '用户名或密码错误' });
      }
      const tokens = issueTokens(trainer);
      return send(res, 200, {
        tokens,
        user: { id: trainer.id, username: trainer.username, name: trainer.name, title: trainer.title },
      });
    }

    if (req.method === 'POST' && path === '/api/auth/refresh') {
      const { refreshToken } = await readJson(req);
      const result = rotateRefreshToken(refreshToken);
      if (!result.ok) {
        return send(res, 401, { code: 'REFRESH_FAILED', message: '登录已失效，请重新登录', reason: result.reason });
      }
      return send(res, 200, { tokens: result.tokens, user: result.trainer });
    }

    /* ---- 以下全部需要 access token ---- */
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    const payload = verifyAccessToken(token);
    if (!payload) {
      // 前端依据该 code 触发刷新令牌流程
      return send(res, 401, { code: 'TOKEN_EXPIRED', message: '访问令牌缺失、已过期或已注销' });
    }
    const trainerId = payload.sub;

    if (req.method === 'POST' && path === '/api/auth/logout') {
      const { refreshToken } = await readJson(req).catch(() => ({}));
      revokeSession(token, refreshToken);
      return send(res, 200, { ok: true });
    }

    if (req.method === 'GET' && path === '/api/auth/me') {
      const trainer = db.prepare('SELECT id, username, name, title FROM trainers WHERE id = ?').get(trainerId);
      return send(res, 200, { user: trainer, accessTokenExpiresIn: ACCESS_TTL_MS / 1000 });
    }

    if (req.method === 'GET' && path === '/api/patients') {
      return send(res, 200, { patients: patientList(trainerId) });
    }

    const detailMatch = path.match(/^\/api\/patients\/(\d+)\/program$/);
    if (req.method === 'GET' && detailMatch) {
      const detail = programDetail(Number(detailMatch[1]), trainerId);
      if (!detail) return send(res, 404, { code: 'NOT_FOUND', message: '患者或疗程不存在' });
      return send(res, 200, detail);
    }

    const checkinMatch = path.match(/^\/api\/patients\/(\d+)\/checkins$/);
    if (req.method === 'POST' && checkinMatch) {
      const patientId = Number(checkinMatch[1]);
      const body = await readJson(req);
      const { exercise, sets, reps, painScore, note, baseVersion } = body;

      // 参数校验
      const errs = [];
      if (!exercise || !String(exercise).trim()) errs.push('动作名称不能为空');
      if (!Number.isInteger(sets) || sets <= 0) errs.push('动作组数必须为正整数');
      if (!Number.isInteger(reps) || reps <= 0) errs.push('每组次数必须为正整数');
      if (!Number.isInteger(painScore) || painScore < 0 || painScore > 10) errs.push('疼痛评分须为 0-10 的整数');
      if (!Number.isInteger(baseVersion) || baseVersion <= 0) errs.push('缺少疗程版本号');
      if (errs.length) return send(res, 400, { code: 'VALIDATION_ERROR', message: errs.join('；') });

      const program = db.prepare(
        `SELECT pr.* FROM programs pr JOIN patients p ON p.id = pr.patient_id
          WHERE pr.patient_id = ? AND p.trainer_id = ?`
      ).get(patientId, trainerId);
      if (!program) return send(res, 404, { code: 'NOT_FOUND', message: '患者或疗程不存在' });

      // 乐观锁：客户端基于读取时的 version 提交，服务端版本已变则 409 并返回差异
      if (baseVersion !== program.version) {
        const serverDetail = programDetail(patientId, trainerId);
        return send(res, 409, {
          code: 'VERSION_CONFLICT',
          message: '该疗程记录已在别处被修改，请比对差异后决定如何处理',
          conflict: {
            baseVersion,
            currentVersion: program.version,
            currentUpdatedAt: program.updated_at,
            serverWeekCheckins: serverDetail.weekCheckins,
            serverWeekCompleted: serverDetail.weekCompleted,
            yourSubmission: {
              exercise: String(exercise).trim(), sets, reps,
              painScore, note: note || '',
            },
          },
        });
      }

      const today = fmtDate(new Date());
      const ts = new Date().toISOString();
      const result = db.prepare(
        `INSERT INTO checkins (program_id, trainer_id, checkin_date, exercise, sets, reps, pain_score, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(program.id, trainerId, today, String(exercise).trim(), sets, reps, painScore, String(note || ''), ts);

      db.prepare('UPDATE programs SET version = version + 1, updated_at = ? WHERE id = ?').run(ts, program.id);

      // 回显最新进度（满足“提交后回显最新进度”）
      const detail = programDetail(patientId, trainerId);
      detail.submittedCheckinId = result.lastInsertRowid;
      return send(res, 201, detail);
    }

    return send(res, 404, { code: 'NOT_FOUND', message: `无此接口：${req.method} ${path}` });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[server error]', err);
    return send(res, status, { code: 'SERVER_ERROR', message: err.message || '服务异常' });
  }
});

server.listen(PORT, () => {
  console.log(`康复打卡模拟接口已启动: http://localhost:${PORT}`);
  console.log(`访问令牌有效期: ${ACCESS_TTL_MS / 1000}s （可用 ACCESS_TOKEN_TTL_MS 环境变量调整，便于测试）`);
});
