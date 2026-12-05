// The server contract: every call the app makes sends the same method, path and body as recorded in
// test/api-contract.json. A failure here means a request to the server changed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import contract from './api-contract.json';
import { apis, CASES, recorder, UPLOAD_CASES } from './api-contract.cases';

const plain = (v: unknown) => JSON.parse(JSON.stringify(v)); // as sent: keys with undefined values are dropped

test('every call matches the recorded contract', async () => {
  const recorded = contract as Record<string, unknown>;
  const seen = new Set<string>();
  for (const [feature, method, args] of CASES) {
    const key = `${feature}.${method}(${JSON.stringify(args)})`;
    const r = recorder();
    const api = apis(r.http, r.uploads)[feature] as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    assert.equal(typeof api[method], 'function', `${feature}.${method} exists`);
    await api[method](...args);
    assert.equal(r.calls.length, 1, `${key} makes one request`);
    assert.deepEqual(plain(r.calls[0]), recorded[key], key);
    seen.add(key);
  }
  assert.deepEqual(Object.keys(recorded).filter((k) => !seen.has(k)), [], 'every recorded call is still made');
});

test('photo and clip uploads go to the same addresses through the uploader', async () => {
  for (const [feature, method, args, expected] of UPLOAD_CASES) {
    const r = recorder();
    const api = apis(r.http, r.uploads)[feature] as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    await api[method](...args);
    assert.deepEqual(r.calls, [expected], `${feature}.${method}`);
  }
});

test('a listing change is announced to listeners of that listing and of all listings', async () => {
  const r = recorder();
  const { market } = apis(r.http, r.uploads);
  const heard: string[] = [];
  const offAll = market.onListingChanged(() => heard.push('all'));
  const offOne = market.onListingChanged(() => heard.push('l1'), 'l1');
  await market.patchListing('l1', { priceIls: 1 });
  await market.listingAct('l2', 'sold');
  offOne();
  await market.deleteListing('l1');
  offAll();
  await market.deleteListing('l1');
  assert.deepEqual(heard, ['all', 'l1', 'all', 'all']);
});
