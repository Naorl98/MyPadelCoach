// Phone: files are read from disk and sent by the system's upload task, which reports real byte progress and can
// be cancelled. A byte range is first copied to a temporary file, so memory holds one part at most.
// The browser build uses uploadPlatform.web.ts.
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import { ApiError } from '../http/ApiError';
import { Cancelled, type PartSource, type UploadBody, type UploadPlatform, type UploadTransport } from './types';

const transport: UploadTransport = {
  async put(url, body, headers, onProgress, c) {
    if (body.kind !== 'file') throw new Error('the phone uploads files from disk');
    const task = new File(body.uri).createUploadTask(url, {
      httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, sessionType: 'foreground', headers,
      onProgress: (e) => onProgress(Number(e.bytesSent), Number(e.totalBytes)), // the native side reports a BigInt on iOS
    });
    c.abort = () => task.cancel();
    try {
      const r = await task.uploadAsync();
      return { status: r.status, body: r.body };
    } catch {
      if (c.cancelled) throw new Cancelled();
      throw new ApiError(0, 'network');
    } finally {
      c.abort = null;
    }
  },
};

let copies = 0;

async function open(file: { uri: string }): Promise<PartSource> {
  const source = new File(file.uri);
  return {
    async whole() { return { kind: 'file', uri: file.uri, temporary: false }; },
    async range(start, length) {
      const dir = new Directory(Paths.cache, 'upload');
      dir.create({ idempotent: true, intermediates: true });
      const part = new File(dir, `part-${Date.now()}-${++copies}.bin`);
      const handle = source.open();
      let bytes: Uint8Array;
      try { handle.offset = start; bytes = await handle.readBytes(length); } finally { handle.close(); }
      if (bytes.byteLength !== length) throw new ApiError(0, 'unreadable');
      part.create({ overwrite: true });
      await part.write(bytes);
      return { kind: 'file', uri: part.uri, temporary: true };
    },
    discard(body: UploadBody) {
      if (body.kind === 'file' && body.temporary) {
        try { const f = new File(body.uri); if (f.exists) f.delete(); } catch { /* the cache is cleared by the system anyway */ }
      }
    },
    close() { /* nothing held open between parts */ },
  };
}

export const uploadPlatform: UploadPlatform = { transport, open };
