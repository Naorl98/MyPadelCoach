// Pure rules behind the highlight reel and the venue directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSegments, reelCandidates, REEL } from '../src/shared/reel';
import { formatPhone, navLinks } from '../src/shared/venue';
import { matchVenue, normName, parseOverpass } from '../src/shared/venuematch';

test('reel candidates: context stops at dead time, uncertain exchanges are marked, the player in view is preferred', () => {
  const points = [
    { start: 10, end: 16, source: 'auto' as const, status: 'supported' },
    { start: 30, end: 36, source: 'auto' as const, status: null },
    { start: 50, end: 58, source: 'user' as const, status: null },
  ];
  const timeline = [{ start: 16.4, end: 29, state: 'pause' }, { start: 0, end: 9.5, state: 'ball_collection' }];
  const c = reelCandidates(70, points, timeline, [{ id: 1, start: 49, end: 60 }], [1]);
  const first = c.find((k) => k.start < 12)!;
  assert.equal(first.start, 9.5); // not into the ball pickup
  assert.equal(first.end, 16.4); // not into the pause
  assert.equal(c[0].why, 'last_exchange'); // the last reliable exchange, with the player in view, ranks first
  assert.equal(c[0].uncertain, false);
  const weak = c.find((k) => k.start > 25 && k.start < 40)!;
  assert.equal(weak.uncertain, true);
  assert.equal(weak.why, 'uncertain');
  assert.deepEqual(reelCandidates(70, [], [], [], null), []); // nothing known: nothing invented
});

test('reel edit rules', () => {
  const src = new Map([['a', { duration: 40 }], ['b', { duration: null }]]);
  assert.equal(checkSegments([], src), 'no_segments');
  assert.equal(checkSegments([{ sourceId: 'x', start: 0, end: 5 }], src), 'unknown_source');
  assert.equal(checkSegments([{ sourceId: 'a', start: 0, end: 1 }], src), 'segment_too_short');
  assert.equal(checkSegments([{ sourceId: 'a', start: 0, end: REEL.maxSeg + 2 }], src), 'segment_too_long');
  assert.equal(checkSegments([{ sourceId: 'a', start: 35, end: 45 }], src), 'segment_outside_source');
  assert.equal(checkSegments([{ sourceId: 'a', start: 0, end: 10 }, { sourceId: 'a', start: 8, end: 14 }], src), 'segments_overlap');
  assert.equal(checkSegments([{ sourceId: 'a', start: 0, end: 10 }, { sourceId: 'b', start: 8, end: 14 }], src), null);
  assert.equal(checkSegments(Array.from({ length: 4 }, (_, i) => ({ sourceId: 'b', start: i * 30, end: i * 30 + 18 })), src), 'reel_too_long');
});

test('venue matching: same venue, a branch elsewhere, and the ambiguous case', () => {
  const known = [{ id: 'c1', name: 'Padel Time', name_he: 'פאדל טיים', name_en: null, aliases: '', city: 'תל אביב', lat: 32.08, lng: 34.78, status: 'active' }];
  assert.deepEqual(matchVenue({ externalId: 'n/1', name: 'padel time', lat: 32.0801, lng: 34.7801 }, known), { kind: 'same', id: 'c1' });
  assert.equal(matchVenue({ externalId: 'n/2', name: 'Padel Time', lat: 32.79, lng: 34.99 }, known).kind, 'new'); // another branch
  assert.equal(matchVenue({ externalId: 'n/3', name: 'Padel Time Club', lat: 32.085, lng: 34.785 }, known).kind, 'maybe');
  assert.equal(matchVenue({ externalId: 'n/4', name: 'Padel Time' }, known).kind, 'maybe'); // no place to compare
  assert.equal(matchVenue({ externalId: 'n/5', name: 'Sea Padel', lat: 31.2, lng: 34.8 }, known).kind, 'new');
  assert.equal(normName('Padel-Time!'), normName('padel time'));
});

test('overpass elements: unnamed ones are counted, elements of one venue collapse', () => {
  const r = parseOverpass({ elements: [
    { type: 'way', id: 1, center: { lat: 32.1, lon: 34.8 }, tags: { name: 'Padel X', 'addr:city': 'חיפה', phone: '+972 4 555 0100', website: 'http://x.example' } },
    { type: 'node', id: 2, lat: 32.1001, lon: 34.8001, tags: { name: 'Padel X' } },
    { type: 'node', id: 3, lat: 31, lon: 35, tags: { sport: 'padel' } },
  ] });
  assert.equal(r.found.length, 1);
  assert.equal(r.unnamed, 1);
  assert.equal(r.found[0].externalId, 'way/1');
});

test('venue quick actions are built from stored details only', () => {
  const l = navLinks({ lat: 32.1, lng: 34.8 }, 'Padel X');
  assert.match(l.google, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=32\.1,34\.8$/);
  assert.match(l.waze, /ll=32\.1,34\.8&navigate=yes/);
  assert.match(l.apple, /^https:\/\/maps\.apple\.com\/\?daddr=32\.1,34\.8/);
  assert.equal(formatPhone('+97235550100'), '03-555-0100');
  assert.equal(formatPhone('0525550100'), '052-555-0100');
  assert.equal(formatPhone('*2345'), '*2345');
});

test('a venue without coordinates navigates by its verified address; with neither there is no navigation', async () => {
  const { venueNavLinks } = await import('../src/shared/venue');
  assert.equal(venueNavLinks({ name: 'X', location: null, address: null }), null);
  const a = venueNavLinks({ name: 'X', location: null, address: 'דוד רמז 96, ראשון לציון' })!;
  assert.match(a.waze, /^https:\/\/waze\.com\/ul\?q=%D7%93/);
  assert.match(a.google, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=%D7%93/);
  assert.match(venueNavLinks({ name: 'X', location: { lat: 32, lng: 34.8 }, address: 'a' })!.waze, /ll=32,34\.8/);
});

test('the reviewed venue backlog: one final status per candidate, nothing invented, branches separate', async () => {
  const { readFileSync } = await import('node:fs');
  const { decisions } = JSON.parse(readFileSync(new URL('../data/venue-decisions-2026-12.json', import.meta.url), 'utf8')) as { decisions: { court: string; status: string; into?: string; note?: string; externalId?: string; venue?: Record<string, unknown> }[] };
  assert.equal(new Set(decisions.map((d) => d.court)).size, decisions.length, 'each candidate is decided once');
  const live = new Set<string>();
  for (const d of decisions) {
    assert.ok(['verified', 'matched', 'duplicate', 'non_padel', 'closed', 'unresolved'].includes(d.status));
    if (d.status === 'verified' || d.status === 'matched') {
      const v = d.venue!;
      assert.ok(String(v.name).length >= 2 && v.city, `${d.court} has a name and a city`);
      for (const k of ['website', 'bookingUrl']) assert.ok(v[k] === null || /^https:\/\//.test(String(v[k])), `${d.court} ${k} is https`);
      const id = d.status === 'matched' ? d.into! : d.court;
      assert.ok(!live.has(id), `${id} is one community`); live.add(id);
    } else assert.ok(d.note, `${d.court} says why`);
  }
  for (const d of decisions.filter((x) => x.status === 'duplicate')) assert.ok(live.has(d.into!), `${d.court} merges into a live venue`);
  // provider data: only the place id travels with a decision
  assert.ok(decisions.every((d) => !('rating' in d) && !('googleName' in d)));
});
