// Phone: a protected file is downloaded with the session into the cache, read, and removed again.
// The browser build uses download.web.ts.
import { Directory, File, Paths } from 'expo-file-system';
import type { HttpClient } from '../http/HttpClient';

let downloads = 0;

/** A protected picture as a data: URL (for the 360° page, which has no session of its own). */
export async function downloadAsDataUrl(http: HttpClient, path: string): Promise<string> {
  const { headers } = await http.authorize();
  const dir = new Directory(Paths.cache, 'viewer');
  dir.create({ idempotent: true, intermediates: true });
  const dest = new File(dir, `${Date.now()}-${++downloads}.jpg`);
  const f = await File.downloadFileAsync(http.url(path), dest, { headers, idempotent: true });
  try { return `data:image/jpeg;base64,${await f.base64()}`; } finally { try { f.delete(); } catch { /* already gone */ } }
}
