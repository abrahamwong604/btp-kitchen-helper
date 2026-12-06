import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, quotePrivate } from '../src/quote.js';

const ok = (n: number) => {
  const q = quotePrivate(n);
  assert.ok(!('needs_human' in q), `expected a quote for ${n}`);
  return q;
};

test('10 people: $750 + $37.50 GST = $787.50', () => {
  const q = ok(10);
  assert.deepEqual([q.subtotal, q.gst, q.total], [750, 37.5, 787.5]);
  assert.equal(q.from_text, 'from $750 + GST');
  assert.equal(q.total_text, '$787.50 with GST');
});

test('12 people: $900 + $45 GST = $945', () => {
  const q = ok(12);
  assert.deepEqual([q.subtotal, q.gst, q.total], [900, 45, 945]);
  assert.equal(q.from_text, 'from $900 + GST');
  assert.equal(q.total_text, '$945 with GST');
});

test('18 people: $1,350 + $67.50 GST = $1,417.50', () => {
  const q = ok(18);
  assert.deepEqual([q.subtotal, q.gst, q.total], [1350, 67.5, 1417.5]);
  assert.equal(q.from_text, 'from $1,350 + GST');
  assert.equal(q.total_text, '$1,417.50 with GST');
});

test('every row matches knowledge/quote_table.md', () => {
  for (let n = 10; n <= 20; n++) {
    const q = ok(n);
    assert.equal(q.subtotal, Math.max(750, 75 * n));
    assert.equal(Math.round(q.total * 100), Math.round(q.subtotal * 105));
  }
  assert.equal(ok(20).total, 1575);
});

test('9, 21 and non-integers need a human', () => {
  for (const n of [9, 21, 0, -3, 12.5, NaN]) {
    assert.deepEqual(quotePrivate(n), { needs_human: true, reason: 'unknown_price' });
  }
});

test('quote carries no deposit amount', () => {
  for (let n = 10; n <= 20; n++) {
    const q = ok(n) as Record<string, unknown>;
    for (const [k, v] of Object.entries(q)) if (/deposit/i.test(k)) assert.equal(typeof v, 'string');
    assert.equal(q.deposit_text, 'A 50% deposit holds the date.');
    assert.doesNotMatch(String(q.deposit_text), /\$|\d+\.\d/);
  }
});

test('formatMoney', () => {
  assert.equal(formatMoney(1417.5), '$1,417.50');
  assert.equal(formatMoney(945), '$945');
  assert.equal(formatMoney(866.25), '$866.25');
});
