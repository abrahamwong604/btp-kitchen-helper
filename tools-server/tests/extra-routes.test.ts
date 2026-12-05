import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryPantryStore, SupabasePantryStore, phoneKey, type PantryStore } from '../src/pantry.js';
import type { LookupFn } from '../src/recipe.js';
import { setup } from './helpers.js';

const lookup: LookupFn = async () => [{ address: '93.184.215.14', family: 4 }];
const PHONE = '+1 (604) 555-0123';
const DIGITS = '16045550123';

const RECIPE_HTML = `<html><head><script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebPage', name: 'Example Kitchen' },
    {
      '@type': 'Recipe',
      name: 'Honey Almond Granola',
      recipeYield: '4 servings',
      totalTime: 'PT40M',
      recipeIngredient: ['2 cups rolled oats', '1/2 cup sliced almonds', '1/3 cup honey', '2 tbsp butter, melted', '1/4 tsp salt'],
      recipeInstructions: [{ '@type': 'HowToStep', text: 'Mix everything.' }, { '@type': 'HowToStep', text: 'Bake 25 minutes, stirring once.' }],
    },
  ],
})}</script></head><body></body></html>`;

function pageFetch(pages: Record<string, () => Response>) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    const page = pages[url];
    return page ? page() : new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { urls, fetchImpl };
}

const htmlRes = (body: string) => () => new Response(body, { headers: { 'content-type': 'text/html' } });

function app(opts: { pages?: Record<string, () => Response>; pantry?: PantryStore; log?: (l: Record<string, unknown>) => void; timeoutMs?: number } = {}) {
  const { urls, fetchImpl } = pageFetch(opts.pages ?? {});
  const pantry = opts.pantry ?? new MemoryPantryStore();
  return { ...setup({ extra: { fetchImpl, lookup, pantry, recipeTimeoutMs: opts.timeoutMs }, log: opts.log }), urls, pantry };
}

type Json = Record<string, any>;

test('both routes need the API key (401 without it)', async () => {
  const { post } = app();
  assert.equal((await post('/recipe-from-url', { url: 'https://example.com/r' }, null)).status, 401);
  assert.equal((await post('/pantry-memory', { action: 'get', phone: PHONE }, null)).status, 401);
  assert.equal((await post('/pantry-memory', { action: 'get', phone: PHONE }, 'wrong')).status, 401);
});

test('bad bodies get 400 with ok false, never 500', async () => {
  const { req, post } = app();
  for (const path of ['/recipe-from-url', '/pantry-memory']) {
    const res = await req(path, { method: 'POST', body: 'not json' });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as Json).ok, false);
  }
  assert.equal((await post('/recipe-from-url', {})).status, 400);
  assert.equal((await post('/recipe-from-url', { url: 'https://example.com/r', servings: 0 })).status, 400);
  assert.equal((await post('/recipe-from-url', { url: 'https://example.com/r', servings: 61 })).status, 400);
  assert.equal((await post('/recipe-from-url', { url: 'https://example.com/r', pantry: 'eggs' })).status, 400);
  assert.equal((await post('/pantry-memory', { action: 'delete', phone: PHONE })).status, 400);
  assert.equal((await post('/pantry-memory', { action: 'set', phone: PHONE, mode: 'wipe', note: 'no cilantro' })).status, 400);
});

test('/recipe-from-url: JSON-LD recipe with rescale, pantry and saved allergies', async () => {
  const pantry = new MemoryPantryStore();
  await pantry.set(phoneKey(DIGITS), { allergies: [{ who: 'Sam', item: 'nuts' }], dislikes: [{ item: 'honey' }] });
  const { post } = app({ pages: { 'https://example.com/granola': htmlRes(RECIPE_HTML) }, pantry });
  const r = (await (await post('/recipe-from-url', { url: 'https://example.com/granola', servings: 8, pantry: ['Oats', 'butter'], phone: PHONE })).json()) as Json;
  assert.equal(r.ok, true);
  assert.equal(r.source, 'json-ld');
  assert.equal(r.title, 'Honey Almond Granola');
  assert.equal(r.original_servings, 4);
  assert.equal(r.servings, 8);
  assert.equal(r.scaled, true);
  assert.equal(r.total_time_minutes, 40);
  assert.deepEqual(r.ingredients.map((i: Json) => i.raw), ['4 cups rolled oats', '1 cup sliced almonds', '2/3 cup honey', '4 tbsp butter, melted', '1/2 tsp salt']);
  assert.deepEqual(r.steps, ['Mix everything.', 'Bake 25 minutes, stirring once.']);
  assert.deepEqual(r.missing, ['sliced almonds', 'honey']);
  assert.deepEqual(r.have, ['rolled oats', 'butter', 'salt']);
  assert.deepEqual(r.conflicts, [
    { ingredient: 'sliced almonds', because: 'nuts', kind: 'allergy', who: 'Sam' },
    { ingredient: 'honey', because: 'honey', kind: 'dislike' },
  ]);
  assert.equal(r.conflicts_checked, true);
  assert.ok(r.say.length <= 320);
  assert.match(r.say, /Honey Almond Granola/);
  assert.match(r.say, /Heads up/);
});

