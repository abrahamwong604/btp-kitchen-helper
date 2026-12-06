import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney } from '../src/quote.js';
import { setup } from './helpers.js';
test('synthetic quote includes formatted amounts', async () => {
 const q = await (await setup().post('/quote', { people: 10 })).json() as any;
 assert.deepEqual([q.subtotal, q.gst, q.total, q.deposit_subtotal, q.deposit_gst, q.deposit_total], [1000, 50, 1050, 500, 25, 525]);
 assert.equal(formatMoney(q.subtotal), '$1,000.00');
});
test('missing rates require handoff', async () => {
 const saved = process.env.BTP_RATES_JSON; delete process.env.BTP_RATES_JSON;
 try { const res = await setup().post('/quote', { people: 10 }); assert.equal(res.status, 503); assert.deepEqual(await res.json(), { error: 'rates_not_configured', needs_human: true }); }
 finally { process.env.BTP_RATES_JSON = saved; }
});
