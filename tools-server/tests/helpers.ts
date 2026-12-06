process.env.BTP_RATES_JSON = JSON.stringify({ version: 'synthetic', gst_rate: 0.05, deposit_pct: 50, max_auto_discount_pct: 10, offers: { team: { label: 'Team', unit: 'person', unit_plural: 'people', price: 100, min_units: 10, max_units: 40, start_price: 1000 } } });
import { createApp } from '../src/app.js';
import type { ExtraRouteDeps } from '../src/extra-routes.js';
import { MemoryPantryStore } from '../src/pantry.js';
import { ClassService } from '../src/classes.js';
import { openDb } from '../src/db.js';
import { buildPriceAllowlist, loadClasses } from '../src/knowledge.js';
import { VenueBlocklist } from '../src/venues.js';

export const API_KEY = 'test-key-not-a-secret';

// Made-up venue data. Shaped like ActiveNet's detail payload.
export const FAKE_CENTRE = 'Maplewood Hollow Community Centre (MHC)';
export const FAKE_ADDRESS = '4821 Fakewood Street';
export const FAKE_ZIP = 'V5X 1A1';
export const FAKE_FACILITY = 'MHC Teaching Kitchen';

export function fakeDetail(spaceStatus: string) {
  return {
    body: {
      detail: {
        space_status: spaceStatus,
        centers: [{ id: 1, name: FAKE_CENTRE, address1: FAKE_ADDRESS, address2: '', city: 'Vancouver', zip_code: FAKE_ZIP }],
        facilities: [
          { id: 2, name: 'Kitchen', address1: FAKE_ADDRESS, zip_code: FAKE_ZIP },
          { id: 3, name: FAKE_FACILITY, address1: FAKE_ADDRESS, zip_code: FAKE_ZIP },
        ],
      },
    },
  };
}

export function setup(
  opts: {
    status?: (id: string) => string | Error;
    now?: () => number;
    rateLimitPerMinute?: number;
    extra?: ExtraRouteDeps;
    log?: (line: Record<string, unknown>) => void;
  } = {},
) {
  const calls: string[] = [];
  const fetchImpl = async (url: string) => {
    calls.push(url);
    const id = url.match(/detail\/(\d+)/)![1];
    const s = opts.status ? opts.status(id) : '22 openings remaining';
    if (s instanceof Error) throw s;
    return new Response(JSON.stringify(fakeDetail(s)), { headers: { 'content-type': 'application/json' } });
  };
  const db = openDb(':memory:');
  const venues = new VenueBlocklist();
  const now = opts.now ?? (() => Date.parse('2026-12-05T18:00:00Z'));
  const classes = new ClassService({ classes: loadClasses(), db, venues, fetchImpl, live: true, now });
  const app = createApp({
    apiKey: API_KEY, classes, db, venues, allowlist: buildPriceAllowlist(), now,
    rateLimitPerMinute: opts.rateLimitPerMinute, log: opts.log ?? (() => {}),
    extra: opts.extra ?? { pantry: new MemoryPantryStore(), fetchImpl: async () => { throw new Error('no network in tests'); } },
  });
  const req = (path: string, init: RequestInit = {}, key: string | null = API_KEY) =>
    app.request(path, {
      ...init,
      headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}), ...(init.headers ?? {}) },
    });
  const post = (path: string, body: unknown, key: string | null = API_KEY) =>
    req(path, { method: 'POST', body: JSON.stringify(body) }, key);
  return { app, db, venues, classes, calls, req, post };
}
