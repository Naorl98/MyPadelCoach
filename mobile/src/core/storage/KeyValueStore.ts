/** Small text values kept on the device. Never throws: when storage is unavailable, reads give null and writes do nothing. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  /** null removes the key */
  set(key: string, value: string | null): Promise<void>;
}

/** In memory only, for tests. */
export class MemoryKeyValueStore implements KeyValueStore {
  private readonly values = new Map<string, string>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async set(key: string, value: string | null) { if (value === null) this.values.delete(key); else this.values.set(key, value); }
}
