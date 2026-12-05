// Which server a build talks to, from its EXPO_PUBLIC_* settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SERVER, normaliseOrigin, resolveConfig } from '../src/core/config/config';

test('a build without settings talks to the beta server, and links to it', () => {
  const c = resolveConfig({ dev: false, web: false });
  assert.equal(c.apiBaseUrl, DEFAULT_SERVER);
  assert.equal(c.websiteUrl, DEFAULT_SERVER);
  assert.equal(c.environment, 'production');
  assert.equal(c.brand, 'VolleyAlley');
});

test('a development bundle without a stated environment is development', () => {
  assert.equal(resolveConfig({ dev: true, web: false }).environment, 'development');
});

test('the API and the website can be set separately', () => {
  const c = resolveConfig({ apiUrl: 'https://api.example.com/', websiteUrl: 'https://www.example.com', environment: 'preview', dev: false, web: false });
  assert.equal(c.apiBaseUrl, 'https://api.example.com');
  assert.equal(c.websiteUrl, 'https://www.example.com');
  assert.equal(c.environment, 'preview');
});

test('the browser build uses its own origin for the API', () => {
  assert.equal(resolveConfig({ apiUrl: 'https://api.example.com', dev: false, web: true }).apiBaseUrl, '');
});

test('addresses are checked: https, no path, plain http only on the local network', () => {
  assert.equal(normaliseOrigin('  HTTPS://Api.Example.com:8443/ ', 'X'), 'https://api.example.com:8443');
  assert.equal(normaliseOrigin('http://192.168.1.185:5173', 'X'), 'http://192.168.1.185:5173');
  assert.equal(normaliseOrigin('', 'X'), null);
  assert.equal(normaliseOrigin(undefined, 'X'), null);
  assert.throws(() => normaliseOrigin('http://api.example.com', 'X'), /https/);
  assert.throws(() => normaliseOrigin('https://api.example.com/v1', 'X'), /without a path/);
  assert.throws(() => normaliseOrigin('api.example.com', 'X'), /origin/);
  assert.throws(() => resolveConfig({ environment: 'staging', dev: false, web: false }), /EXPO_PUBLIC_APP_ENV/);
});

test('video analysis and highlight reels are off unless a build switches them on', () => {
  assert.deepEqual(resolveConfig({ dev: true, web: false }).features, { coach: false, reels: false });
  assert.deepEqual(resolveConfig({ dev: false, web: false, featureCoach: 'on', featureReels: ' ON ' }).features, { coach: true, reels: true });
  assert.deepEqual(resolveConfig({ dev: false, web: false, featureCoach: 'yes', featureReels: '1' }).features, { coach: false, reels: false });
});
