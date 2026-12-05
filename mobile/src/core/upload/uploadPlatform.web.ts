// Browser build: the picked file is a Blob (or a blob: address), sliced per part and sent with XMLHttpRequest, which
// reports bytes as they leave. The page's cookie carries the session. The phone uses uploadPlatform.ts.
import { ApiError } from '../http/ApiError';
import { Cancelled, type PartSource, type UploadPlatform, type UploadTransport } from './types';

const transport: UploadTransport = {
  put(url, body, headers, onProgress, c) {
    if (body.kind !== 'blob') return Promise.reject(new Error('the browser uploads Blobs'));
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
      xhr.upload.onprogress = (e) => onProgress(e.loaded, e.lengthComputable ? e.total : body.blob.size);
      xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText });
      xhr.onerror = () => reject(new ApiError(0, 'network'));
      xhr.onabort = () => reject(new Cancelled());
      c.abort = () => xhr.abort();
      xhr.send(body.blob);
    }).finally(() => { c.abort = null; }) as Promise<{ status: number; body: string }>;
  },
};

async function open(file: { uri: string; blob?: Blob }): Promise<PartSource> {
  const blob = file.blob ?? (await (await fetch(file.uri)).blob());
  return {
    async whole() { return { kind: 'blob', blob }; },
    async range(start, length) {
      const part = blob.slice(start, start + length, 'application/octet-stream');
      if (part.size !== length) throw new ApiError(0, 'unreadable');
      return { kind: 'blob', blob: part };
    },
    discard() { /* slices are released with the page */ },
    close() { /* nothing held open */ },
  };
}

export const uploadPlatform: UploadPlatform = { transport, open };
