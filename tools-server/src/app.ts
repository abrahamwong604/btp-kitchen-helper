import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { timingSafeEqual } from 'node:crypto';
import type { ClassService } from './classes.js';
import type { Db } from './db.js';
import { checkReply } from './guards.js';
import { type ExtraRouteDeps, registerExtraRoutes } from './extra-routes.js';
import { buildOpenApi } from './openapi.js';
import { DEPOSIT_TEXT, formatMoney } from './quote.js';
import { loadRates } from './rates.js';
import type { VenueBlocklist } from './venues.js';

export type AppDeps = {
  apiKey: string;
  classes: ClassService;
  db: Db;
  venues: VenueBlocklist;
  allowlist: Set<number>;
  publicBaseUrl?: string;
  rateLimitPerMinute?: number;
  log?: (line: Record<string, unknown>) => void;
  now?: () => number;
  extra?: ExtraRouteDeps;
};

const QUOTE_NOTES = [
  'Our team confirms the date, final menu and price. Some menus can cost more.',
  'Booking windows: Holiday and Christmas, Dec 1 to 23, 2026; Lunar New Year, Jan 4 to Feb 14, 2027.',
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function keyMatches(given: string | undefined, expected: string): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readJson(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const body = await c.req.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const log = deps.log ?? ((line) => console.log(JSON.stringify(line)));
  const now = deps.now ?? Date.now;
  const limit = deps.rateLimitPerMinute ?? 60;
  const approvals = new Map<string, string>();
  const rpc = async (name: string, body: Record<string, unknown>) => {
    const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_KEY;
    if (!url || !key) return null;
    const response = await (deps.extra?.fetchImpl ?? fetch)(`${url.replace(/\/+$/, '')}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('store unavailable');
    return await response.json() as Record<string, unknown>;
  };
  const windows = new Map<string, { start: number; count: number }>();

  // Request log: method, path, status and timing only. No bodies, queries, headers or customer data.
  app.use('*', async (c, next) => {
    const start = now();
    await next();
    log({ ts: new Date().toISOString(), method: c.req.method, path: c.req.path, status: c.res.status, ms: now() - start });
  });

  app.get('/demo-deposit/:id', (c) => c.html('<!doctype html><title>Demo deposit</title><h1>Demo deposit</h1><p>No payment is taken.</p>'));
  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/openapi.json', (c) => {
    const base = deps.publicBaseUrl || new URL(c.req.url).origin;
    return c.json(buildOpenApi(base.replace(/\/$/, '')));
  });

  app.use('*', async (c, next) => {
    const key = c.req.header('x-api-key');
    if (!keyMatches(key, deps.apiKey)) return c.json({ error: 'unauthorized' }, 401);
    const t = now();
    const w = windows.get(key!);
    if (!w || t - w.start >= 60_000) windows.set(key!, { start: t, count: 1 });
    else if (++w.count > limit) {
      c.header('Retry-After', String(Math.ceil((w.start + 60_000 - t) / 1000)));
      return c.json({ error: 'rate limited' }, 429);
    }
    await next();
  });

  app.use('*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: 'body too large' }, 413) }));

  app.get('/classes', async (c) => {
    const { from, to, topic, audience } = c.req.query();
    if ((from && !DATE.test(from)) || (to && !DATE.test(to))) return c.json({ error: 'from and to must be YYYY-MM-DD' }, 400);
    if ((topic && topic.length > 100) || (audience && audience.length > 50)) return c.json({ error: 'query too long' }, 400);
    return c.json(await deps.classes.list({ from, to, topic, audience }));
  });

  app.post('/quote', async (c) => {
    const body = await readJson(c);
    const people = body?.people;
    if (typeof people !== 'number' || !Number.isInteger(people) || people < 1 || people > 500) {
      return c.json({ error: 'people must be a whole number' }, 400);
    }
    const rates = await loadRates();
    if (!rates) return c.json({error:'rates_not_configured', needs_human:true}, 503);
    const offer = rates.offers[typeof body?.offer === 'string' ? body.offer : 'team'];
    if (!offer || (offer.min_units !== null && people < offer.min_units) || (offer.max_units !== undefined && people > offer.max_units)) return c.json({needs_human:true, reason:'unknown_price'});
    const pct = body?.discountPct ?? body?.discount_pct ?? 0;
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) return c.json({error:'invalid discount'},400);
    const reasons:string[] = [];
    if (offer.open_question || offer.start_price === null) reasons.push('start price needs confirmation');
    if (pct > rates.max_auto_discount_pct) reasons.push('discount exceeds automatic limit');
    if (pct > 0 && (typeof body?.trade !== 'string' || !body.trade.trim())) return c.json({error:'discount_requires_trade', needs_human:true}, 400);
    const cents = (n:number) => Math.round((n + Number.EPSILON)*100);
    const list = offer.flat_price !== undefined ? cents(offer.flat_price) + cents(offer.extra_person_price ?? 0)*Math.max(0,people-(offer.covers_units ?? 0)) : cents(offer.price ?? 0)*people;
    const discounted = Math.round(list*(1-pct/100));
    const sub = pct && !reasons.length ? Math.max(discounted,cents(offer.start_price!)) : list;
    const gst = Math.round(sub*rates.gst_rate), deposit = Math.round(sub*rates.deposit_pct/100), depositGst = Math.round(gst*rates.deposit_pct/100);
    const q = {people, subtotal:sub/100, gst:gst/100, total:(sub+gst)/100, deposit:deposit/100, deposit_subtotal:deposit/100, deposit_gst:depositGst/100, deposit_total:(deposit+depositGst)/100, floor_applied:sub>discounted && pct>0 && !reasons.length, needs_abraham:reasons.length>0, needs_owner:reasons.length>0, reasons, from_text:`from ${formatMoney(sub/100)} + GST`, total_text:`${formatMoney((sub+gst)/100)} with GST`, text: Object.fromEntries(Object.entries({subtotal:sub/100, gst:gst/100, total:(sub+gst)/100, deposit_subtotal:deposit/100, deposit_gst:depositGst/100, deposit_total:(deposit+depositGst)/100}).map(([k,v]) => [k, formatMoney(v)])), deposit_text:DEPOSIT_TEXT};
    const quote_id = deps.db.saveQuote(q, now());
    approvals.set(quote_id, 'pending');
    try { await rpc('btp_demo_save_quote', { p_quote_id: quote_id, p_details: q }); } catch { return c.json({ error: 'store_down', needs_human: true }, 503); }
    return c.json({ quote_id, ...q, approval_status: 'pending', notes: QUOTE_NOTES });
  });

  app.post('/deposit-link', async (c) => {
    const body = await readJson(c);
    const id = body?.quote_id;
    if (typeof id !== 'string' || !/^q_[a-f0-9]{16}$/.test(id)) return c.json({ error: 'quote_id is required' }, 400);
    if (!deps.db.quoteExists(id)) return c.json({ error: 'unknown quote_id' }, 404);
    // TODO: swap for a Stripe Payment Link only after Abraham approves real payments and confirms the deposit base.
    // Keys come from env only; never commit one.
    const live = process.env.BTP_MODE === 'live' && process.env.STRIPE_PAYMENT_LINK_BASE;
    return c.json({ url: live ? `${live}?client_reference_id=${encodeURIComponent(id)}` : `${(deps.publicBaseUrl || new URL(c.req.url).origin).replace(/\/$/, '')}/demo-deposit/${id}`, placeholder: !live, deposit_text: DEPOSIT_TEXT });
  });

  app.post('/check-reply', async (c) => {
    const body = await readJson(c);
    const text = body?.text;
    if (typeof text !== 'string' || text.length > 5000) return c.json({ error: 'text is required (max 5000 chars)' }, 400);
    const rates = await loadRates();
    const allowlist = new Set(deps.allowlist);
    if (rates) for (const offer of Object.values(rates.offers)) for (const n of [offer.price, offer.flat_price, offer.start_price, offer.extra_person_price]) if (typeof n === 'number') allowlist.add(Math.round(n * 100));
    return c.json(checkReply(text, body?.tool_results, { allowlist, venues: deps.venues }));
  });

  app.post('/approve', async (c) => {
    const body = await readJson(c);
    const id = body?.quote_id;
    if (typeof body?.code !== 'string' || !keyMatches(body.code, process.env.OWNER_CODE ?? '')) return c.json({ error: 'not_authorized' }, 403);
    if (typeof id !== 'string' || !deps.db.quoteExists(id)) return c.json({ error: 'unknown_quote' }, 404);
    const decision = body?.decision === 'declined' ? 'declined' : 'approved';
    try { const result = await rpc('btp_demo_approve', { p_quote_id: id, p_code: body.code, p_decision: decision }); if (result && result.ok !== true) return c.json({ error: 'approval_failed' }, 503); } catch { return c.json({ error: 'store_down' }, 503); }
    approvals.set(id, decision);
    return c.json({ ok: true, quote_id: id, status: decision });
  });
  app.get('/status/:id', async (c) => {
    const id = c.req.param('id');
    if (!deps.db.quoteExists(id) && !(process.env.SUPABASE_URL && process.env.SUPABASE_KEY)) return c.json({ error: 'unknown_quote' }, 404);
    try { const result = await rpc('btp_demo_status', { p_quote_id: id }); if (result) { if (result.ok !== true) return c.json({ error: 'unknown_quote' }, 404); return c.json({ ok: true, quote_id: id, status: result.status }); } } catch { return c.json({ error: 'store_down' }, 503); }
    return c.json({ ok: true, quote_id: id, status: approvals.get(id) ?? 'pending' });
  });
  registerExtraRoutes(app, deps.extra);

  app.notFound((c) => c.json({ error: 'not found' }, 404));
  app.onError((_err, c) => c.json({ error: 'internal error' }, 500));

  return app;
}
