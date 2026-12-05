/**
 * 轻量令牌工具：HMAC-SHA256 签名的自包含令牌（不引入 jsonwebtoken）。
 *
 * 结构： base64url(payload).base64url(hmacSHA256(payload, SECRET))
 * 访问令牌 payload: { sub, name, jti, type:'access',  iat, exp }
 * 刷新令牌 payload: { sub, name, jti, type:'refresh', iat, exp }
 */
const crypto = require('node:crypto');
const { db } = require('./db');

// 演示用固定密钥；生产环境应来自环境变量且定期轮换
const SECRET = process.env.TOKEN_SECRET || 'rehab-demo-secret-change-me';
const ACCESS_TTL_MS = Number(process.env.ACCESS_TOKEN_TTL_MS || 15 * 60 * 1000); // 15 分钟
const REFRESH_TTL_MS = Number(process.env.REFRESH_TOKEN_TTL_MS || 7 * 24 * 60 * 60 * 1000); // 7 天

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verify(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  // 等长常量时间比较，防时序侧信道
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function issueTokens(trainer) {
  const now = Date.now();
  const accessJti = crypto.randomUUID();
  const refreshJti = crypto.randomUUID();

  const accessToken = sign({
    sub: trainer.id,
    name: trainer.name,
    jti: accessJti,
    type: 'access',
    iat: now,
    exp: now + ACCESS_TTL_MS,
  });

  const refreshToken = sign({
    sub: trainer.id,
    name: trainer.name,
    jti: refreshJti,
    type: 'refresh',
    iat: now,
    exp: now + REFRESH_TTL_MS,
  });

  db.prepare(
    'INSERT INTO refresh_tokens (jti, trainer_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(refreshJti, trainer.id, now + REFRESH_TTL_MS, new Date(now).toISOString());

  return {
    accessToken,
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TTL_MS / 1000,
  };
}

/** 校验访问令牌：签名、类型、过期、注销黑名单 */
function verifyAccessToken(token) {
  const payload = verify(token);
  if (!payload || payload.type !== 'access') return null;
  const revoked = db.prepare('SELECT 1 FROM revoked_access WHERE jti = ?').get(payload.jti);
  if (revoked) return null;
  return payload;
}

/**
 * 校验并旋转刷新令牌：旧 jti 立即作废，签发全新一对令牌。
 * 旋转机制保证刷新令牌被盗后重放会失败（旧 token 已 revoked）。
 * @returns {{ok:true, tokens: object, trainer: object} | {ok:false, reason: string}}
 */
function rotateRefreshToken(token) {
  const payload = verify(token);
  if (!payload || payload.type !== 'refresh') return { ok: false, reason: 'invalid' };

  const row = db.prepare(
    'SELECT * FROM refresh_tokens WHERE jti = ? AND revoked = 0'
  ).get(payload.jti);
  if (!row) return { ok: false, reason: 'revoked' };

  const trainer = db.prepare('SELECT id, username, name, title FROM trainers WHERE id = ?').get(payload.sub);
  if (!trainer) return { ok: false, reason: 'no_user' };

  // 旧刷新令牌作废
  db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE jti = ?').run(payload.jti);
  const tokens = issueTokens(trainer);
  return { ok: true, tokens, trainer };
}

/** 退出登录：撤销刷新令牌，并把未过期的访问令牌加入黑名单 */
function revokeSession(accessToken, refreshToken) {
  const accessPayload = verify(accessToken);
  if (accessPayload && accessPayload.type === 'access') {
    db.prepare(
      'INSERT OR IGNORE INTO revoked_access (jti, expires_at) VALUES (?, ?)'
    ).run(accessPayload.jti, accessPayload.exp);
  }
  const refreshPayload = verify(refreshToken);
  if (refreshPayload && refreshPayload.type === 'refresh') {
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE jti = ?').run(refreshPayload.jti);
  }
}

module.exports = {
  ACCESS_TTL_MS,
  REFRESH_TTL_MS,
  issueTokens,
  verifyAccessToken,
  rotateRefreshToken,
  revokeSession,
};
