import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hostsOf, originalUrl, build } from '../api/index.js';
import { HEADERS } from '../server.js';

// The Vercel entry (api/index.js) and vercel.json. No test reaches Supabase, Anthropic or ElevenLabs.
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

test('hostsOf: ALLOWED_HOSTS and the URLs Vercel names, once each', () => {
  assert.deepEqual(hostsOf({ ALLOWED_HOSTS: 'cuaderno.example.app, other.example.app', VERCEL_PROJECT_PRODUCTION_URL: 'cuaderno.example.app', VERCEL_URL: 'x-123.vercel.app' }),
    ['cuaderno.example.app', 'other.example.app', 'x-123.vercel.app']);
  assert.deepEqual(hostsOf({}), []);
});

test('originalUrl: the rewritten path comes back with its own query; anything else is left alone', () => {
  assert.equal(originalUrl('/api/index?__path=%2Fapi%2Freview&point=es%2F31'), '/api/review?point=es%2F31');
  assert.equal(originalUrl('/api/index?__path=/grammar/es/guide/16-preterite'), '/grammar/es/guide/16-preterite');
  assert.equal(originalUrl('/api/review?point=x'), '/api/review?point=x');
  assert.equal(originalUrl('/api/index'), '/api/index');
});

test('build: no Supabase settings, no site', async () => {
  await assert.rejects(build({}), /SUPABASE_URL and SUPABASE_SECRET_KEY must be set/);
});

test('vercel.json: the pages get the server\'s own security headers; /api and /grammar go to the function', () => {
  const pages = vercel.headers.find(h => h.source === '/((?!api/|grammar/).*)');
  assert.deepEqual(Object.fromEntries(pages.headers.filter(h => h.key !== 'cache-control').map(h => [h.key, h.value])), HEADERS);
  assert.deepEqual(vercel.rewrites.map(r => r.source), ['/api/:path*', '/grammar/:path*']);
  assert.equal(vercel.outputDirectory, 'web');
  assert.deepEqual(vercel.regions, ['fra1']);
});
