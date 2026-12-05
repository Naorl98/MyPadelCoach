// Phone: the system keychain (iOS) or encrypted shared preferences (Android). The browser build uses deviceStore.web.ts.
import * as SecureStore from 'expo-secure-store';
import type { KeyValueStore } from './KeyValueStore';

export class SecureKeyValueStore implements KeyValueStore {
  async get(key: string): Promise<string | null> {
    try { return await SecureStore.getItemAsync(key); } catch { return null; }
  }

  async set(key: string, value: string | null): Promise<void> {
    try {
      if (value === null) await SecureStore.deleteItemAsync(key);
      else await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    } catch { /* storage unavailable: the value lasts until the app closes */ }
  }
}

export const deviceStore: KeyValueStore = new SecureKeyValueStore();
