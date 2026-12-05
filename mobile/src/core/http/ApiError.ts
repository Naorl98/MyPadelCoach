/**
 * A request that did not succeed. `status` 0 means the server was not reached (no network, or the request was
 * cut off); otherwise it is the HTTP status. `code` is the server's error code (`sign_in_required`,
 * `file_too_large`, …) when it sent one.
 */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public data?: unknown) {
    super(message || code);
  }
}

/** The error a failed response describes: the server's JSON error code when the body has one, else `fallback`. */
export function apiErrorFrom(status: number, body: string, fallback: string): ApiError {
  let data: { error?: string; message?: string } = {};
  try { data = JSON.parse(body) ?? {}; } catch { /* not JSON */ }
  return new ApiError(status, data.error ?? fallback, data.message, data);
}
