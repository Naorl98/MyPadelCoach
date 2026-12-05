// The interface text: both languages complete, the app's own name everywhere, placeholders filled.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dictionary, fill, isLocale, isRtl, rebrand } from '../src/core/i18n/dictionaries';
import { errorText } from '../src/core/i18n/errorText';
import { ApiError } from '../src/core/http/ApiError';

const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
const keys = (v: unknown, at = ''): string[] => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).flatMap(([k, x]) => keys(x, `${at}.${k}`)) : [at]);

test('no older product name is left in either language', () => {
  for (const l of ['he', 'en'] as const) {
    const all = strings(dictionary(l));
    assert.ok(all.length > 500);
    assert.deepEqual(all.filter((s) => /RallyAlley|Víbora/.test(s)), []);
  }
});

test('Hebrew and English have the same keys', () => {
  assert.deepEqual(keys(dictionary('en')).sort(), keys(dictionary('he')).sort());
});

test('rebrand replaces names deep inside objects and lists, and leaves other values alone', () => {
  assert.deepEqual(rebrand({ a: 'Welcome to RallyAlley', b: ['Víbora', 1, null] }, 'X'), { a: 'Welcome to X', b: ['X', 1, null] });
});

test('fill, locales and direction', () => {
  assert.equal(fill('{n} of {total}', { n: 3, total: 5 }), '3 of 5');
  assert.equal(fill('{missing}!', {}), '!');
  assert.ok(isLocale('he') && isLocale('en') && !isLocale('fr') && !isLocale(null));
  assert.equal(isRtl('he'), true);
  assert.equal(isRtl('en'), false);
});

test('errorText: the screen\'s text for a known code, "no connection" when unreached, else general', () => {
  const t = dictionary('en').t;
  assert.equal(errorText(new ApiError(413, 'file_too_large'), t, { file_too_large: 'Too large' }), 'Too large');
  assert.equal(errorText(new ApiError(0, 'network'), t), t.errors.network);
  assert.equal(errorText(new ApiError(500, 'internal_error'), t), t.errors.generic);
  assert.equal(errorText(new Error('x'), t), t.errors.generic);
});
