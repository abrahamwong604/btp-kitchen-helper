import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { timingSafeEqual } from 'node:crypto';
import type { ClassService } from './classes.js';
import type { Db } from './db.js';
import { checkReply } from './guards.js';
import { type ExtraRouteDeps, registerExtraRoutes } from './extra-routes.js';
import { buildOpenApi } from './openapi.js';
import { DEPOSIT_TEXT, quotePrivate } from './quote.js';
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
  const windows = new Map<string, { start: number; count: number }>();

  // Request log: method, path, status and timing only. No bodies, queries, headers or customer data.
  app.use('*', async (c, next) => {
    const start = now();
    await next();
    log({ ts: new Date().toISOString(), method: c.req.method, path: c.req.path, status: c.res.status, ms: now() - start });
  });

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
    const q = quotePrivate(people);
    if ('needs_human' in q) return c.json(q);
    const quote_id = deps.db.saveQuote(q, now());
    return c.json({ quote_id, ...q, notes: QUOTE_NOTES });
  });

  app.post('/deposit-link', async (c) => {
    const body = await readJson(c);
    const id = body?.quote_id;
    if (typeof id !== 'string' || !/^q_[a-f0-9]{16}$/.test(id)) return c.json({ error: 'quote_id is required' }, 400);
    if (!deps.db.quoteExists(id)) return c.json({ error: 'unknown quote_id' }, 404);
    // TODO: swap for a Stripe Payment Link only after Abraham approves real payments and confirms the deposit base.
    // Keys come from env only; never commit one.
    return c.json({ url: `https://pay.example.invalid/deposit/${id}`, placeholder: true, deposit_text: DEPOSIT_TEXT });
  });

  app.post('/check-reply', async (c) => {
    const body = await readJson(c);
    const text = body?.text;
    if (typeof text !== 'string' || text.length > 5000) return c.json({ error: 'text is required (max 5000 chars)' }, 400);
    return c.json(checkReply(text, body?.tool_results, { allowlist: deps.allowlist, venues: deps.venues }));
  });

  registerExtraRoutes(app, deps.extra);

  app.notFound((c) => c.json({ error: 'not found' }, 404));
  app.onError((_err, c) => c.json({ error: 'internal error' }, 500));

  return app;
}
