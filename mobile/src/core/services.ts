// The app's single instances of the core services, wired together once. Everything else imports them from here.
import { makeApi } from '@/legacy/client/api';
import { config } from './config';
import { HttpClient } from './http/HttpClient';
import { sessionMode, sessionStore } from './session/sessionPlatform';

export { config };
export { deviceStore } from './storage/deviceStore';

export const http = new HttpClient({ base: config.apiBaseUrl, store: sessionStore, mode: sessionMode });

/** Every server call the app makes. Split into one service per feature in phase 3. */
export const api = makeApi(http.request);
