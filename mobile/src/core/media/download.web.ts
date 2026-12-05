// Browser build: the page's cookie carries the session. The phone uses download.ts.
import type { HttpClient } from '../http/HttpClient';

/** A protected picture as a data: URL (for the 360° page, which has no session of its own). */
export async function downloadAsDataUrl(http: HttpClient, path: string): Promise<string> {
  const blob = await (await http.send('GET', path, {})).blob();
  return new Promise((ok, bad) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result));
    fr.onerror = () => bad(new Error('read'));
    fr.readAsDataURL(blob);
  });
}
