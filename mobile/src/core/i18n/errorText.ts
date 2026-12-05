import { ApiError } from '../http/ApiError';
import type { Strings } from './dictionaries';

/**
 * A message for a failed request, in the interface language: the screen's own text for a known error code,
 * else "no connection" when the server was not reached, else a general message.
 */
export function errorText(e: unknown, t: Strings, known?: Record<string, string>): string {
  if (e instanceof ApiError) {
    if (known?.[e.code]) return known[e.code];
    if (e.status === 0) return t.errors.network;
  }
  return t.errors.generic;
}
