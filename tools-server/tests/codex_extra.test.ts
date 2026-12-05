import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { checkUrl, fetchPage, itemMatches, parseIngredient, pinnedFetch, scaleIngredient, type LookupFn, type PinnedAddress } from '../src/recipe.js';
import { MemoryPantryStore, phoneKey } from '../src/pantry.js';
import { setup } from './helpers.js';

const lookup: LookupFn = async () => [{ address: '93.184.215.14', family: 4 }];

test('blocks alternate private address forms, userinfo, and mixed DNS answers', async () => {
  for (const url of ['http://0x7f000001/', 'http://0177.0.0.1/', 'http://2130706433/', 'http://[::ffff:7f00:1]/', 'http://[0:0:0:0:0:0:0:1]/', 'http://user@example.com/']) {
    assert.equal((await checkUrl(url, lookup)).ok, false, url);
  }
  assert.equal((await checkUrl('http://example.com/', async () => [{ address: '93.184.215.14', family: 4 }, { address: '::ffff:127.0.0.1', family: 6 }])).ok, false);
});

test('redirect to a private address is blocked before another fetch', async () => {
  let calls = 0;
  const fetchImpl = (async () => { calls++; return new Response(null, { status: 302, headers: { location: 'http://[::1]/' } }); }) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/', { lookup, fetchImpl }), { ok: false, error: 'blocked_url' });
  assert.equal(calls, 1);
});

// Adapted from the original: an injected fetchImpl (tests only) can't be pinned, so this checks the default
// pinned transport instead. Each hop connects to the address that passed the checks, and a rebinding
// answer on the next hop is refused before any connection.
test('BUG: DNS validation must pin the validated address for the connection', async () => {
  const pins: string[] = [];
  let answer = '93.184.215.14';
  const rebinding: LookupFn = async () => [{ address: answer, family: 4 }];
  const pinned = (pin: PinnedAddress) =>
    (async (input: string | URL | Request) => {
      pins.push(`${new URL(String(input)).hostname}@${pin.address}`);
      answer = '127.0.0.1';
      return new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/r' } });
    }) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/', { lookup: rebinding, pinned }), { ok: false, error: 'blocked_url' });
  assert.deepEqual(pins, ['example.com@93.184.215.14']);
});

test('pinnedFetch connects to the pinned address, keeps the Host header and decodes gzip', async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('content-encoding', 'gzip');
    res.end(gzipSync(`host=${req.headers.host}`));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  try {
    const res = await pinnedFetch({ address: '127.0.0.1', family: 4 })(`http://recipes.example.com:${port}/x`, {});
    assert.equal(res.status, 200);
    assert.equal(await res.text(), `host=recipes.example.com:${port}`);
  } finally {
    server.close();
  }
});

test('common allergen families match ingredient phrases', () => {
  for (const [allergen, ingredient] of [['peanut', 'peanut butter'], ['nuts', 'almond flour'], ['soy', 'soy sauce'], ['gluten', 'soy sauce'], ['nuts', 'walnuts']]) {
    assert.equal(itemMatches(allergen, ingredient), true, `${allergen}: ${ingredient}`);
  }
});

test('an allergen exception must not hide another allergen in the same ingredient', () => {
  assert.equal(itemMatches('dairy', 'almond milk and milk'), true);
  assert.equal(itemMatches('gluten', 'gluten free flour and wheat flour'), true);
});

test('fraction, unicode fraction, and range amounts rescale', () => {
  for (const [input, expected] of [['1/2 cup oats', '1 cup oats'], ['1½ cups oats', '3 cups oats'], ['1-2 cups oats', '2-4 cups oats']]) {
    assert.equal(scaleIngredient(parseIngredient(input), 2).raw, expected);
  }
});

test('BUG: invalid phone on recipe request must not silently skip saved allergy checks', async () => {
  const html = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Snack', recipeIngredient: ['1 cup peanuts'], recipeInstructions: 'Mix.' })}</script>`;
  const pantry = new MemoryPantryStore();
  await pantry.set(phoneKey('15555550123'), { allergies: [{ item: 'peanut' }], dislikes: [] });
  const fetchImpl = (async () => new Response(html, { headers: { 'content-type': 'text/html' } })) as typeof fetch;
  const { post } = setup({ extra: { pantry, lookup, fetchImpl } });
  const response = await post('/recipe-from-url', { url: 'https://example.com/', phone: 'invalid' });
  const result = await response.json() as { ok: boolean; say: string };
  assert.ok(!result.ok || /couldn't check|phone/i.test(result.say), JSON.stringify(result));
});

test('BUG: conflict limit must not hide later allergy matches', async () => {
  const { findConflicts } = await import('../src/recipe.js');
  const ingredients = Array.from({ length: 60 }, (_, i) => parseIngredient(`1 cup milk and peanuts ${i}`));
  const conflicts = findConflicts(ingredients, { allergies: [{ item: 'milk' }, { item: 'peanut' }], dislikes: [] });
  assert.ok(conflicts.some((c) => c.because === 'peanut'), 'all peanut conflicts were silently dropped');
});

test('store errors do not expose phone digits in response or request logs', async () => {
  const logs: Record<string, unknown>[] = [];
  const phone = '15555550123';
  const pantry = { get: async () => { throw new Error(phone); }, set: async () => { throw new Error(phone); } };
  const { post } = setup({ extra: { pantry }, log: (line) => logs.push(line) });
  const response = await post('/pantry-memory', { action: 'get', phone });
  assert.equal(response.status, 200);
  assert.doesNotMatch(JSON.stringify([await response.json(), logs]), new RegExp(phone));
});
