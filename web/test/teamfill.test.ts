import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoTeam } from '../src/client/teamFill';

const tr = (id: number, start: number, end: number, side: 'near' | 'far', on = 1) => ({ id, start, end, n: Math.round((end - start) * 10), side, on_court_frac: on });
// one near player tracked throughout (1), the other lost and found four times (3, 10, 14, 18); two far players
const tracks = [tr(1, 0, 31, 'near'), tr(3, 0, 8, 'near'), tr(10, 7, 10.5, 'near'), tr(14, 20, 24.7, 'near'), tr(18, 27.8, 31, 'near'), tr(4, 0, 31, 'far'), tr(2, 0, 30.8, 'far'), tr(30, 5, 9, 'near', 0.1)];

test('fragments seen at the same time as one of the pair are suggested as the other', () => {
  assert.deepEqual(autoTeam(tracks, { 10: 'me', 1: 'partner' }), { 10: 'me', 1: 'partner', 3: 'me', 14: 'me', 18: 'me' });
  assert.deepEqual(autoTeam(tracks, { 1: 'me', 3: 'partner' }), { 1: 'me', 3: 'partner', 10: 'partner', 14: 'partner', 18: 'partner' });
});

test('nothing is guessed without both players, across the net, off the court, or when a fragment fits both or neither', () => {
  assert.deepEqual(autoTeam(tracks, { 10: 'me' }), { 10: 'me' });
  const far = autoTeam(tracks, { 10: 'me', 1: 'partner' });
  assert.ok(!(4 in far) && !(2 in far) && !(30 in far));
  // two short fragments that never overlap: the third could be either of them
  const loose = [tr(1, 0, 5, 'near'), tr(2, 10, 15, 'near'), tr(3, 20, 25, 'near')];
  assert.deepEqual(autoTeam(loose, { 1: 'me', 2: 'partner' }), { 1: 'me', 2: 'partner' });
  // a choice the user already made is never overwritten
  assert.equal(autoTeam(tracks, { 10: 'me', 1: 'partner', 14: 'none' })[14], 'none');
});
