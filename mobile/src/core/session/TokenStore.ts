import type { KeyValueStore } from '../storage/KeyValueStore';

/** Where the session token is kept between launches. */
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string | null): Promise<void>;
}

/** The token under one key of a KeyValueStore. */
export class StoredToken implements TokenStore {
  constructor(private readonly store: KeyValueStore, private readonly key: string) {}
  get() { return this.store.get(this.key); }
  set(token: string | null) { return this.store.set(this.key, token); }
}

/** Keeps nothing: the browser build's session lives in the browser's own cookie. */
export class NoToken implements TokenStore {
  async get() { return null; }
  async set() { /* the browser holds the cookie */ }
}
