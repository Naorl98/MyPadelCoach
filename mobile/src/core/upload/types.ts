// The pieces an upload is made of. UploadService holds the rules (parts, retries, progress, cancelling, errors);
// an UploadPlatform supplies how bytes are read and sent on the phone (uploadPlatform.ts) or in the browser
// (uploadPlatform.web.ts). Tests supply their own.

/** A file chosen on the device. In the browser build the picker may hand over the Blob itself. */
export interface LocalFile { uri: string; size: number; blob?: Blob }

/** What one request sends: a file on disk (phone) or a Blob (browser). */
export type UploadBody =
  | { kind: 'file'; uri: string; temporary: boolean }
  | { kind: 'blob'; blob: Blob };

export interface UploadResponse { status: number; body: string }

/** Set by the caller to stop an upload; `abort` is set by the transport while a request is in flight. */
export interface Canceller { cancelled: boolean; abort: (() => void) | null }
export const canceller = (): Canceller => ({ cancelled: false, abort: null });
export function cancel(c: Canceller): void {
  c.cancelled = true;
  try { c.abort?.(); } catch { /* nothing in flight */ }
}
/** The upload was stopped by its caller. */
export class Cancelled extends Error { constructor() { super('cancelled'); } }

/** How bytes leave the device. Resolves with the server's answer whatever its status; rejects with ApiError(0) when unreached, Cancelled when aborted. */
export interface UploadTransport {
  put(url: string, body: UploadBody, headers: Record<string, string>, onProgress: (sent: number, total: number) => void, c: Canceller): Promise<UploadResponse>;
}

/** A file opened for sending, whole or a byte range at a time. */
export interface PartSource {
  whole(): Promise<UploadBody>;
  /** Exactly `length` bytes from `start`; rejects with ApiError(0, 'unreadable') when the file gives fewer. */
  range(start: number, length: number): Promise<UploadBody>;
  /** Frees what whole() or range() made (a temporary copy). */
  discard(body: UploadBody): void;
  close(): void;
}

export interface UploadPlatform {
  transport: UploadTransport;
  open(file: Pick<LocalFile, 'uri' | 'blob'>): Promise<PartSource>;
}
