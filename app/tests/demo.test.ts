import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chefOnCall, followUp, quoteFlow, quote, specialists } from '../lib/demo';

test('demo copy follows the pricing and language rules', () => {
  const copy = JSON.stringify({ chefOnCall, followUp, quoteFlow, quote, specialists });
  assert.doesNotMatch(copy, /Cantonese/i);
  assert.doesNotMatch(copy, /deposit\s+of\s+\$/i);
  assert.equal(quote.base, 'from $1,875 + GST');
  assert.equal(quote.total, '$1,968.75 with GST');
  const response = quoteFlow.find(item => item.role === 'agent' && item.text.includes('For 25 people'));
  assert.ok(response && response.text.includes(`it's ${quote.base}, so ${quote.total}`));
});
