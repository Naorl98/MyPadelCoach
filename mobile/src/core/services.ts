// The app's single instances of the core services, wired together once. Everything else imports them from here.
import { makeApi } from '@/legacy/client/api';
import { config } from './config';
import { HttpClient } from './http/HttpClient';
import { downloadAsDataUrl } from './media/download';
import { mediaSource } from './media/mediaSource';
import { sessionMode, sessionStore } from './session/sessionPlatform';
import { UploadService } from './upload/UploadService';
import { uploadPlatform } from './upload/uploadPlatform';

export { config };
export { deviceStore } from './storage/deviceStore';

export const http = new HttpClient({ base: config.apiBaseUrl, store: sessionStore, mode: sessionMode });

/** Every server call the app makes. Split into one service per feature in phase 3. */
export const api = makeApi(http.request);

export const uploads = new UploadService(http, uploadPlatform);

export const media = {
  /** An address the server gave, as an image or video source with the session attached. */
  source: (path: string | null | undefined) => mediaSource(http, path),
  /** A protected picture as a data: URL. */
  dataUrl: (path: string) => downloadAsDataUrl(http, path),
};