test('/recipe-from-url: text fallback, social links and failure paths all return 200', async () => {
  const { post, urls } = app({
    timeoutMs: 30,
    pages: {
      'https://example.com/plain': htmlRes('<h1>Easy Rice</h1><h2>Ingredients</h2><ul><li>1 cup rice</li></ul><h2>Directions</h2><ol><li>Simmer.</li></ol>'),
      'https://example.com/empty': htmlRes('<p>Nothing to see.</p>'),
      'https://www.tiktok.com/@cook/video/1': htmlRes('<p>Log in to watch.</p>'),
      'https://example.com/hop': () => new Response(null, { status: 302, headers: { location: 'http://192.168.0.10/' } }),
      'https://example.com/slow': () => { throw new DOMException('aborted', 'AbortError'); },
    },
  });
  const call = async (url: string) => {
    const res = await post('/recipe-from-url', { url });
    assert.equal(res.status, 200, url);
    return (await res.json()) as Json;
  };
  const plain = await call('https://example.com/plain');
  assert.equal(plain.source, 'text');
  assert.deepEqual(plain.conflicts, []);
  assert.deepEqual(plain.missing, []);

  const expect: Array<[string, string]> = [
    ['https://example.com/empty', 'no_recipe_found'],
    ['https://www.tiktok.com/@cook/video/1', 'no_recipe_found'],
    ['https://example.com/missing', 'fetch_failed'],
    ['http://localhost:3000/', 'blocked_url'],
    ['http://127.0.0.1/', 'blocked_url'],
    ['http://10.1.2.3/', 'blocked_url'],
    ['http://169.254.169.254/latest/meta-data', 'blocked_url'],
    ['http://[::1]/', 'blocked_url'],
    ['file:///etc/passwd', 'blocked_url'],
    ['https://example.com/hop', 'blocked_url'],
    ['https://example.com/slow', 'fetch_failed'],
  ];
  for (const [url, error] of expect) {
    const r = await call(url);
    assert.equal(r.ok, false, url);
    assert.equal(r.error, error, url);
    assert.ok(typeof r.say === 'string' && r.say.length > 10 && r.say.length < 200, url);
  }
  assert.match((await call('https://www.tiktok.com/@cook/video/1')).say, /paste the ingredients and steps/);
  assert.ok(!urls.some((u) => /localhost|127\.0\.0\.1|10\.1\.2\.3|169\.254|::1|192\.168/.test(u)), 'private targets never fetched');
});

test('/recipe-from-url: timeout returns ok false timeout', async () => {
  const { post } = setup({
    extra: { lookup, pantry: new MemoryPantryStore(), recipeTimeoutMs: 30, fetchImpl: (() => new Promise(() => {})) as typeof fetch },
  });
  const r = (await (await post('/recipe-from-url', { url: 'https://example.com/slow' })).json()) as Json;
  assert.deepEqual([r.ok, r.error], [false, 'timeout']);
});

