/**
 * 年鉴校样核对系统 —— 本地模拟接口服务(Node 原生 http + SQLite)。
 * 开发时由 Vite(5173) 代理 /api 到本服务(3001);
 * 生产模式 `npm run build && npm start` 时本服务同时托管 dist 静态页面。
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initSchema, seedIfEmpty, getUserByLogin, getUser, listEntries, listSections,
  commitChanges, simulateOtherEdits, listSubmissions, getSubmissionDetail, getSummary,
  reviewSubmission,
} from './db.js';
import { validateValue, FIELD_MAP } from '../shared/fields.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_DIR = join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 47831);

initSchema();
seedIfEmpty();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 8 * 1024 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new Error('JSON 解析失败'));
      }
    });
    req.on('error', reject);
  });
}

/** 简单会话:前端登录后把 userId 放在 x-user-id 头(本地模拟,无真实鉴权) */
function auth(req) {
  const id = req.headers['x-user-id'];
  if (!id) return null;
  return getUser(String(id));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;

  try {
    // ---------- API ----------
    if (path.startsWith('/api/')) {
      // 登录
      if (path === '/api/auth/login' && req.method === 'POST') {
        const body = await readBody(req);
        const u = getUserByLogin(String(body.username || '').trim(), String(body.password || ''));
        if (!u) return sendJson(res, 401, { ok: false, message: '用户名或密码错误(演示账号见登录页)' });
        return sendJson(res, 200, {
          ok: true,
          user: { id: u.id, username: u.username, name: u.name, role: u.role, roleLabel: u.role_label },
        });
      }

      // 以下接口需要登录
      const user = auth(req);
      if (!user) return sendJson(res, 401, { ok: false, message: '未登录或会话已失效' });

      if (path === '/api/me' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, user });
      }

      if (path === '/api/meta' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, sections: listSections(), fields: Object.values(FIELD_MAP) });
      }

      // 清单(校对员只看自己的;主编可看全部)
      if (path === '/api/entries' && req.method === 'GET') {
        const entries = listEntries({
          userId: user.id,
          role: user.role,
          section: url.searchParams.get('section') || undefined,
          keyword: url.searchParams.get('q') || undefined,
          status: url.searchParams.get('status') || undefined,
        });
        return sendJson(res, 200, { ok: true, entries, total: entries.length });
      }

      // 主编汇总
      if (path === '/api/summary' && req.method === 'GET') {
        if (user.role !== 'chief') return sendJson(res, 403, { ok: false, message: '仅主编可查看汇总' });
        return sendJson(res, 200, { ok: true, summary: getSummary() });
      }

      // 提交记录
      if (path === '/api/submissions' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, submissions: listSubmissions({ userId: user.id, role: user.role }) });
      }

      const detailMatch = path.match(/^\/api\/submissions\/([^/]+)$/);
      if (detailMatch && req.method === 'GET') {
        const detail = getSubmissionDetail(detailMatch[1]);
        if (!detail) return sendJson(res, 404, { ok: false, message: '提交记录不存在' });
        // 校对员只能看自己的
        if (user.role === 'proofreader' && detail.submission.userId !== user.id) {
          return sendJson(res, 403, { ok: false, message: '无权查看他人提交记录' });
        }
        return sendJson(res, 200, { ok: true, detail });
      }

      // 主编终审:通过 / 退回
      const reviewMatch = path.match(/^\/api\/submissions\/([^/]+)\/review$/);
      if (reviewMatch && req.method === 'POST') {
        if (user.role !== 'chief') return sendJson(res, 403, { ok: false, message: '仅主编可终审' });
        const body = await readBody(req);
        const decision = body.decision === 'approved' ? 'approved' : 'returned';
        const detail = reviewSubmission(reviewMatch[1], user, decision, String(body.note || ''));
        if (!detail) return sendJson(res, 404, { ok: false, message: '提交记录不存在' });
        return sendJson(res, 200, { ok: true, detail });
      }

      // 提交改动(事务 + 乐观锁冲突检测)
      if (path === '/api/submit' && req.method === 'POST') {
        const body = await readBody(req);
        const rawChanges = Array.isArray(body.changes) ? body.changes : [];
        if (rawChanges.length === 0) return sendJson(res, 400, { ok: false, message: '没有需要提交的改动' });

        // 服务端再校验一遍数值(前端校验可被绕过)
        const bad = [];
        const changes = [];
        for (const c of rawChanges) {
          const v = validateValue(c.field, c.value);
          if (!v.ok) {
            bad.push({ entryId: c.entryId, field: c.field, reason: v.reason });
            continue;
          }
          changes.push({
            entryId: Number(c.entryId),
            field: c.field,
            value: v.value,
            baseVersion: Number(c.baseVersion),
            baseValue: c.baseValue,
          });
        }
        if (bad.length) {
          return sendJson(res, 400, { ok: false, code: 'INVALID', message: '存在非法数值,已整体拒绝', errors: bad });
        }

        // 校对员只能提交分配给自己的行
        if (user.role === 'proofreader') {
          const mine = new Set(listEntries({ userId: user.id, role: 'proofreader' }).map((e) => e.id));
          const foreign = changes.filter((c) => !mine.has(c.entryId));
          if (foreign.length) return sendJson(res, 403, { ok: false, message: '包含非本人工作清单的行' });
        }

        const resolutions = body.resolutions && typeof body.resolutions === 'object' ? body.resolutions : {};
        const result = commitChanges(user, changes, resolutions, body.note || null);

        if (!result.ok) {
          // 冲突:事务已回滚,暂存保留在前端
          return sendJson(res, 409, { ok: false, code: 'CONFLICT', conflicts: result.conflicts });
        }
        return sendJson(res, 200, { ok: true, ...result });
      }

      // 演示辅助:模拟别的校样员修改若干行(制造真实冲突)
      if (path === '/api/demo/simulate-other' && req.method === 'POST') {
        const body = await readBody(req);
        let ids = Array.isArray(body.entryIds) ? body.entryIds.map(Number) : [];
        if (ids.length === 0) {
          // 默认挑当前用户清单里前 3 行
          const mine = listEntries({ userId: user.id, role: user.role });
          ids = mine.slice(0, 3).map((e) => e.id);
        }
        const edited = simulateOtherEdits(ids);
        return sendJson(res, 200, { ok: true, edited });
      }

      return sendJson(res, 404, { ok: false, message: '接口不存在' });
    }

    // ---------- 静态资源(生产构建) ----------
    if (req.method === 'GET' && existsSync(DIST_DIR)) {
      let rel = decodeURIComponent(path);
      if (rel === '/') rel = '/index.html';
      const filePath = normalize(join(DIST_DIR, rel));
      if (!filePath.startsWith(DIST_DIR)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      try {
        const st = await stat(filePath);
        if (st.isDirectory()) {
          const indexPath = join(filePath, 'index.html');
          const html = await readFile(indexPath);
          res.writeHead(200, { 'Content-Type': MIME['.html'] });
          return res.end(html);
        }
        const data = await readFile(filePath);
        res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
        return res.end(data);
      } catch {
        // SPA 回退
        const html = await readFile(join(DIST_DIR, 'index.html'));
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        return res.end(html);
      }
    }

    sendJson(res, 404, { ok: false, message: 'Not Found(前端开发模式请访问 Vite 端口 5173)' });
  } catch (err) {
    console.error('[server] 处理请求失败:', err);
    sendJson(res, 500, { ok: false, code: 'SERVER_ERROR', message: err.message || '服务器内部错误' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[server] 年鉴校样核对接口服务已启动: http://127.0.0.1:${PORT}`);
  console.log(`[server] 数据库: ${DB_PATH_HINT()}`);
  if (existsSync(DIST_DIR)) console.log('[server] 已托管 dist 构建产物,可直接访问上面的地址');
  else console.log('[server] 未发现 dist/,开发模式请运行 npm run dev:web 访问 http://localhost:5173');
});

function DB_PATH_HINT() {
  return join(__dirname, 'data', 'yearbook.db');
}
