// The pure helpers behind the reel editor and the venue card.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReelSeg, ReelSource } from '../src/features/reels/types';
import { candidateOf, editProblem, fromOffer, isUncertain, moveSeg, offers, sameEdit, stamp, totalSeconds, trimSeg } from '../src/lib/reelEdit';
import { bookingAction, navOptions, openFirst } from '../src/lib/venueLinks';

const L = { minSeg: 2, maxSeg: 20 };
const src = (id: string, duration: number | null, cands: [number, number, boolean][] = []): ReelSource => ({
  id, kind: 'video', videoId: `v_${id}`, title: id, status: 'ready', duration, hasAudio: true, identified: true,
  candidates: cands.map(([start, end, uncertain]) => ({ start, end, uncertain, score: 1, why: uncertain ? 'uncertain' : 'exchange' })),
});

test('stamp shows minutes, seconds and a half second only when there is one', () => {
  assert.equal(stamp(0), '0:00');
  assert.equal(stamp(12), '0:12');
  assert.equal(stamp(75.5), '1:15.5');
  assert.equal(stamp(59.96), '1:00');
});

test('moveSeg swaps neighbours and leaves the list alone at the ends', () => {
  const a = ['a', 'b', 'c'];
  assert.deepEqual(moveSeg(a, 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(moveSeg(a, 2, -1), ['a', 'c', 'b']);
  assert.equal(moveSeg(a, 0, -1), a);
  assert.equal(moveSeg(a, 2, 1), a);
});

test('trimSeg moves an edge in half seconds inside the source and the length limits', () => {
  const g = { sourceId: 's', start: 10, end: 14 };
  assert.deepEqual(trimSeg(g, 'start', -0.5, L, 30), { sourceId: 's', start: 9.5, end: 14 });
  assert.deepEqual(trimSeg(g, 'end', 0.5, L, 30), { sourceId: 's', start: 10, end: 14.5 });
  // never before the beginning, never past the end of the source
  assert.equal(trimSeg({ ...g, start: 0 }, 'start', -0.5, L, 30).start, 0);
  assert.equal(trimSeg({ ...g, end: 30 }, 'end', 0.5, L, 30).end, 30);
  assert.equal(trimSeg({ ...g, end: 29.8 }, 'end', 0.5, L, 30).end, 30);
  // unknown length: the end may move on
  assert.equal(trimSeg(g, 'end', 0.5, L, null).end, 14.5);
  // never shorter than the minimum, never longer than the maximum
  const short = { sourceId: 's', start: 10, end: 12 };
  assert.equal(trimSeg(short, 'start', 0.5, L, 30), short);
  assert.equal(trimSeg(short, 'end', -0.5, L, 30), short);
  const long = { sourceId: 's', start: 5, end: 25 };
  assert.equal(trimSeg(long, 'start', -0.5, L, 60), long);
  assert.equal(trimSeg(long, 'end', 0.5, L, 60), long);
});

test('an excerpt is "uncertain" when the server says so, or when the suggestion it was cut from is', () => {
  const sources = [src('a', 60, [[5, 10, true], [20, 30, false]])];
  assert.equal(isUncertain({ sourceId: 'a', start: 5.5, end: 10 }, sources), true);
  assert.equal(isUncertain({ sourceId: 'a', start: 20, end: 29 }, sources), false);
  assert.equal(isUncertain({ sourceId: 'a', start: 5, end: 10, uncertain: false }, sources), false);
  assert.equal(isUncertain({ sourceId: 'a', start: 40, end: 45 }, sources), false);
  assert.equal(candidateOf({ sourceId: 'zz', start: 5, end: 10 }, sources), null);
});

test('offers lists unused suggestions of ready sources in the order of the video', () => {
  const a = src('a', 60, [[20, 30, false], [5, 10, true]]);
  const b: ReelSource = { ...src('b', 40, [[1, 6, false]]), status: 'uploading' };
  const segs: ReelSeg[] = [{ sourceId: 'a', start: 20.5, end: 29 }];
  const o = offers([a, b], segs);
  assert.deepEqual(o.map((v) => [v.sourceId, v.cand.start]), [['a', 5]]);
  assert.deepEqual(fromOffer(o[0]), { sourceId: 'a', start: 5, end: 10, uncertain: true, why: 'uncertain' });
  assert.equal(offers([a], []).length, 2);
});

test('editProblem answers the code the server would, and totals add up', () => {
  const sources = [src('a', 30)];
  assert.equal(editProblem([{ sourceId: 'a', start: 0, end: 5 }], sources), null);
  assert.equal(editProblem([], sources), 'no_segments');
  assert.equal(editProblem([{ sourceId: 'a', start: 0, end: 1 }], sources), 'segment_too_short');
  assert.equal(editProblem([{ sourceId: 'a', start: 20, end: 35 }], sources), 'segment_outside_source');
  assert.equal(editProblem([{ sourceId: 'a', start: 0, end: 5 }, { sourceId: 'a', start: 4, end: 9 }], sources), 'segments_overlap');
  assert.equal(editProblem([{ sourceId: 'x', start: 0, end: 5 }], sources), 'unknown_source');
  assert.equal(totalSeconds([{ start: 0, end: 5.5 }, { start: 10, end: 12 }]), 7.5);
  assert.equal(sameEdit([{ sourceId: 'a', start: 0, end: 5 }], [{ sourceId: 'a', start: 0, end: 5, uncertain: true }]), true);
  assert.equal(sameEdit([{ sourceId: 'a', start: 0, end: 5 }], [{ sourceId: 'a', start: 0.5, end: 5 }]), false);
  assert.equal(sameEdit(null, []), false);
});

test('booking: the app first and the page as fallback; a website only when that is all that is known', () => {
  assert.deepEqual(bookingAction({ booking: 'book', bookingAppUrl: 'app://x', bookingUrl: 'https://b', website: 'https://w' }), { kind: 'book', urls: ['app://x', 'https://b'] });
  assert.deepEqual(bookingAction({ booking: 'book', bookingAppUrl: null, bookingUrl: 'https://b', website: null }), { kind: 'book', urls: ['https://b'] });
  assert.deepEqual(bookingAction({ booking: 'site', bookingAppUrl: null, bookingUrl: null, website: 'https://w' }), { kind: 'site', urls: ['https://w'] });
  assert.equal(bookingAction({ booking: 'book', bookingAppUrl: null, bookingUrl: null, website: 'https://w' }), null);
  assert.equal(bookingAction({ booking: 'site', bookingAppUrl: null, bookingUrl: null, website: null }), null);
  assert.equal(bookingAction({ booking: null, bookingAppUrl: null, bookingUrl: 'https://b', website: 'https://w' }), null);
});

test('navigation: nothing without a location, Apple Maps on iOS only, a web map last', () => {
  assert.deepEqual(navOptions({ location: null, name: 'x' }, 'ios'), []);
  const at = { location: { lat: 32.1, lng: 34.8 }, name: 'מועדון' };
  assert.deepEqual(navOptions(at, 'ios').map((o) => o.app), ['google', 'waze', 'apple', 'web']);
  assert.deepEqual(navOptions(at, 'android').map((o) => o.app), ['google', 'waze', 'web']);
  assert.match(navOptions(at, 'android')[0].url, /destination=32\.1,34\.8/);
  // no coordinates, but a verified address: the same choices, searching the address
  const byAddress = navOptions({ location: null, name: 'x', address: 'Remez 96, Rishon' }, 'android');
  assert.deepEqual(byAddress.map((o) => o.app), ['google', 'waze', 'web']);
  assert.match(byAddress[1].url, /waze\.com\/ul\?q=Remez/);
});

test('openFirst falls back to the next address when one cannot be opened', async () => {
  const tried: string[] = [];
  const open = async (u: string) => { tried.push(u); if (u.startsWith('app:')) throw new Error('no app'); };
  assert.equal(await openFirst(['app://x', 'https://b'], open), true);
  assert.deepEqual(tried, ['app://x', 'https://b']);
  assert.equal(await openFirst(['app://x'], open), false);
  assert.equal(await openFirst([], open), false);
});