test('/pantry-memory: set from notes, get, replace and remove', async () => {
  const { post } = app();
  const set = async (body: Json) => (await (await post('/pantry-memory', { action: 'set', phone: PHONE, ...body })).json()) as Json;
  const first = await set({ note: 'Sam no nuts' });
  assert.equal(first.ok, true);
  assert.deepEqual(first.allergies, [{ who: 'Sam', item: 'nuts' }]);
  assert.equal(first.say, "Got it, Sam: no nuts. I'll keep that in mind for every dinner idea.");
  await set({ note: 'no cilantro' });
  await set({ note: 'we hate mushrooms' });
  await set({ note: "Priya can't eat dairy" });
  await set({ note: 'Sam is allergic to peanuts' });
  await set({ allergies: [{ who: 'SAM', item: 'Nuts' }] });
  const got = (await (await post('/pantry-memory', { action: 'get', phone: '16045550123' })).json()) as Json;
  assert.deepEqual(got.allergies, [{ who: 'Sam', item: 'nuts' }, { who: 'Priya', item: 'dairy' }, { who: 'Sam', item: 'peanuts' }]);
  assert.deepEqual(got.dislikes, [{ item: 'cilantro' }, { item: 'mushrooms' }]);
  assert.ok(got.updated_at);
  assert.match(got.say, /Sam: allergic to nuts, peanuts/);

  const replaced = await set({ mode: 'replace', dislikes: [{ item: 'olives' }] });
  assert.deepEqual(replaced.dislikes, [{ item: 'olives' }]);
  assert.equal(replaced.allergies.length, 3);
  const removed = await set({ mode: 'remove', allergies: [{ item: 'nuts' }, { item: 'peanuts' }] });
  assert.deepEqual(removed.allergies, [{ who: 'Priya', item: 'dairy' }]);
  assert.match(removed.say, /took off nuts, peanuts/);

  const other = (await (await post('/pantry-memory', { action: 'get', phone: '+1 604 555 0199' })).json()) as Json;
  assert.deepEqual([other.allergies, other.dislikes], [[], []]);
  assert.match(other.say, /don't have any/);

  const unclear = await set({ note: 'hello there' });
  assert.deepEqual([unclear.ok, unclear.error], [false, 'bad_note']);
});

test('/pantry-memory: bad phone numbers', async () => {
  const { post } = app();
  for (const phone of ['555-0123', 'abc', '', 12345678901, undefined]) {
    const res = await post('/pantry-memory', { action: 'get', phone });
    assert.equal(res.status, 200);
    const r = (await res.json()) as Json;
    assert.deepEqual([r.ok, r.error], [false, 'bad_phone']);
  }
});

test('/pantry-memory: Supabase only sees the sha256 key, never the raw number, and logs stay clean', async () => {
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push(url, String(init.body), JSON.stringify([...new Headers(init.headers)]));
    return Response.json({ ok: true, allergies: [], dislikes: [] });
  }) as typeof fetch;
  const logs: string[] = [];
  const pantry = new SupabasePantryStore({ url: 'https://db.example.com', key: 'test-publishable-key', fetchImpl });
  const { post } = app({ pantry, log: (l) => logs.push(JSON.stringify(l)) });
  const res = (await (await post('/pantry-memory', { action: 'set', phone: PHONE, note: 'Sam no nuts' })).json()) as Json;
  assert.equal(res.ok, true);
  await post('/pantry-memory', { action: 'get', phone: PHONE });
  const all = [...sent, ...logs].join('\n');
  assert.ok(all.includes(phoneKey(DIGITS)));
  for (const raw of [DIGITS, '6045550123', '604', '555-0123', '5550123', PHONE]) assert.ok(!all.includes(raw), `leaked ${raw}`);
  assert.ok(!logs.join('\n').includes('nuts'), 'no bodies in logs');
});

test('/pantry-memory and /recipe-from-url: store down', async () => {
  const down = new SupabasePantryStore({ url: 'https://db.example.com', key: 'k', fetchImpl: (async () => { throw new TypeError('network'); }) as typeof fetch });
  const { post } = app({ pantry: down, pages: { 'https://example.com/granola': htmlRes(RECIPE_HTML) } });
  for (const body of [{ action: 'get', phone: PHONE }, { action: 'set', phone: PHONE, note: 'no cilantro' }]) {
    const res = await post('/pantry-memory', body);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: false, error: 'store_down', say: "I can't save that right now, so please tell me again later." });
  }
  const r = (await (await post('/recipe-from-url', { url: 'https://example.com/granola', phone: PHONE })).json()) as Json;
  assert.equal(r.ok, true);
  assert.deepEqual(r.conflicts, []);
  assert.equal(r.conflicts_checked, false);
  assert.match(r.say, /couldn't check saved allergies/);
});

test('/recipe-from-url: a phone that was sent but is unusable is never skipped silently', async () => {
  const pantry = new MemoryPantryStore();
  await pantry.set(phoneKey(DIGITS), { allergies: [{ who: 'Sam', item: 'nuts' }], dislikes: [] });
  const { post } = app({ pantry, pages: { 'https://example.com/granola': htmlRes(RECIPE_HTML) } });
  for (const phone of ['invalid', '555-01', '', 6045550123]) {
    const res = await post('/recipe-from-url', { url: 'https://example.com/granola', phone });
    assert.equal(res.status, 200);
    const r = (await res.json()) as Json;
    assert.deepEqual([r.ok, r.conflicts_checked, r.conflicts], [true, false, []], String(phone));
    assert.match(r.say, /I couldn't check saved allergies because that phone number/);
  }
  const none = (await (await post('/recipe-from-url', { url: 'https://example.com/granola' })).json()) as Json;
  assert.equal(none.conflicts_checked, false);
  assert.doesNotMatch(none.say, /couldn't check/);
});
