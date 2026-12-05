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
