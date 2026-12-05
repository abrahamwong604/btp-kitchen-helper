import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { applyChange, normalisePhone, parseNote } from '../src/pantry.js';
import { buildRecipeResult, extractRecipe, itemMatches, parseIngredient, pinnedFetch, scaleIngredient } from '../src/recipe.js';

const items = (l: Array<{ item: string }>) => l.map((e) => e.item);

test('pinnedFetch: a 204 with content-encoding gzip resolves without a decoder error', async () => {
  const server = createServer((_req, res) => (res.writeHead(204, { 'content-encoding': 'gzip' }), res.end()));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  try {
    const res = await pinnedFetch({ address: '127.0.0.1', family: 4 })(`http://localhost:${port}/`);
    assert.equal(res.status, 204);
    await new Promise((r) => setTimeout(r, 50));
  } finally {
    server.close();
  }
});

test('note parsing: first-person allergy suffix keeps only the allergen', () => {
  assert.deepEqual(items(parseNote('I have a peanut allergy').allergies), ['peanut']);
  assert.deepEqual(items(parseNote('We have a severe shellfish allergy').allergies), ['shellfish']);
});

test('note parsing: a repeated allergy verb starts a new item', () => {
  assert.deepEqual(parseNote('Sam is allergic to eggs and is allergic to milk').allergies, [{ who: 'Sam', item: 'eggs' }, { who: 'Sam', item: 'milk' }]);
});

test('phone: 10-digit and +1 forms give the same key', () => {
  assert.equal(normalisePhone('6045550123'), normalisePhone('+1 604 555 0123'));
});

test('pantry-memory: replace with only blank allergy items keeps the saved list', async () => {
  const { MemoryPantryStore } = await import('../src/pantry.js');
  const { setup } = await import('./helpers.js');
  const pantry = new MemoryPantryStore();
  const fetchImpl = (async () => new Response('', { status: 404 })) as typeof fetch;
  const { post } = setup({ extra: { fetchImpl, lookup: async () => [{ address: '93.184.215.14', family: 4 }], pantry } });
  const phone = '+1 604 555 0123';
  await post('/pantry-memory', { action: 'set', phone, note: 'Sam is allergic to peanuts' });
  const r = (await (await post('/pantry-memory', { action: 'set', phone, mode: 'replace', allergies: ['  '] })).json()) as { ok: boolean };
  assert.equal(r.ok, false);
  const g = (await (await post('/pantry-memory', { action: 'get', phone })).json()) as { allergies: Array<{ item: string }> };
  assert.deepEqual(items(g.allergies), ['peanuts']);
});

test('instructions-only JSON-LD falls back to the visible ingredient list', () => {
  const ld = JSON.stringify({ '@type': 'Recipe', name: 'Peanut Noodles', recipeInstructions: ['Toss everything.'] });
  const html = `<html><head><script type="application/ld+json">${ld}</script></head><body><h1>Peanut Noodles</h1>
    <h2>Ingredients</h2><ul><li>200 g noodles</li><li>3 tbsp peanut butter</li></ul><h2>Method</h2><ol><li>Toss everything.</li></ol></body></html>`;
  const r = extractRecipe(html)!;
  assert.equal(r.source, 'text');
  assert.deepEqual(r.ingredients, ['200 g noodles', '3 tbsp peanut butter']);
});

test('allergen families: sesame seeds and soybeans', () => {
  assert.ok(itemMatches('sesame seeds', '2 tbsp tahini'));
  assert.ok(itemMatches('soybeans', '1 block firm tofu'));
  assert.ok(itemMatches('soy beans', '1 tbsp miso'));
});

test('quantities: 1-1/2 is a mixed number, not a range', () => {
  const ing = parseIngredient('1-1/2 cups flour');
  assert.equal(ing.quantity, 1.5);
  assert.equal(scaleIngredient(ing, 2).raw, '3 cups flour');
  assert.equal(scaleIngredient(parseIngredient('2-3 cloves garlic'), 2).raw, '4-6 cloves garlic');
});

test('scaled recipes say the step amounts are still for the original servings', () => {
  const r = buildRecipeResult(
    { source: 'json-ld', title: 'Rice', original_servings: 2, ingredients: ['1 cup rice'], steps: ['Rinse 1 cup rice.'] },
    { servings: 4 },
  );
  assert.equal(r.ingredients[0].raw, '2 cups rice');
  assert.match(r.say, /amounts written in the steps are still for 2/);
});
