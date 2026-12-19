import type { StorageService } from '../platform/interfaces';
import {
  SAVE_VERSION,
  normalizeSave,
  validateSaveShape,
  type SaveV1,
} from './SaveSchema';
import { runMigrations, type RawSave } from './migrations';

export const SAVE_KEY = 'save_main_v1';
export const BACKUP_KEY = 'save_main_v1_backup';

export interface SaveEnvelope {
  h: string;
  b: SaveV1;
}

export interface LoadResult {
  save: SaveV1;
  source: 'local' | 'backup' | 'new';
  migratedFrom?: number;
  error?: string;
}

export interface WriteResult {
  ok: boolean;
  ms: number;
  bytes: number;
  error?: string;
}

export type SaveReason = 'settle' | 'purchase' | 'chore' | 'ad' | 'hide' | 'manual';

/** FNV-1a 32bit，用于“写入后回读校验”，不用于安全用途 */
export function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function encodeEnvelope(save: SaveV1): { payload: string; bytes: number; hash: string } {
  const body = JSON.stringify(save);
  const hash = fnv1a(body);
  const payload = JSON.stringify({ h: hash, b: body } satisfies { h: string; b: string });
  return { payload, bytes: new TextEncoder().encode(payload).length, hash };
}

export function decodeEnvelope(raw: string | null): SaveV1 | null {
  if (!raw) return null;
  let env: { h?: unknown; b?: unknown };
  try {
    env = JSON.parse(raw) as { h?: unknown; b?: unknown };
  } catch {
    return null;
  }
  if (typeof env.h !== 'string' || typeof env.b !== 'string') return null;
  if (fnv1a(env.b) !== env.h) return null;
  try {
    return JSON.parse(env.b) as SaveV1;
  } catch {
    return null;
  }
}

export interface SaveServiceOptions {
  storage: StorageService;
  createNew: () => SaveV1;
  vitality: { min: number; cap: number };
  now?: () => number;
  warn?: (msg: string) => void;
}

/**
 * 单键存档（save_main_v1 唯一权威）。
 * 写入：序列化 → hash → 写主键 → 立即回读校验；失败才写 backup 并保留内存态。
 */
export class SaveService {
  private readonly storage: StorageService;
  private readonly createNew: () => SaveV1;
  private readonly vitality: { min: number; cap: number };
  private readonly now: () => number;
  private readonly warn: (msg: string) => void;

  constructor(opts: SaveServiceOptions) {
    this.storage = opts.storage;
    this.createNew = opts.createNew;
    this.vitality = opts.vitality;
    this.now = opts.now ?? (() => Date.now());
    this.warn = opts.warn ?? (() => undefined);
  }

  load(): LoadResult {
    const main = this.tryLoad(this.storage.get(SAVE_KEY));
    if (main.save) {
      return { save: normalizeSave(main.save, this.vitality), source: 'local', migratedFrom: main.migratedFrom };
    }
    const backup = this.tryLoad(this.storage.get(BACKUP_KEY));
    if (backup.save) {
      this.warn(`主档损坏，已从 backup 恢复：${main.error ?? ''}`);
      return { save: normalizeSave(backup.save, this.vitality), source: 'backup', migratedFrom: backup.migratedFrom };
    }
    return { save: normalizeSave(this.createNew(), this.vitality), source: 'new', error: main.error };
  }

  save(save: SaveV1, reason: SaveReason): WriteResult {
    const started = this.now();
    let payload: string;
    let bytes: number;
    let hash: string;
    try {
      const encoded = encodeEnvelope({ ...save, updatedAt: this.now() });
      payload = encoded.payload;
      bytes = encoded.bytes;
      hash = encoded.hash;
      save.updatedAt = this.now();
    } catch (e) {
      return { ok: false, ms: this.now() - started, bytes: 0, error: `序列化失败：${String(e)}` };
    }

    try {
      this.storage.set(SAVE_KEY, payload);
      const readback = this.storage.get(SAVE_KEY);
      if (readback !== payload) throw new Error('回读校验失败');
    } catch (e) {
      this.storage.set(BACKUP_KEY, payload);
      return {
        ok: false,
        ms: this.now() - started,
        bytes,
        error: `${reason} 写入失败，已保留内存态：${String(e)} hash=${hash}`,
      };
    }
    if (bytes > 24 * 1024) this.warn(`存档体积 ${bytes}B > 24KB 告警线`);
    return { ok: true, ms: this.now() - started, bytes };
  }

  raw(): string | null {
    return this.storage.get(SAVE_KEY);
  }

  clearLocal(): void {
    this.storage.remove(SAVE_KEY);
    this.storage.remove(BACKUP_KEY);
  }

  private tryLoad(raw: string | null): { save?: SaveV1; migratedFrom?: number; error?: string } {
    const decoded = decodeEnvelope(raw);
    if (!decoded) return { error: raw ? 'hash/JSON 校验失败' : '无本地存档' };
    const shape = validateSaveShape(decoded);
    if (!shape.ok) return { error: `schema 校验失败：${shape.errors.join('; ')}` };
    const version = (decoded as unknown as RawSave).v;
    if (version > SAVE_VERSION) {
      return { error: `存档版本 v${version} 高于客户端 v${SAVE_VERSION}，请更新版本` };
    }
    if (version < SAVE_VERSION) {
      // 迁移前备份，成功后才允许继续（调用方在 save() 成功后清理 backup 的策略由发布流程控制）
      this.storage.set(BACKUP_KEY, raw as string);
      const migrated = runMigrations(decoded as unknown as RawSave, version, SAVE_VERSION) as unknown as SaveV1;
      const check = validateSaveShape(migrated);
      if (!check.ok) return { error: `迁移后 schema 非法：${check.errors.join('; ')}` };
      this.storage.remove(BACKUP_KEY);
      return { save: migrated, migratedFrom: version };
    }
    return { save: decoded };
  }
}
