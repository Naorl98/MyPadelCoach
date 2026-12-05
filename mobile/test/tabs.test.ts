// The fixed bottom bar: the order asked for, in Hebrew (from the right edge) and in English (from the left edge).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { XDICTS } from '../src/legacy/client/strings';
import { TAB_ORDER, barRow, visualOrder } from '../src/lib/tabs';

test('in Hebrew the bar reads from the right edge: second hand, my coach, add, feed, chat', () => {
  assert.equal(barRow(true), 'row-reverse');
  // left to right on the screen, so the last one is at the right edge
  const seen = visualOrder(true);
  assert.deepEqual([...seen].reverse(), ['market', 'coach', 'upload', 'feed', 'chat']);
  assert.equal(seen[seen.length - 1], 'market');
  assert.equal(seen[0], 'chat');
  assert.equal(seen[2], 'upload'); // the plus stays in the middle
});

test('in English the same order starts at the left edge', () => {
  assert.equal(barRow(false), 'row');
  assert.deepEqual(visualOrder(false), ['market', 'coach', 'upload', 'feed', 'chat']);
});

test('every item of the bar has a visible label in both languages', () => {
  for (const lang of ['he', 'en'] as const) for (const name of TAB_ORDER) assert.ok(XDICTS[lang].tabs[name].trim().length > 0, `${lang}.${name}`);
  assert.equal(XDICTS.he.tabs.upload, 'הוספה');
  assert.equal(XDICTS.en.tabs.upload, 'Add');
});
