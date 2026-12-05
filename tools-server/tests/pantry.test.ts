import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  MAX_ENTRIES,
  MemoryPantryStore,
  SupabasePantryStore,
  applyChange,
  normalisePhone,
  pantryStoreFromEnv,
  parseNote,
  phoneKey,
} from '../src/pantry.js';

test('phone normalisation: digits only, 10 to 15 digits', () => {
  assert.equal(normalisePhone('+1 (604) 555-0123'), '16045550123');
  assert.equal(normalisePhone('604-555-0199'), '16045550199');
  assert.equal(normalisePhone('604.555.0142'), '16045550142');
  for (const bad of ['555-0123', '+1 604 555 0123 4567 89', 'call me', '604-555-01ab', '', undefined, 6045550123]) {
    assert.equal(normalisePhone(bad), null, String(bad));
  }
  assert.equal(phoneKey('16045550123'), createHash('sha256').update('16045550123').digest('hex'));
  assert.match(phoneKey('16045550123'), /^[a-f0-9]{64}$/);
});

test('note parsing: allergies vs dislikes, with and without a name', () => {
  assert.deepEqual(parseNote('Sam no nuts'), { allergies: [{ who: 'Sam', item: 'nuts' }], dislikes: [] });
  assert.deepEqual(parseNote('Sam is allergic to peanuts'), { allergies: [{ who: 'Sam', item: 'peanuts' }], dislikes: [] });
  assert.deepEqual(parseNote('no cilantro'), { allergies: [], dislikes: [{ item: 'cilantro' }] });
  assert.deepEqual(parseNote('we hate mushrooms'), { allergies: [], dislikes: [{ item: 'mushrooms' }] });
  assert.deepEqual(parseNote("Priya can't eat dairy"), { allergies: [{ who: 'Priya', item: 'dairy' }], dislikes: [] });
  assert.deepEqual(parseNote('Priya can’t eat dairy'), { allergies: [{ who: 'Priya', item: 'dairy' }], dislikes: [] });
  assert.deepEqual(parseNote('Sam has a nut allergy and Priya hates olives, no cilantro or onions'), {
    allergies: [{ who: 'Sam', item: 'nut' }],
    dislikes: [{ who: 'Priya', item: 'olives' }, { who: 'Priya', item: 'cilantro' }, { who: 'Priya', item: 'onions' }],
  });
  assert.deepEqual(parseNote('Sam is celiac'), { allergies: [{ who: 'Sam', item: 'gluten' }], dislikes: [] });
  assert.deepEqual(parseNote('lactose intolerant'), { allergies: [{ item: 'lactose' }], dislikes: [] });
  assert.deepEqual(parseNote("Sam doesn't eat pork"), { allergies: [], dislikes: [{ who: 'Sam', item: 'pork' }] });
  assert.deepEqual(parseNote('Priya is anaphylactic to sesame'), { allergies: [{ who: 'Priya', item: 'sesame' }], dislikes: [] });
  assert.deepEqual(parseNote('hello there'), { allergies: [], dislikes: [] });
});

test('add merges and de-duplicates case-insensitively; replace and remove', () => {
  const cur = { allergies: [{ who: 'Sam', item: 'nuts' }], dislikes: [{ item: 'cilantro' }] };
  const add = applyChange(cur, { allergies: [{ who: 'sam', item: 'NUTS' }, { item: 'sesame' }], dislikes: [], hasAllergies: true, hasDislikes: false }, 'add');
  assert.deepEqual(add.record, { allergies: [{ who: 'Sam', item: 'nuts' }, { item: 'sesame' }], dislikes: [{ item: 'cilantro' }] });
  const rep = applyChange(cur, { allergies: [{ item: 'egg' }], dislikes: [], hasAllergies: true, hasDislikes: false }, 'replace');
  assert.deepEqual(rep.record, { allergies: [{ item: 'egg' }], dislikes: [{ item: 'cilantro' }] });
  const rem = applyChange(cur, { allergies: [], dislikes: [{ item: 'Nuts' }, { item: 'cilantro' }], hasAllergies: false, hasDislikes: true }, 'remove');
  assert.deepEqual(rem.record, { allergies: [], dislikes: [] });
  const many = Array.from({ length: 40 }, (_, i) => ({ item: `thing ${i}` }));
  const capped = applyChange({ allergies: [], dislikes: [] }, { allergies: [], dislikes: many, hasAllergies: false, hasDislikes: true }, 'add');
  assert.equal(capped.record.dislikes.length, MAX_ENTRIES);
  assert.equal(capped.dropped, 10);
});

