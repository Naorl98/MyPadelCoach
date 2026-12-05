// Browser build: the page's localStorage. The phone uses deviceStore.ts.
import type { KeyValueStore } from './KeyValueStore';

export class BrowserKeyValueStore implements KeyValueStore {
  async get(key: string): Promise<string | null> {
    try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
  }

  async set(key: string, value: string | null): Promise<void> {
    try {
      if (value === null) globalThis.localStorage?.removeItem(key);
      else globalThis.localStorage?.setItem(key, value);
    } catch { /* storage unavailable: the value lasts until the page closes */ }
  }
}

export const deviceStore: KeyValueStore = new BrowserKeyValueStore();
