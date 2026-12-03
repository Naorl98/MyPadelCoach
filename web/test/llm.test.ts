// The Gemini step is optional wording polish. These tests stub the provider (no key, no network)
// and check the guarantees around it: text-only payload, validation, and fallback.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzePoint, buildReport } from '../src/shared/coach/engine';
import type { Report } from '../src/shared/coach/types';
import { buildPrompt, llmEnabled, polishReport, validatePolish } from '../src/worker/llm';
import { IDENTITY, makeInput } from './fixture';

function report(): Report {
  const input = makeInput(['staggered']);
  const spec = { id: 'p0', idx: 0, start: 0.5, end: 14, confirmed: true };
  const opts = { mode: 'open' as const, level: 'beginner' as const, focus: [], locale: 'en' as const };
  return buildReport({ videoId: 'v_secret_video_id', rev: 1, input, opts, points: [{ spec, analysis: analyzePoint(input, IDENTITY, spec, opts, 'v_secret_video_id'), failed: false }] });
}
const gemini = (payload: unknown, status = 200) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] } }] }), { status });
const env = { GEMINI_API_KEY: 'test-key-not-real' };
const reword = (r: Report, f: (s: string) => string) => r.findings.map((x) => ({ id: x.id, title: f(x.title), interpretation: f(x.interpretation), action: f(x.action) }));

test('disabled without a key, or when switched off', async () => {
  assert.equal(llmEnabled({}), false);
  assert.equal(llmEnabled({ GEMINI_API_KEY: 'k', LLM_POLISH: 'off' }), false);
  const r = report();
  let called = 0;
  const out = await polishReport({}, r, (async () => { called++; return gemini([]); }) as typeof fetch);
  assert.equal(called, 0, 'no provider call without a key');
  assert.equal(out, r);
});

test('only finding text is sent: no video, ids of the user, frames or URLs', async () => {
  const r = report();
  let url = '', init: RequestInit = {};
  await polishReport(env, r, (async (u: string, i: RequestInit) => { url = u; init = i; return gemini(reword(r, (s) => s)); }) as unknown as typeof fetch);
  assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[\w.-]+:generateContent$/);
  assert.ok(!url.includes('test-key-not-real'), 'key travels in a header, never in the URL (URLs end up in logs)');
  assert.equal((init.headers as Record<string, string>)['x-goog-api-key'], 'test-key-not-real');
  const body = String(init.body);
  assert.ok(!body.includes('v_secret_video_id'), 'video id is not sent');
  for (const banned of ['inlineData', 'inline_data', 'fileData', 'file_data', 'http://', 'https://', '.mp4', '.jpg']) assert.ok(!body.includes(banned), banned);
  const sent = JSON.parse(body);
  assert.equal(sent.contents.length, 1);
  assert.equal(sent.contents[0].parts.length, 1);
  assert.equal(sent.contents[0].parts[0].text, buildPrompt(r.findings, r.locale, r.level));
});

test('a valid rewrite is applied and flagged; evidence, timing and numbers are untouched', async () => {
  const r = report();
  const out = await polishReport(env, r, (async () => gemini(reword(r, (s) => `${s} (coach)`))) as unknown as typeof fetch);
  assert.equal(out.engine.llm, true);
  out.findings.forEach((f, i) => {
    assert.ok(f.title.endsWith('(coach)'));
    const { title, interpretation, action, ...rest } = f;
    const { title: _t, interpretation: _i, action: _a, ...orig } = r.findings[i];
    assert.deepEqual(rest, orig, 'everything except the three text fields is identical');
  });
});

test('rewrites that change numbers, invent content or go empty are rejected per finding', async () => {
  const r = report();
  const f = r.findings.find((x) => /\d/.test(x.title + x.interpretation + x.action)) ?? r.findings[0];
  const ok = { id: f.id, title: f.title, interpretation: f.interpretation, action: f.action };
  assert.equal(validatePolish(f, ok), null);
  assert.ok(validatePolish(f, { ...ok, action: `${f.action} Do this 80% of the time.` }), 'added a number');
  assert.ok(validatePolish(f, { ...ok, interpretation: '' }), 'empty');
  assert.ok(validatePolish(f, { ...ok, interpretation: `${f.interpretation} זה הנשק החזק בפיקלבול` }), 'named another sport');
  assert.ok(validatePolish(f, { ...ok, action: `${f.action} with a smash` }) || /smash/i.test(f.action), 'added a shot');
  assert.ok(validatePolish(f, { ...ok, title: `${f.title}!` }) || f.title.includes('!'), 'added emphasis');
  assert.ok(validatePolish(f, { ...ok, title: f.title + ' x'.repeat(400) }), 'far too long');
  assert.ok(validatePolish(f, { ...ok, action: 'ok' }), 'far too short');
  const out = await polishReport(env, r, (async () => gemini(reword(r, (s) => `${s} You lost 3 points this way.`))) as unknown as typeof fetch);
  assert.deepEqual(out.findings, r.findings, 'all rejected -> original text');
  assert.ok(!out.engine.llm);
});

test('conservative fallback: provider errors, timeouts and garbage never break or alter the report', async () => {
  const r = report();
  const cases: [string, typeof fetch][] = [
    ['http 500', (async () => gemini({}, 500)) as unknown as typeof fetch],
    ['http 429', (async () => gemini({}, 429)) as unknown as typeof fetch],
    ['network error', (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch],
    ['not json', (async () => gemini('Sure! Here is your rewrite:')) as unknown as typeof fetch],
    ['wrong shape', (async () => gemini({ findings: 'nope' })) as unknown as typeof fetch],
    ['empty candidates', (async () => new Response('{}')) as unknown as typeof fetch],
    ['unknown ids', (async () => gemini([{ id: 'other', title: 'a', interpretation: 'b', action: 'c' }])) as unknown as typeof fetch],
  ];
  for (const [name, f] of cases) assert.deepEqual(await polishReport(env, r, f), r, name);
});

test('overloaded primary model: one fallback model is tried; a bad key is not retried', async () => {
  const r = report();
  const seen: string[] = [];
  const busy = (async (u: string) => { seen.push(/models\/([^:]+):/.exec(u)![1]); return seen.length === 1 ? gemini({}, 503) : gemini(reword(r, (s) => `${s} (coach)`)); }) as unknown as typeof fetch;
  const out = await polishReport({ ...env, GEMINI_MODEL: 'model-a', GEMINI_FALLBACK_MODEL: 'model-b' }, r, busy);
  assert.deepEqual(seen, ['model-a', 'model-b']);
  assert.equal(out.engine.llm, true);
  seen.length = 0;
  assert.deepEqual(await polishReport({ ...env, GEMINI_MODEL: 'model-a', GEMINI_FALLBACK_MODEL: 'none' }, r, busy), r);
  assert.deepEqual(seen, ['model-a']);
  let calls = 0;
  assert.deepEqual(await polishReport(env, r, (async () => { calls++; return gemini({}, 400); }) as unknown as typeof fetch), r);
  assert.equal(calls, 1, 'an invalid key fails once, without trying another model');
  calls = 0;
  assert.deepEqual(await polishReport(env, r, (async () => { calls++; return gemini({}, 503); }) as unknown as typeof fetch), r);
  assert.equal(calls, 2, 'at most two provider calls per report');
});
