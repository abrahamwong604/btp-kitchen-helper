import type { Context, Hono } from 'hono';
import {
  type PantryRecord,
  type PantryStore,
  type Change,
  type Mode,
  applyChange,
  dedupe,
  normalisePhone,
  pantryStoreFromEnv,
  parseNote,
  phoneKey,
  sanitiseEntries,
  sayRecord,
  saySet,
} from './pantry.js';
import { type LookupFn, ERROR_SAY, buildRecipeResult, extractRecipe, fetchPage, isSocialUrl, normaliseUrl } from './recipe.js';

export type ExtraRouteDeps = {
  fetchImpl?: typeof fetch;
  pantry?: PantryStore;
  lookup?: LookupFn;
  recipeTimeoutMs?: number;
  recipeMaxBytes?: number;
  env?: Record<string, string | undefined>;
};

const STORE_DOWN = { ok: false, error: 'store_down', say: "I can't save that right now, so please tell me again later." } as const;
const BAD_PHONE = { ok: false, error: 'bad_phone', say: "That phone number doesn't look right, so I couldn't look it up." } as const;
const badRequest = (c: Context, detail: string) =>
  c.json({ ok: false, error: 'bad_request', detail, say: "Something went wrong on my side, so please send that again." }, 400);

async function readJson(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const body = await c.req.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isStringList = (v: unknown, max: number, len: number): v is string[] =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.length <= len);

/** Registers POST /recipe-from-url and POST /pantry-memory. Call after the auth, rate limit and body limit middleware. */
export function registerExtraRoutes(app: Hono, deps: ExtraRouteDeps = {}) {
  const pantry = deps.pantry ?? pantryStoreFromEnv(deps.env ?? process.env, deps.fetchImpl ?? fetch);

  app.post('/recipe-from-url', async (c) => {
    const body = await readJson(c);
    if (!body || typeof body.url !== 'string' || !body.url.trim() || body.url.length > 2048) return badRequest(c, 'url is required');
    const { servings, pantry: have, phone } = body;
    if (servings !== undefined && (typeof servings !== 'number' || !Number.isFinite(servings) || servings < 1 || servings > 60)) {
      return badRequest(c, 'servings must be a number from 1 to 60');
    }
    if (have !== undefined && !isStringList(have, 200, 80)) return badRequest(c, 'pantry must be a list of up to 200 short strings');

    const url = normaliseUrl(body.url);
    const social = isSocialUrl(url);
    try {
      const page = await fetchPage(url, { fetchImpl: deps.fetchImpl, lookup: deps.lookup, timeoutMs: deps.recipeTimeoutMs, maxBytes: deps.recipeMaxBytes });
      if (!page.ok) {
        if (social && page.error !== 'blocked_url') return c.json({ ok: false, error: 'no_recipe_found', say: ERROR_SAY.social });
        return c.json({ ok: false, error: page.error, say: ERROR_SAY[page.error] });
      }
      const recipe = extractRecipe(page.body);
      if (!recipe) return c.json({ ok: false, error: 'no_recipe_found', say: social ? ERROR_SAY.social : ERROR_SAY.no_recipe_found });

      // A phone that was sent but can't be used is reported in say, never skipped silently.
      let diet: PantryRecord | null = null;
      let dietProblem: 'bad_phone' | 'store_down' | undefined;
      if (phone !== undefined && phone !== null) {
        const digits = normalisePhone(phone);
        if (!digits) dietProblem = 'bad_phone';
        else {
          try {
            diet = await pantry.get(phoneKey(digits));
          } catch {
            dietProblem = 'store_down';
          }
        }
      }
      return c.json(buildRecipeResult(recipe, { servings: servings as number | undefined, pantry: have as string[] | undefined, diet, dietProblem }));
    } catch {
      return c.json({ ok: false, error: 'fetch_failed', say: ERROR_SAY.fetch_failed });
    }
  });

  app.post('/pantry-memory', async (c) => {
    const body = await readJson(c);
    if (!body) return badRequest(c, 'JSON body is required');
    const { action } = body;
    if (action !== 'get' && action !== 'set') return badRequest(c, 'action must be "get" or "set"');
    const digits = normalisePhone(body.phone);
    if (!digits) return c.json(BAD_PHONE);
    const key = phoneKey(digits);

    if (action === 'get') {
      try {
        const r = await pantry.get(key);
        return c.json({ ok: true, allergies: r.allergies, dislikes: r.dislikes, ...(r.updated_at ? { updated_at: r.updated_at } : {}), say: sayRecord(r) });
      } catch {
        return c.json(STORE_DOWN);
      }
    }

    const mode = body.mode ?? 'add';
    if (mode !== 'add' && mode !== 'replace' && mode !== 'remove') return badRequest(c, 'mode must be "add", "replace" or "remove"');
    const { note, allergies, dislikes } = body;
    if (note !== undefined && (typeof note !== 'string' || note.length > 500)) return badRequest(c, 'note must be text up to 500 characters');
    if ((allergies !== undefined && !Array.isArray(allergies)) || (dislikes !== undefined && !Array.isArray(dislikes))) {
      return badRequest(c, 'allergies and dislikes must be lists');
    }
    if (note === undefined && allergies === undefined && dislikes === undefined) return badRequest(c, 'send note, allergies or dislikes');

    const parsed = typeof note === 'string' ? parseNote(note) : { allergies: [], dislikes: [] };
    const sentAllergies = sanitiseEntries(allergies);
    const sentDislikes = sanitiseEntries(dislikes);
    // A list counts only if it is explicitly empty or has a valid item: ["  "] must not wipe a saved list.
    const counts = (raw: unknown[] | undefined, valid: unknown[]) => raw !== undefined && (raw.length === 0 || valid.length > 0);
    const change: Change = {
      allergies: dedupe([...sentAllergies, ...parsed.allergies]),
      dislikes: dedupe([...sentDislikes, ...parsed.dislikes]),
      hasAllergies: counts(allergies, sentAllergies) || parsed.allergies.length > 0,
      hasDislikes: counts(dislikes, sentDislikes) || parsed.dislikes.length > 0,
    };
    if (
      (!change.hasAllergies && !change.hasDislikes) ||
      (!change.allergies.length && !change.dislikes.length && (mode !== 'replace' || typeof note === 'string'))
    ) {
      return c.json({ ok: false, error: 'bad_note', say: 'I didn\'t catch that, so could you say it like "Sam is allergic to peanuts" or "no cilantro"?' });
    }

    try {
      const current = await pantry.get(key);
      const { record, dropped } = applyChange(current, change, mode as Mode);
      const saved = await pantry.set(key, record);
      return c.json({
        ok: true,
        allergies: saved.allergies,
        dislikes: saved.dislikes,
        ...(saved.updated_at ? { updated_at: saved.updated_at } : {}),
        say: saySet(change, mode as Mode, dropped),
      });
    } catch {
      return c.json(STORE_DOWN);
    }
  });
}
