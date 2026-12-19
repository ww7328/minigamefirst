/**
 * 自建后端（T-21）：7 个端点 + 三表 + token + 限流。
 * 端点：POST /auth/login、GET /time、PUT/GET /save/backup、DELETE /account、POST /name/check、POST /report。
 * 全部 HTTPS + JSON，单次 ≤32KB；错误统一 { error: { code, message } }。
 */
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { Store } from './store.mjs';
import { TokenService } from './token.mjs';
import { RateLimiter } from './rateLimit.mjs';
import { exchangeCode } from './session.mjs';
import { checkName } from './nameCheck.mjs';
import { sanitizeReport } from './report.mjs';

const MAX_BODY = 32 * 1024;
const RATE = {
  login: { windowMs: 60_000, max: 20 },
  time: { windowMs: 60_000, max: 600 },
  authed: { windowMs: 60_000, max: 1200 },
  report: { windowMs: 60_000, max: 120 },
};

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let exceeded = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (exceeded) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        exceeded = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (exceeded) return reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', `请求体超过 ${MAX_BODY} 字节`));
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(null);
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', '请求体不是合法 JSON'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function json(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  });
  res.end(payload);
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function bearer(req) {
  const raw = req.headers.authorization;
  if (typeof raw !== 'string') return null;
  const m = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return m ? m[1] : null;
}

/**
 * @param {{ dbPath?: string, secret?: string, env?: Record<string, string|undefined>,
 *           now?: () => number, log?: (line: Record<string, unknown>) => void, trustProxy?: boolean,
 *           ttlMs?: number, rateLimits?: Partial<typeof RATE> }} opts
 */
export function createGameServer(opts = {}) {
  const env = opts.env ?? process.env;
  const now = opts.now ?? (() => Date.now());
  const log = opts.log ?? ((line) => console.log(JSON.stringify(line)));
  const store = new Store({ dbPath: opts.dbPath, now });
  const secret = opts.secret ?? env.TOKEN_SECRET ?? randomBytes(32).toString('hex');
  const tokens = new TokenService({ secret, store, now, ttlMs: opts.ttlMs });
  const limits = { ...RATE, ...(opts.rateLimits ?? {}) };
  const limiters = {
    login: new RateLimiter({ ...limits.login, now }),
    time: new RateLimiter({ ...limits.time, now }),
    authed: new RateLimiter({ ...limits.authed, now }),
    report: new RateLimiter({ ...limits.report, now }),
  };
  store.pruneReports(now());

  async function requireAccount(req) {
    const token = bearer(req);
    const verified = token ? tokens.verify(token, now()) : null;
    if (!verified) throw new HttpError(401, 'UNAUTHORIZED', 'token 缺失、过期或已撤销');
    const limit = limiters.authed.take(verified.accountId);
    if (!limit.ok) throw new HttpError(429, 'RATE_LIMITED', '请求过于频繁');
    return verified;
  }

  async function route(req) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    const key = `${method} ${url.pathname}`;

    if (key === 'GET /health') {
      return { status: 200, body: { ok: true, now: now(), db: 'ok' } };
    }

    if (key === 'GET /time') {
      const ip = clientIp(req, opts.trustProxy);
      if (!limiters.time.take(ip).ok) throw new HttpError(429, 'RATE_LIMITED', '请求过于频繁');
      return { status: 200, body: { now: now() } };
    }

    if (key === 'POST /auth/login') {
      const ip = clientIp(req, opts.trustProxy);
      const limit = limiters.login.take(ip);
      if (!limit.ok) throw new HttpError(429, 'RATE_LIMITED', '登录过于频繁');
      const body = await readBody(req);
      const result = await exchangeCode({ platform: body?.platform, code: body?.code, env });
      if (!result.ok) throw new HttpError(result.status ?? 401, result.code, result.message);
      const accountId = store.ensureAccount('tt', result.platformUid, now());
      const issued = tokens.issue(accountId, now());
      return { status: 200, body: { token: issued.token, accountId, expiresAt: issued.expiresAt } };
    }

    if (key === 'PUT /save/backup') {
      const { accountId } = await requireAccount(req);
      const body = await readBody(req);
      if (typeof body?.json !== 'string' || typeof body?.updatedAt !== 'number' || !Number.isFinite(body.updatedAt)) {
        throw new HttpError(400, 'INVALID_BODY', '需要 { json: string, updatedAt: number }');
      }
      const bytes = Buffer.byteLength(body.json, 'utf8');
      if (bytes > MAX_BODY) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '存档 JSON 超过 32KB');
      let parsed;
      try {
        parsed = JSON.parse(body.json);
      } catch {
        throw new HttpError(400, 'INVALID_SAVE', '存档 JSON 无法解析');
      }
      const schemaVersion = Number(parsed?.v);
      if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
        throw new HttpError(400, 'INVALID_SAVE', '存档缺少合法的 v 字段');
      }
      store.putSave(accountId, body.json, body.updatedAt, schemaVersion);
      return { status: 200, body: { ok: true, updatedAt: body.updatedAt, bytes, schemaVersion } };
    }

    if (key === 'GET /save/backup') {
      const { accountId } = await requireAccount(req);
      const row = store.getSave(accountId);
      if (!row) throw new HttpError(404, 'NOT_FOUND', '云端暂无备份');
      return { status: 200, body: { json: row.json, updatedAt: row.updated_at, schemaVersion: row.schema_version } };
    }

    if (key === 'DELETE /account') {
      const { accountId } = await requireAccount(req);
      store.deleteAccount(accountId, now());
      return { status: 200, body: { ok: true, deletedAt: now() } };
    }

    if (key === 'POST /name/check') {
      await requireAccount(req);
      const body = await readBody(req);
      const result = checkName(body?.name);
      return { status: 200, body: result };
    }

    if (key === 'POST /report') {
      const { accountId } = await requireAccount(req);
      if (!limiters.report.take(accountId).ok) throw new HttpError(429, 'RATE_LIMITED', '上报过于频繁');
      const body = await readBody(req);
      const { items, dropped } = sanitizeReport(body);
      store.addReport(accountId, JSON.stringify({ items }), now());
      return { status: 200, body: { ok: true, stored: items.length, dropped } };
    }

    throw new HttpError(404, 'NOT_FOUND', `无此端点：${key}`);
  }

  const server = http.createServer(async (req, res) => {
    const started = process.hrtime.bigint();
    const method = req.method ?? 'GET';
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    let status = 500;
    try {
      const result = await route(req);
      status = result.status;
      json(res, result.status, result.body);
    } catch (err) {
      const e = err instanceof HttpError ? err : new HttpError(500, 'INTERNAL', '服务内部错误');
      status = e.status;
      if (!(err instanceof HttpError)) {
        log({ level: 'error', method, path: pathname, message: err instanceof Error ? err.stack ?? err.message : String(err) });
      }
      if (!res.headersSent) json(res, e.status, { error: { code: e.code, message: e.message } });
      else res.end();
    } finally {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      log({ method, path: pathname, status, ms: Number(ms.toFixed(2)) });
    }
  });
  server.keepAliveTimeout = 5000;

  return {
    server,
    store,
    tokens,
    listen(port = 0, host = '0.0.0.0') {
      return new Promise((resolve) => server.listen(port, host, () => resolve(server.address())));
    },
    close() {
      return new Promise((resolve) => {
        server.close(() => {
          store.close();
          resolve();
        });
      });
    },
  };
}
