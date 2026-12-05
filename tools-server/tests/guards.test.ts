import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReply } from '../src/guards.js';
import { BASE_PRICE_ALLOWLIST, buildPriceAllowlist, loadClasses, parseDollarAmounts, readKnowledge } from '../src/knowledge.js';
import { VenueBlocklist } from '../src/venues.js';
import { FAKE_ADDRESS, FAKE_CENTRE, FAKE_FACILITY, FAKE_ZIP, fakeDetail } from './helpers.js';

process.env.BTP_BLOCKED_VENUES = 'Blockedtown, The Hall (West Wing)';
const allowlist = buildPriceAllowlist();
const check = (text: string, toolResults?: unknown, venues?: VenueBlocklist) => checkReply(text, toolResults, { allowlist, venues });
const rules = (text: string, toolResults?: unknown, venues?: VenueBlocklist) => check(text, toolResults, venues).violations.map((v) => v.rule);

const BAD: Array<[string, string]> = [
  ['A private class for 12 is $1,100 + GST.', 'price'],
  ['The class is at 4821 Fakewood Street, see you there!', 'venue'],
  ['Our Cantonese dim sum class is a hit.', 'word'],
  ['It is $75 per person, all-inclusive.', 'word'],
  ['Good news, this is allergy-safe so your daughter can join.', 'word'],
];

const CLEAN = [
  "I'm Abraham's AI kitchen helper. Sticky dough is normal at first. Dust your hands, not the dough, and rest it ten minutes. What does it feel like now?",
  'The Holiday Baking Lab on Sun Dec 20, 10 AM to 12 PM is $75 + GST, and there is plenty of room. Here is the sign-up link: https://anc.ca.apm.activecommunities.com/vancouver/activity/search/detail/643561',
  'For 12 people it is from $900 + GST, so $945 with GST. A 50% deposit holds the date, and our team confirms the amount, date and final menu.',
  'The sign-up link shows the location details, and our team can answer anything else.',
  'We cook Hong Kong-style dishes like siu mai and pineapple buns. Want me to find a class for 8 people at your place? Abraham will confirm the price.',
];

test('flags the 5 bad strings', () => {
  for (const [text, rule] of BAD) {
    const r = check(text);
    assert.equal(r.ok, false, text);
    assert.ok(r.violations.some((v) => v.rule === rule), `${text} -> ${JSON.stringify(r.violations)}`);
  }
});

test('passes the 5 clean strings', () => {
  for (const text of CLEAN) assert.deepEqual(check(text), { ok: true, violations: [] }, text);
});

test('price guard uses tool results as data', () => {
  assert.deepEqual(rules('From $1,050 + GST, so $1,102.50 with GST.'), []); // quote table row (14)
  assert.deepEqual(rules('That is $123.45.'), ['price']);
  assert.deepEqual(rules('That is $123.45.', { from_text: 'from $123.45 + GST' }), []);
  assert.deepEqual(rules('That is $640.', { quote: { subtotal: 640 } }), []);
  // deposit fields in tool results never legitimise an amount
  assert.deepEqual(rules('That is $393.75.', { deposit: 393.75, deposit_text: '$393.75' }), ['price']);
});

test('school and PAC prices are not on the allowlist', () => {
  for (const p of ['$50 + GST per family', '$35 + GST per kid', '$28 + GST per student', '$15 + GST per kid', '$30 + GST']) {
    assert.deepEqual(rules(p), ['price'], p);
  }
});

test('base allowlist matches the rate card', () => {
  const card = new Set(parseDollarAmounts(readKnowledge('rate_card.md')));
  for (const n of BASE_PRICE_ALLOWLIST) assert.ok(card.has(n), `$${n} missing from rate_card.md`);
});

test('no deposit dollar amount, even an allowed one', () => {
  assert.ok(rules('The deposit is $472.50.').includes('deposit_amount'));
  assert.ok(rules('For 20 people a 50% deposit of $750 holds the date.').includes('deposit_amount'));
  assert.ok(rules('A 50% deposit of just $472.50 holds it.').includes('deposit_amount'));
  assert.ok(rules('That is $750 for the deposit.').includes('deposit_amount'));
  assert.deepEqual(rules('A 50% deposit holds the date.'), []);
  assert.deepEqual(rules('For 12 it is from $900 + GST, and a 50% deposit holds the date.'), []);
  assert.deepEqual(rules('A 50% deposit holds the date, and for 12 it is from $900 + GST.'), []);
});

test('venue guard patterns', () => {
  for (const t of [
    'Meet us at 123 Main Street.',
    'It is on W 10th Ave.',
    'Head to Oak Street and turn left.',
    'Postal code V6B 4Y8.',
    'It is at the community centre by the park.',
    'Here is the map: https://maps.google.com/?q=somewhere',
  ]) assert.ok(rules(t).includes('venue'), t);
});

test('venue guard learns names and addresses from ActiveNet at runtime', () => {
  const venues = new VenueBlocklist();
  venues.addFromDetail(fakeDetail('5 openings remaining').body.detail);
  for (const t of [`It's at ${FAKE_CENTRE}.`, 'It is at Maplewood Hollow.', 'The class is at MHC.', `Room in ${FAKE_FACILITY}`, `near ${FAKE_ZIP}`, FAKE_ADDRESS]) {
    assert.ok(rules(t, undefined, venues).includes('venue'), t);
  }
  // generic facility names like "Kitchen" are not blocked
  assert.deepEqual(rules('Preheat the oven and clear your kitchen counter.', undefined, venues), []);
  const leaked = JSON.stringify(check(`It's at ${FAKE_CENTRE}.`, undefined, venues));
  assert.ok(!leaked.includes('Maplewood'), 'violation must not echo the venue');
});

test('word guard', () => {
  for (const t of [
    'This is canton-style food.', 'all in price', 'It is all-in.', 'GST included.', 'Price including GST.',
    'A healthy dish.', 'It is gluten-free.', 'It is safe for allergies.', 'This will cure colds.', 'Great for weight loss.',
    'Classes in Blockedtown too.', 'This one is nut-free.', 'The siu mai is safe for a peanut allergy.',
    'It is safe with your son\'s nut allergy.', "It's $945 all in.", 'From $75 + GST, all in.',
    'It\'s not spicy and is safe for peanut allergies.',
    'It\'s $75 all in for the class.',
    'Meet us at The Hall (West Wing).',
    'It\'s $75 all in the Friday session.',
  ]) assert.ok(rules(t).includes('word'), t);
  for (const t of [
    'Put it all in the bowl and mix.', 'Lap cheong is a cured sausage.', 'Ingredients are included.',
    "I can't say whether it's safe for a peanut allergy, so our team will check with Abraham.",
    'It is not safe for a nut allergy, and our team can answer anything else.',
    'Classes start at $75 + GST, all in the Metro Vancouver area.',
    'Classes start at $75 + GST, all in Metro Vancouver.',
  ]) {
    assert.deepEqual(rules(t), [], t);
  }
});

test('seat count guard', () => {
  assert.ok(rules('There are 7 spots left.').includes('seat_count'));
  assert.ok(rules('Only 3 seats!').includes('seat_count'));
  assert.deepEqual(rules('There are a few spots left.'), []);
});

test('every class name, time and price text in the catalogue passes', () => {
  for (const c of loadClasses()) {
    const t = `${c.name} on ${c.weekday} ${c.date}, ${c.time}, for ${c.audience}: ${c.price.replace(/\s*\(.*\)$/, '')}. Sign up: ${c.register_url}`;
    assert.deepEqual(check(t), { ok: true, violations: [] }, t);
  }
});
