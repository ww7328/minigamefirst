import type { CloudService, StorageService } from '../src/platform/interfaces';

export class MemoryStorage implements StorageService {
  readonly map = new Map<string, string>();

  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  set(key: string, value: string): boolean {
    this.map.set(key, value);
    return true;
  }

  remove(key: string): void {
    this.map.delete(key);
  }

  bytes(key: string): number {
    const v = this.get(key);
    return v ? new TextEncoder().encode(v).length : 0;
  }
}

export function fakeCloud(serverTime: number | null): CloudService {
  return {
    async serverTime() {
      return serverTime;
    },
    async backupPut() {
      return false;
    },
    async backupGet() {
      return null;
    },
    async deleteAccount() {
      return false;
    },
    async nameCheck() {
      return 'error';
    },
    async report() {
      return false;
    },
  };
}
