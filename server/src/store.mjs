/**
 * 后端存储（T-21）：account / saves / reports 三张业务表 + tokens 鉴权表。
 * 使用 Node 22 内置 node:sqlite（无第三方依赖）；生产可替换为 Postgres，不改路由。
 */
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS account (
  account_id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  platform_uid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  UNIQUE (platform, platform_uid)
);
CREATE TABLE IF NOT EXISTS saves (
  account_id TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES account(account_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  redacted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_reports_account ON reports(account_id, created_at);
CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tokens_account ON tokens(account_id);
`;

export class Store {
  /** @param {{ dbPath?: string, now?: () => number }} opts */
  constructor(opts = {}) {
    const dbPath = opts.dbPath ?? ':memory:';
    if (dbPath !== ':memory:') mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    this.now = opts.now ?? (() => Date.now());
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    if (dbPath !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.db.exec(SCHEMA);
  }

  /** 按 (platform, platform_uid) 唯一；注销后再次登录会复用同一 account_id 并清空旧档 */
  ensureAccount(platform, platformUid, now = this.now()) {
    const found = this.db
      .prepare('SELECT account_id, revoked_at FROM account WHERE platform = ? AND platform_uid = ?')
      .get(platform, platformUid);
    if (found) {
      if (found.revoked_at !== null) {
        this.db.prepare('UPDATE account SET revoked_at = NULL, created_at = ? WHERE account_id = ?').run(now, found.account_id);
        this.db.prepare('DELETE FROM saves WHERE account_id = ?').run(found.account_id);
      }
      return found.account_id;
    }
    const accountId = randomUUID();
    this.db
      .prepare('INSERT INTO account (account_id, platform, platform_uid, created_at) VALUES (?, ?, ?, ?)')
      .run(accountId, platform, platformUid, now);
    return accountId;
  }

  getAccount(accountId) {
    return this.db.prepare('SELECT * FROM account WHERE account_id = ?').get(accountId) ?? null;
  }

  putSave(accountId, json, updatedAt, schemaVersion) {
    const bytes = Buffer.byteLength(json, 'utf8');
    this.db
      .prepare(
        `INSERT INTO saves (account_id, json, updated_at, schema_version) VALUES (?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at,
           schema_version = excluded.schema_version`,
      )
      .run(accountId, json, updatedAt, schemaVersion);
    return { bytes, updatedAt };
  }

  getSave(accountId) {
    return this.db.prepare('SELECT json, updated_at, schema_version FROM saves WHERE account_id = ?').get(accountId) ?? null;
  }

  /** 注销：删存档 + 埋点脱敏 + token 全撤销；account 行保留 7 天软删窗口（revoked_at） */
  deleteAccount(accountId, now = this.now()) {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('UPDATE account SET revoked_at = ? WHERE account_id = ?').run(now, accountId);
      this.db.prepare('DELETE FROM saves WHERE account_id = ?').run(accountId);
      this.db.prepare('UPDATE reports SET payload = ?, redacted = 1 WHERE account_id = ?').run('{"redacted":true}', accountId);
      this.db.prepare('UPDATE tokens SET revoked = 1 WHERE account_id = ?').run(accountId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  addReport(accountId, payload, now = this.now()) {
    this.db
      .prepare('INSERT INTO reports (account_id, payload, created_at) VALUES (?, ?, ?)')
      .run(accountId, payload, now);
  }

  listReports(accountId) {
    return this.db.prepare('SELECT payload, created_at, redacted FROM reports WHERE account_id = ? ORDER BY id').all(accountId);
  }

  /** 埋点 TTL 30 天：启动时清理，返回删除条数 */
  pruneReports(now = this.now(), ttlMs = 30 * 24 * 3600 * 1000) {
    const res = this.db.prepare('DELETE FROM reports WHERE created_at < ?').run(now - ttlMs);
    return Number(res.changes ?? 0);
  }

  saveToken(tokenHash, accountId, issuedAt, expiresAt) {
    this.db
      .prepare('INSERT INTO tokens (token_hash, account_id, issued_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, accountId, issuedAt, expiresAt);
  }

  getToken(tokenHash) {
    return this.db.prepare('SELECT * FROM tokens WHERE token_hash = ?').get(tokenHash) ?? null;
  }

  close() {
    this.db.close();
  }
}