test('MemoryPantryStore keeps records per key', async () => {
  const store = new MemoryPantryStore(() => Date.parse('2026-12-05T18:00:00Z'));
  assert.deepEqual(await store.get('k1'), { allergies: [], dislikes: [] });
  const saved = await store.set('k1', { allergies: [{ item: 'egg' }], dislikes: [] });
  assert.equal(saved.updated_at, '2026-12-05T18:00:00.000Z');
  assert.deepEqual((await store.get('k1')).allergies, [{ item: 'egg' }]);
  assert.deepEqual(await store.get('k2'), { allergies: [], dislikes: [] });
});

test('SupabasePantryStore calls the RPCs with the apikey header and the hashed key only', async () => {
  const calls: Array<{ url: string; headers: Headers; body: string }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: String(init.body) });
    return Response.json({ ok: true, allergies: [{ who: 'Sam', item: 'nuts' }], dislikes: [], updated_at: '2026-12-05T18:00:00Z' });
  }) as typeof fetch;
  const store = new SupabasePantryStore({ url: 'https://db.example.com/', key: 'test-publishable-key', fetchImpl });
  const key = phoneKey('16045550123');
  const got = await store.get(key);
  assert.deepEqual(got, { allergies: [{ who: 'Sam', item: 'nuts' }], dislikes: [], updated_at: '2026-12-05T18:00:00Z' });
  await store.set(key, { allergies: [{ item: 'egg' }], dislikes: [{ item: 'olives' }] });
  assert.equal(calls[0].url, 'https://db.example.com/rest/v1/rpc/btp_demo_pantry_get');
  assert.deepEqual(JSON.parse(calls[0].body), { p_key: key });
  assert.equal(calls[1].url, 'https://db.example.com/rest/v1/rpc/btp_demo_pantry_set');
  assert.deepEqual(JSON.parse(calls[1].body), { p_key: key, p_allergies: [{ item: 'egg' }], p_dislikes: [{ item: 'olives' }] });
  assert.equal(calls[0].headers.get('apikey'), 'test-publishable-key');

  const failing = new SupabasePantryStore({ url: 'https://db.example.com', key: 'k', fetchImpl: (async () => new Response('x', { status: 500 })) as typeof fetch });
  await assert.rejects(failing.get(key));
  const notOk = new SupabasePantryStore({ url: 'https://db.example.com', key: 'k', fetchImpl: (async () => Response.json({ ok: false })) as typeof fetch });
  await assert.rejects(notOk.get(key));
});

test('pantryStoreFromEnv falls back to memory without SUPABASE_URL and SUPABASE_KEY', () => {
  assert.ok(pantryStoreFromEnv({}) instanceof MemoryPantryStore);
  assert.ok(pantryStoreFromEnv({ SUPABASE_URL: 'https://db.example.com' }) instanceof MemoryPantryStore);
  assert.ok(pantryStoreFromEnv({ SUPABASE_URL: 'https://db.example.com', SUPABASE_KEY: 'k' }) instanceof SupabasePantryStore);
});

test('note parsing: a dislike and an allergy in one clause are both kept', () => {
  assert.deepEqual(parseNote('Sam avoids dairy and is allergic to peanuts'), {
    allergies: [{ who: 'Sam', item: 'peanuts' }],
    dislikes: [{ who: 'Sam', item: 'dairy' }],
  });
  assert.deepEqual(parseNote('Priya is allergic to sesame but hates olives'), {
    allergies: [{ who: 'Priya', item: 'sesame' }],
    dislikes: [{ who: 'Priya', item: 'olives' }],
  });
});
