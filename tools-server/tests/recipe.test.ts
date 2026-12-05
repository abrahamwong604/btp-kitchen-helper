import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecipeResult,
  checkUrl,
  comparePantry,
  extractJsonLdRecipe,
  extractRecipe,
  extractTextRecipe,
  fetchPage,
  findConflicts,
  formatQuantity,
  isBlockedIp,
  parseDurationMinutes,
  parseIngredient,
  parseNumber,
  parseYield,
  scaleIngredient,
  type LookupFn,
} from '../src/recipe.js';

const PUBLIC_IP = '93.184.215.14';
const lookup: LookupFn = async (host) => [{ address: host.startsWith('inside.') ? '10.0.0.7' : PUBLIC_IP, family: 4 }];
const ld = (obj: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(obj)}</script></head><body>hi</body></html>`;

const NOODLES = {
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: 'Weeknight Garlic Noodles',
  recipeYield: ['4', '4 servings'],
  totalTime: 'PT1H15M',
  recipeIngredient: ['8 oz egg noodles', '1 1/2 tbsp butter', '½ cup grated parmesan', '4 cloves garlic, minced', '1/3 cup chopped walnuts', 'Salt and black pepper', 'Water'],
  recipeInstructions: [
    { '@type': 'HowToStep', text: 'Boil the noodles until tender.' },
    { '@type': 'HowToStep', text: 'Melt the butter &amp; cook the garlic.' },
    { '@type': 'HowToStep', text: 'Toss everything together.' },
  ],
};

test('JSON-LD Recipe: title, yield, duration, ingredients and steps', () => {
  const r = extractJsonLdRecipe(ld(NOODLES))!;
  assert.equal(r.source, 'json-ld');
  assert.equal(r.title, 'Weeknight Garlic Noodles');
  assert.equal(r.original_servings, 4);
  assert.equal(r.total_time_minutes, 75);
  assert.equal(r.ingredients.length, 7);
  assert.deepEqual(r.steps, ['Boil the noodles until tender.', 'Melt the butter & cook the garlic.', 'Toss everything together.']);
});

test('JSON-LD @graph, type arrays and nested HowToSection steps', () => {
  const html = ld({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: 'Example Kitchen' },
      { '@type': 'BreadcrumbList', itemListElement: [] },
      {
        '@type': ['Recipe', 'NewsArticle'],
        name: 'Two-Part Dumplings',
        recipeYield: 6,
        prepTime: 'PT30M',
        cookTime: 'PT15M',
        recipeIngredient: ['2 cups flour', '1 cup water'],
        recipeInstructions: [
          { '@type': 'HowToSection', name: 'Dough', itemListElement: [{ '@type': 'HowToStep', text: 'Mix flour and water.' }, { '@type': 'HowToStep', text: 'Rest 20 minutes.' }] },
          { '@type': 'HowToSection', name: 'Cook', itemListElement: [{ '@type': 'HowToStep', itemListElement: [{ '@type': 'HowToDirection', text: 'Steam 10 minutes.' }] }] },
        ],
      },
    ],
  });
  const r = extractJsonLdRecipe(html)!;
  assert.equal(r.title, 'Two-Part Dumplings');
  assert.equal(r.original_servings, 6);
  assert.equal(r.total_time_minutes, 45);
  assert.deepEqual(r.steps, ['Mix flour and water.', 'Rest 20 minutes.', 'Steam 10 minutes.']);
});

test('JSON-LD with a string of instructions and a string yield', () => {
  const r = extractJsonLdRecipe(ld({ '@type': 'Recipe', name: 'Toast', recipeYield: 'Serves 2-3', recipeIngredient: ['2 slices bread'], recipeInstructions: '1. Toast the bread.\n2. Butter it.' }))!;
  assert.equal(r.original_servings, 2);
  assert.deepEqual(r.steps, ['Toast the bread.', 'Butter it.']);
});

test('text fallback: Ingredients and Method headings with list items', () => {
  const html = `<html><head><title>Sheet Pan Veg | Example Kitchen</title><style>.x{}</style></head><body>
    <script>var ingredients = "nope";</script>
    <h1>Sheet Pan Veg</h1><p>Serves 4</p>
    <h2>Ingredients</h2><ul><li>2 carrots, sliced</li><li>1 tbsp olive oil</li><li>1 tsp salt</li></ul>
    <h2>Method</h2><ol><li>Heat the oven to 220C.</li><li>Roast the veg for 25 minutes.</li></ol>
    <h2>Notes</h2><p>Leftovers keep 3 days.</p></body></html>`;
  assert.equal(extractJsonLdRecipe(html), null);
  const r = extractTextRecipe(html)!;
  assert.equal(r.source, 'text');
  assert.equal(r.title, 'Sheet Pan Veg');
  assert.equal(r.original_servings, 4);
  assert.deepEqual(r.ingredients, ['2 carrots, sliced', '1 tbsp olive oil', '1 tsp salt']);
  assert.deepEqual(r.steps, ['Heat the oven to 220C.', 'Roast the veg for 25 minutes.']);
});

test('text fallback works on plain lines with Directions', () => {
  const r = extractRecipe('Quick Rice\nIngredients:\n1 cup rice\n2 cups water\nDirections:\nRinse the rice.\nSimmer 15 minutes.')!;
  assert.equal(r.title, 'Quick Rice');
  assert.deepEqual(r.ingredients, ['1 cup rice', '2 cups water']);
  assert.deepEqual(r.steps, ['Rinse the rice.', 'Simmer 15 minutes.']);
  assert.equal(extractRecipe('<p>Just a video caption with no recipe.</p>'), null);
});

test('quantities: fractions, unicode fractions and nice printing', () => {
  assert.equal(parseNumber('1/2'), 0.5);
  assert.equal(parseNumber('1 1/2'), 1.5);
  assert.equal(parseNumber('½'), 0.5);
  assert.equal(parseNumber('1½'), 1.5);
  assert.equal(formatQuantity(1 / 3), '1/3');
  assert.equal(formatQuantity(1.5), '1 1/2');
  assert.equal(formatQuantity(2.6666), '2 2/3');
  assert.equal(formatQuantity(337.5, 'g'), '338');
  assert.deepEqual(parseIngredient('1 1/2 cups flour'), { raw: '1 1/2 cups flour', quantity: 1.5, unit: 'cups', name: 'flour' });
  assert.deepEqual(parseIngredient('1 (14 oz) can tomatoes'), { raw: '1 (14 oz) can tomatoes', quantity: 1, unit: 'can', name: 'tomatoes' });
  assert.equal(parseIngredient('Salt to taste').quantity, undefined);
});

test('rescale multiplies quantities and prints them nicely', () => {
  const scale = (line: string, f: number) => scaleIngredient(parseIngredient(line), f).raw;
  assert.equal(scale('1 1/2 cups flour', 2), '3 cups flour');
  assert.equal(scale('½ cup milk', 3), '1 1/2 cup milk');
  assert.equal(scale('1 cup sugar', 1 / 3), '1/3 cup sugar');
  assert.equal(scale('2-3 cloves garlic', 2), '4-6 cloves garlic');
  assert.equal(scale('200g butter', 1.5), '300g butter');
  const r = buildRecipeResult(extractJsonLdRecipe(ld(NOODLES))!, { servings: 6 });
  assert.equal(r.scaled, true);
  assert.equal(r.servings, 6);
  assert.equal(r.ingredients[1].raw, '2 1/4 tbsp butter');
  assert.equal(r.ingredients[2].raw, '3/4 cup grated parmesan');
  assert.ok(!JSON.stringify(r).match(/\d\.\d{3}/), 'no long decimals');
  assert.match(r.say, /Scaled from 4 to 6 servings/);
});

test('unknown original servings: no scaling, and say explains', () => {
  const r = buildRecipeResult({ ...extractJsonLdRecipe(ld(NOODLES))!, original_servings: null }, { servings: 8 });
  assert.equal(r.scaled, false);
  assert.equal(r.ingredients[1].raw, '1 1/2 tbsp butter');
  assert.match(r.say, /doesn't say how many it serves/);
});

test('durations and yields', () => {
  assert.equal(parseDurationMinutes('PT1H15M'), 75);
  assert.equal(parseDurationMinutes('PT90M'), 90);
  assert.equal(parseDurationMinutes('P0DT1H30M0S'), 90);
  assert.equal(parseDurationMinutes('soon'), undefined);
  assert.equal(parseYield(['4', '4 servings']), 4);
  assert.equal(parseYield('12 cookies'), 12);
  assert.equal(parseYield(3), 3);
  assert.equal(parseYield('a few'), null);
});

test('pantry: have vs missing, case and plural insensitive, basics never missing', () => {
  const ings = ['2 cups Flour', '3 large eggs', '1 cup whole milk', '2 ripe tomatoes, diced', '1 tsp kosher salt', 'Freshly ground black pepper', 'Water', 'Butter or margarine'].map(parseIngredient);
  const { have, missing } = comparePantry(ings, ['flour', 'EGG', 'tomato', 'butter']);
  assert.deepEqual(missing, ['whole milk']);
  assert.ok(have.includes('Flour') && have.includes('large eggs') && have.includes('ripe tomatoes') && have.includes('Butter'));
  assert.ok(have.includes('Water') && have.includes('kosher salt'));
});

test('allergy and dislike conflicts use allergen families', () => {
  const ings = ['1/3 cup chopped walnuts', '1 butternut squash', '1 cup coconut milk', '2 tbsp butter', '2 tbsp soy sauce', '1 eggplant', '200 g cremini mushrooms', '6 prawns', 'Fresh cilantro'].map(parseIngredient);
  const conflicts = findConflicts(ings, {
    allergies: [{ who: 'Sam', item: 'nuts' }, { who: 'Priya', item: 'dairy' }, { item: 'gluten' }, { item: 'shellfish' }, { item: 'egg' }],
    dislikes: [{ item: 'mushrooms' }, { item: 'cilantro' }],
  });
  const got = conflicts.map((c) => `${c.kind}:${c.because}:${c.ingredient}`);
  assert.deepEqual(got.sort(), [
    'allergy:dairy:butter',
    'allergy:gluten:soy sauce',
    'allergy:nuts:chopped walnuts',
    'allergy:shellfish:prawns',
    'dislike:cilantro:Fresh cilantro',
    'dislike:mushrooms:cremini mushrooms',
  ]);
  assert.equal(conflicts.find((c) => c.because === 'nuts')!.who, 'Sam');
});

test('SSRF: private, loopback and link-local addresses are blocked (v4 and v6)', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '[::1]', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:a00:1', '2002:7f00:1::', 'ff02::1']) {
    assert.ok(isBlockedIp(ip), ip);
  }
  for (const ip of [PUBLIC_IP, '2606:4700::1111']) assert.ok(!isBlockedIp(ip), ip);
});

test('SSRF: URL checks for scheme, host and port', async () => {
  for (const u of ['http://localhost/x', 'http://foo.localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://10.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'file:///etc/passwd', 'ftp://example.com/', 'https://example.com:8443/', 'http://user:pw@example.com/', 'http://inside.example.com/', 'http://intranet/']) {
    const r = await checkUrl(u, lookup);
    assert.equal(r.ok, false, u);
    assert.equal(!r.ok && r.error, 'blocked_url', u);
  }
  assert.equal((await checkUrl('https://example.com/pasta', lookup)).ok, true);
});

const html = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });

test('fetchPage sends a browser User-Agent and follows up to 3 checked redirects', async () => {
  const seen: Array<{ url: string; ua: string | null; redirect?: string }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen.push({ url, ua: new Headers(init.headers).get('user-agent'), redirect: init.redirect });
    const n = seen.length;
    return n <= 3 ? new Response(null, { status: 302, headers: { location: `/hop${n}` } }) : html(ld(NOODLES));
  }) as typeof fetch;
  const r = await fetchPage('https://example.com/start', { fetchImpl, lookup });
  assert.equal(r.ok, true);
  assert.deepEqual(seen.map((s) => s.url), ['https://example.com/start', 'https://example.com/hop1', 'https://example.com/hop2', 'https://example.com/hop3']);
  assert.ok(seen.every((s) => /Mozilla\/5\.0/.test(s.ua ?? '') && s.redirect === 'manual'));

  let calls = 0;
  const loop = (async () => (calls++, new Response(null, { status: 301, headers: { location: '/again' } }))) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/a', { fetchImpl: loop, lookup }), { ok: false, error: 'fetch_failed' });
  assert.equal(calls, 4);
});

test('fetchPage blocks a redirect to a private IP or a host that resolves privately', async () => {
  for (const location of ['http://10.0.0.5/admin', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'http://inside.example.com/', 'file:///etc/passwd']) {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => (urls.push(url), new Response(null, { status: 302, headers: { location } }))) as typeof fetch;
    assert.deepEqual(await fetchPage('https://example.com/r', { fetchImpl, lookup }), { ok: false, error: 'blocked_url' }, location);
    assert.deepEqual(urls, ['https://example.com/r'], 'never fetched the private hop');
  }
});

test('fetchPage: 404 is fetch_failed, slow is timeout, images are no_recipe_found', async () => {
  const notFound = (async () => html('nope', { status: 404 })) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/x', { fetchImpl: notFound, lookup }), { ok: false, error: 'fetch_failed' });

  const hang = ((_u: string, init: RequestInit) =>
    new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/slow', { fetchImpl: hang, lookup, timeoutMs: 30 }), { ok: false, error: 'timeout' });

  const ignoresSignal = (() => new Promise(() => {})) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/slow', { fetchImpl: ignoresSignal, lookup, timeoutMs: 30 }), { ok: false, error: 'timeout' });

  const stallBody = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('<html>')); } }), { headers: { 'content-type': 'text/html' } })) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/slow', { fetchImpl: stallBody, lookup, timeoutMs: 30 }), { ok: false, error: 'timeout' });

  const image = (async () => new Response('x', { headers: { 'content-type': 'image/jpeg' } })) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/p.jpg', { fetchImpl: image, lookup }), { ok: false, error: 'no_recipe_found' });

  const down = (async () => { throw new TypeError('network'); }) as typeof fetch;
  assert.deepEqual(await fetchPage('https://example.com/', { fetchImpl: down, lookup }), { ok: false, error: 'fetch_failed' });
});

test('fetchPage stops reading a huge body at the cap', async () => {
  let pulled = 0;
  const chunk = new TextEncoder().encode('<p>' + 'x'.repeat(64 * 1024) + '</p>');
  const endless = (head: string) =>
    (async () =>
      new Response(
        new ReadableStream({
          start(c) { c.enqueue(new TextEncoder().encode(head)); },
          pull(c) { pulled += chunk.byteLength; c.enqueue(chunk); },
        }),
        { headers: { 'content-type': 'text/html' } },
      )) as typeof fetch;
  const r = await fetchPage('https://example.com/big', { fetchImpl: endless(ld(NOODLES)), lookup, maxBytes: 1.5 * 1024 * 1024 });
  assert.ok(r.ok && r.body.length <= 1.5 * 1024 * 1024 + 10);
  assert.ok(pulled < 2 * 1024 * 1024, `read ${pulled} bytes`);
  assert.equal(r.ok && extractRecipe(r.body)?.title, 'Weeknight Garlic Noodles');
});

test('review fixes: decimals in plain lines, soybeans, different foods, warnings kept in say', () => {
  const r = extractTextRecipe('<h2>Ingredients</h2>0.5 tsp salt<br>1. 2 cups rice<br><h2>Method</h2>1. Cook it.<br>2. Eat.');
  assert.deepEqual(r?.ingredients, ['0.5 tsp salt', '2 cups rice']);
  assert.deepEqual(
    findConflicts([parseIngredient('1 cup soybeans')], { allergies: [{ item: 'soy' }], dislikes: [] }).map((c) => c.ingredient),
    ['soybeans'],
  );
  const ing = ['1 cup coconut milk', '2 cups whole milk', '1 cup chicken broth', '2 cups rolled oats', '2 sweet potatoes'].map(parseIngredient);
  assert.deepEqual(comparePantry(ing, ['milk', 'chicken', 'oats', 'potatoes']), {
    have: ['whole milk', 'rolled oats'],
    missing: ['coconut milk', 'chicken broth', 'sweet potatoes'],
  });
  assert.deepEqual(comparePantry([parseIngredient('1 cup milk')], ['coconut milk']).missing, ['milk']);
  assert.deepEqual(comparePantry(['2 garlic cloves', '3 celery stalks', '1 tsp ground cloves'].map(parseIngredient), ['garlic', 'celery']), {
    have: ['garlic cloves', 'celery stalks'],
    missing: ['ground cloves'],
  });
  const long = buildRecipeResult(
    {
      source: 'json-ld',
      title: 'A Very Long Made Up Recipe Title '.repeat(6),
      original_servings: 4,
      ingredients: Array.from({ length: 20 }, (_, i) => `1 cup ingredient number ${i}`).concat('1 cup walnuts'),
      steps: ['Mix.'],
    },
    { servings: 8, pantry: ['nothing here'], diet: { allergies: [{ who: 'Sam', item: 'nuts' }], dislikes: [] } },
  );
  assert.match(long.say, /Heads up: walnuts \(Sam: nuts allergy\)/);
});

test('conflicts are capped per saved item, so every allergy gets reported', () => {
  const ingredients = Array.from({ length: 60 }, (_, i) => parseIngredient(`1 cup milk and peanuts ${i}`));
  const conflicts = findConflicts(ingredients, { allergies: [{ item: 'milk' }, { item: 'peanut' }], dislikes: [{ item: 'peanuts' }] });
  assert.deepEqual(
    ['milk', 'peanut', 'peanuts'].map((b) => conflicts.filter((c) => c.because === b).length),
    [5, 5, 5],
  );
});

test('ingredient name ends at plus / or / ( / comma / for the, and drops a container word after a weight', () => {
  const names = [
    '2 tbsp olive oil plus extra for the dish',
    '400g passata or half our basic tomato sauce',
    '2 tbsp parsley, for the top',
    '1 tbsp butter (softened)',
    'Fresh basil for the garnish',
    '2 cups (500 ml) milk',
    '90g pack prosciutto',
    '125 g ball mozzarella',
    '400g tin chopped tomatoes',
    '250 ml jar of pesto',
    '1 pack crackers',
  ].map((l) => parseIngredient(l).name);
  assert.deepEqual(names, ['olive oil', 'passata', 'parsley', 'butter', 'Fresh basil', 'milk', 'prosciutto', 'mozzarella', 'chopped tomatoes', 'pesto', 'pack crackers']);

  const ings = ['2 tbsp olive oil plus extra for the dish', '400g passata or half our basic tomato sauce', '90g pack prosciutto'].map(parseIngredient);
  assert.deepEqual(comparePantry(ings, ['olive oil']), { have: ['olive oil'], missing: ['passata', 'prosciutto'] });
  assert.deepEqual(comparePantry(ings, ['tomato sauce', 'prosciutto']), { have: ['prosciutto'], missing: ['olive oil', 'passata'] });
  assert.equal(parseIngredient('400g passata or half our basic tomato sauce').raw, '400g passata or half our basic tomato sauce');
});

test('a closed parenthetical inside a name is dropped, not used as the cut point', () => {
  assert.equal(parseIngredient('1 cup light (or dark) brown sugar').name, 'light brown sugar');
  assert.equal(parseIngredient('2 tbsp olive oil (about 30 ml').name, 'olive oil');
  assert.deepEqual(comparePantry([parseIngredient('1 cup light (or dark) brown sugar')], ['light brown sugar']).missing, []);
});

test('a conflict found only in an alternative names the whole line, not the first option', () => {
  const ings = ['2 tbsp olive oil or butter', '2 tbsp butter'].map(parseIngredient);
  const got = findConflicts(ings, { allergies: [{ item: 'dairy' }], dislikes: [] }).map((c) => c.ingredient);
  assert.deepEqual(got, ['2 tbsp olive oil or butter', 'butter']);
});
