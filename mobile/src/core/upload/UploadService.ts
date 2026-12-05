// Every file the app sends goes through one UploadService: analysis videos, highlight-reel sources and feed clips
// in parts (the server's resumable multipart protocol), photos as one request. No React or React Native here.
import { ApiError, apiErrorFrom } from '../http/ApiError';
import type { HttpClient } from '../http/HttpClient';
import { Cancelled, canceller, type Canceller, type LocalFile, type UploadBody, type UploadPlatform, type UploadResponse } from './types';

export interface RetryPolicy {
  attempts: number;
  /** Wait before attempt `attempt + 1`, after attempt `attempt` failed. */
  delayMs(attempt: number): number;
  retryable(e: unknown): boolean;
}

/**
 * Five attempts per part, waiting 1, 2, 4 and 8 seconds between them. Retried: no connection, 429 and server
 * errors, and unexpected failures on the device. Not retried: other answers from the server (the request itself is
 * wrong) and a file that cannot be read.
 */
export const DEFAULT_RETRY: RetryPolicy = {
  attempts: 5,
  delayMs: (attempt) => 1000 * 2 ** (attempt - 1),
  retryable: (e) => {
    if (!(e instanceof ApiError)) return true;
    if (e.code === 'unreadable') return false;
    return e.status === 0 || e.status === 429 || e.status >= 500;
  },
};

export interface PartsOptions {
  /** Part numbers the server already has (resuming): they are skipped. */
  done?: ReadonlySet<number>;
  /** Bytes the server has so far, including parts already done. */
  onSent?: (bytes: number) => void;
  cancel?: Canceller;
}

export interface FileOptions {
  onProgress?: (sent: number, total: number) => void;
  cancel?: Canceller;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class UploadService {
  constructor(
    private readonly http: HttpClient,
    private readonly platform: UploadPlatform,
    private readonly retry: RetryPolicy = DEFAULT_RETRY,
    private readonly sleep: (ms: number) => Promise<void> = wait,
  ) {}

  /**
   * Sends `file` as parts 1..n to `${base}/parts/<n>` with PUT, one at a time, skipping parts already done.
   * A file that fits in one part is sent as it is; larger files are read one part at a time, so memory holds one
   * part at most. Rejects with Cancelled or ApiError.
   */
  async putParts(base: string, file: LocalFile, partSize: number, o: PartsOptions = {}): Promise<void> {
    if (!(partSize > 0)) throw new Error('partSize must be positive');
    const c = o.cancel ?? canceller();
    const done = o.done ?? new Set<number>();
    const total = Math.max(1, Math.ceil(file.size / partSize));
    const sizeOf = (n: number) => (n < total ? partSize : file.size - partSize * (total - 1));
    let sent = [...done].filter((n) => n >= 1 && n <= total).reduce((s, n) => s + sizeOf(n), 0);
    o.onSent?.(sent);
    const source = await this.platform.open(file);
    try {
      for (let n = 1; n <= total; n++) {
        if (done.has(n)) continue;
        const start = (n - 1) * partSize, length = sizeOf(n);
        for (let attempt = 1; ; attempt++) {
          if (c.cancelled) throw new Cancelled();
          let body: UploadBody | null = null;
          try {
            body = total === 1 ? await source.whole() : await source.range(start, length);
            if (c.cancelled) throw new Cancelled();
            const before = sent;
            await this.send(`${base}/parts/${n}`, body, 'application/octet-stream', 'part_failed', (b) => o.onSent?.(before + Math.min(length, b)), c);
            break;
          } catch (e) {
            if (e instanceof Cancelled || c.cancelled) throw new Cancelled();
            if (!this.retry.retryable(e) || attempt >= this.retry.attempts) throw e;
            await this.sleep(this.retry.delayMs(attempt));
          } finally {
            if (body) source.discard(body);
          }
        }
        sent += length;
        o.onSent?.(sent);
      }
    } finally {
      source.close();
    }
  }

  /** Sends `file` whole as the body of one PUT, without retries. Resolves with the server's JSON answer; rejects with Cancelled or ApiError. */
  async putFile<T>(path: string, file: Pick<LocalFile, 'uri' | 'blob'>, contentType: string, o: FileOptions = {}): Promise<T> {
    const c = o.cancel ?? canceller();
    const source = await this.platform.open(file);
    let body: UploadBody | null = null;
    try {
      body = await source.whole();
      const r = await this.send(path, body, contentType, 'error', (sent, total) => o.onProgress?.(sent, total), c);
      try { return JSON.parse(r.body) as T; } catch { return {} as T; }
    } finally {
      if (body) source.discard(body);
      source.close();
    }
  }

  /** One request with the session attached. A non-2xx answer becomes an ApiError; a refused session is reported to the HttpClient. */
  private async send(path: string, body: UploadBody, contentType: string, fallbackCode: string, onProgress: (sent: number, total: number) => void, c: Canceller): Promise<UploadResponse> {
    const auth = await this.http.authorize();
    const r = await this.platform.transport.put(this.http.url(path), body, { ...auth.headers, 'content-type': contentType }, onProgress, c);
    if (r.status >= 200 && r.status < 300) return r;
    const err = apiErrorFrom(r.status, r.body, fallbackCode);
    if (r.status === 401 && err.code === 'sign_in_required') await this.http.rejected(auth.token);
    throw err;
  }
}
