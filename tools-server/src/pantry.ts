import { createHash } from 'node:crypto';

export const MAX_ENTRIES = 30;
export const MAX_ITEM_CHARS = 40;

export type DietEntry = { who?: string; item: string };
export type PantryRecord = { allergies: DietEntry[]; dislikes: DietEntry[]; updated_at?: string };

/** Stores allergies and dislikes per phone. Keys are always sha256 hex of the phone digits, never the number itself. */
export interface PantryStore {
  get(phoneKey: string): Promise<PantryRecord>;
  set(phoneKey: string, record: PantryRecord): Promise<PantryRecord>;
}

/** Digits only (strips +, spaces, dashes, dots, parentheses); 10 to 15 digits, else null. 10 digits get the North American 1 prefix. */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 40) return null;
  const s = raw.replace(/[+\s().-]/g, '');
  if (!/^\d{10,15}$/.test(s)) return null;
  return s.length === 10 ? '1' + s : s;
}

export const phoneKey = (digits: string) => createHash('sha256').update(digits).digest('hex');

const emptyRecord = (): PantryRecord => ({ allergies: [], dislikes: [] });

export class MemoryPantryStore implements PantryStore {
  #records = new Map<string, PantryRecord>();
  constructor(private now: () => number = Date.now) {}
  async get(key: string): Promise<PantryRecord> {
    const r = this.#records.get(key);
    return r ? structuredClone(r) : emptyRecord();
  }
  async set(key: string, record: PantryRecord): Promise<PantryRecord> {
    const saved = { allergies: record.allergies, dislikes: record.dislikes, updated_at: new Date(this.now()).toISOString() };
    this.#records.set(key, structuredClone(saved));
    return structuredClone(saved);
  }
}

/** Calls the btp_demo_pantry_get / btp_demo_pantry_set PostgREST RPCs with the publishable key. */
export class SupabasePantryStore implements PantryStore {
  constructor(private opts: { url: string; key: string; fetchImpl?: typeof fetch; timeoutMs?: number }) {}

  async #rpc(fn: string, body: Record<string, unknown>): Promise<PantryRecord> {
    const { url, key, fetchImpl = fetch, timeoutMs = 6000 } = this.opts;
    const res = await fetchImpl(`${url.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`pantry store HTTP ${res.status}`);
    const data = (await res.json()) as Record<string, unknown> | null;
    if (!data || data.ok !== true) throw new Error('pantry store said not ok');
    return {
      allergies: sanitiseEntries(data.allergies),
      dislikes: sanitiseEntries(data.dislikes),
      ...(typeof data.updated_at === 'string' ? { updated_at: data.updated_at } : {}),
    };
  }

  get(key: string) {
    return this.#rpc('btp_demo_pantry_get', { p_key: key });
  }
  set(key: string, record: PantryRecord) {
    return this.#rpc('btp_demo_pantry_set', { p_key: key, p_allergies: record.allergies, p_dislikes: record.dislikes });
  }
}

export function pantryStoreFromEnv(env: Record<string, string | undefined> = process.env, fetchImpl?: typeof fetch): PantryStore {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_KEY?.trim();
  return url && key ? new SupabasePantryStore({ url, key, fetchImpl }) : new MemoryPantryStore();
}

// ---------- entries ----------

const cut = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n).trim();

export function makeEntry(item: unknown, who?: unknown): DietEntry | null {
  if (typeof item !== 'string') return null;
  const i = cut(item, MAX_ITEM_CHARS);
  if (!i) return null;
  const w = typeof who === 'string' ? cut(who, MAX_ITEM_CHARS) : '';
  return w ? { who: w, item: i } : { item: i };
}

/** Accepts [{who?, item}] or ["item"]; drops anything else. */
export function sanitiseEntries(v: unknown): DietEntry[] {
  if (!Array.isArray(v)) return [];
  const out: DietEntry[] = [];
  for (const x of v) {
    const e = typeof x === 'string' ? makeEntry(x) : x && typeof x === 'object' ? makeEntry((x as DietEntry).item, (x as DietEntry).who) : null;
    if (e) out.push(e);
  }
  return dedupe(out);
}

const entryKey = (e: DietEntry) => `${(e.who ?? '').toLowerCase()}\u0000${e.item.toLowerCase()}`;

export function dedupe(list: DietEntry[]): DietEntry[] {
  const seen = new Set<string>();
  return list.filter((e) => !seen.has(entryKey(e)) && (seen.add(entryKey(e)), true));
}

export type Mode = 'add' | 'replace' | 'remove';
export type Change = { allergies: DietEntry[]; dislikes: DietEntry[]; hasAllergies: boolean; hasDislikes: boolean };

/** Applies a change. Remove drops matching items from both lists (all people unless `who` is given). */
export function applyChange(current: PantryRecord, change: Change, mode: Mode): { record: PantryRecord; dropped: number } {
  if (mode === 'remove') {
    const targets = [...change.allergies, ...change.dislikes];
    const keep = (e: DietEntry) =>
      !targets.some((t) => t.item.toLowerCase() === e.item.toLowerCase() && (!t.who || t.who.toLowerCase() === (e.who ?? '').toLowerCase()));
    return { record: { allergies: current.allergies.filter(keep), dislikes: current.dislikes.filter(keep) }, dropped: 0 };
  }
  const next = (old: DietEntry[], add: DietEntry[], has: boolean) => dedupe(mode === 'replace' && has ? add : [...old, ...add]);
  const allergies = next(current.allergies, change.allergies, change.hasAllergies);
  const dislikes = next(current.dislikes, change.dislikes, change.hasDislikes);
  const dropped = Math.max(0, allergies.length - MAX_ENTRIES) + Math.max(0, dislikes.length - MAX_ENTRIES);
  return { record: { allergies: allergies.slice(0, MAX_ENTRIES), dislikes: dislikes.slice(0, MAX_ENTRIES) }, dropped };
}

// ---------- free-text notes ----------

export const TOP_ALLERGENS = new Set([
  'nut', 'nuts', 'peanut', 'peanuts', 'tree nut', 'tree nuts', 'dairy', 'milk', 'egg', 'eggs', 'soy', 'wheat', 'gluten', 'sesame', 'fish', 'shellfish',
]);

const NOT_NAMES = new Set(
  ('i we you they he she it my our your their no not none nobody everyone everybody all also and but or so the a an please kids kid family ' +
    'allergic allergy allergies hate hates dislike dislikes avoid celiac coeliac lactose intolerant cannot can\'t can dont don\'t doesnt doesn\'t ' +
    'nut nuts peanut peanuts dairy milk egg eggs soy wheat gluten sesame fish shellfish one another someone person').split(' '),
);

const ALLERGY_VERB =
  /\b(?:(?:is|am|are|'s|'m)\s+)?(?:(?:severely|very|super|really|deathly)\s+)?(?:allergic\s+to|(?:has|have)\s+(?:an?\s+)?allerg(?:y|ies)\s+to|allerg(?:y|ies)\s+to|can'?t\s+(?:eat|have)|cannot\s+(?:eat|have)|can\s+not\s+(?:eat|have)|(?:is\s+|are\s+)?intolerant\s+(?:to|of)|(?:is\s+|are\s+)?anaphylactic\s+(?:to|with))\s+/i;
const DISLIKE_VERB =
  /\b(?:hates?|dislikes?|(?:do|does)(?:n'?t|\s+not)\s+(?:like|eat|want)|dont\s+(?:like|eat)|doesnt\s+(?:like|eat)|won'?t\s+eat|not\s+a\s+fan\s+of|avoids?|no)\s+/i;
const ALLERGY_SUFFIX = /\b(?:has\s+|have\s+)?(?:an?\s+)?(?:severe\s+|bad\s+)?([a-z][a-z ]{1,30}?)\s+(?:allerg(?:y|ies)|intoleran(?:t|ce))\b/i;
const CELIAC = /\bc(?:o)?eliac\b/i;

function splitItems(s: string): string[] {
  return s
    .replace(/[.!?;:]+\s*$/, '')
    .split(/\s*(?:,|\bor\b|\band\b|\bnor\b|\/|&|\+)\s*/i)
    .map((x) =>
      x
        .replace(/^(?:no|any|the|a|an|eating|anything\s+with|foods?\s+with|stuff\s+with|raw|real|more)\s+/i, '')
        .replace(/\s+(?:please|pls|thanks|thank you|at all|either|too|ever|anymore)$/i, '')
        .replace(/[^\p{L}\p{N}' -]/gu, '')
        .trim()
        .toLowerCase(),
    )
    .filter((x) => x && !['nothing', 'none', 'stuff', 'food'].includes(x));
}

function leadingName(clause: string): { who?: string; rest: string } {
  const m = clause.match(/^\s*(?:for\s+)?(?:(?:my|our)\s+(?:son|daughter|kid|wife|husband|partner|friend|mom|dad|mum|guest|boy|girl|brother|sister)\s+)?([A-Z][\p{L}'-]{1,20}?)(?:'s)?(?=\s|:|,)[:,]?\s*/u);
  if (!m || NOT_NAMES.has(m[1].toLowerCase())) return { rest: clause.trim() };
  return { who: m[1], rest: clause.slice(m[0].length).trim() };
}

/** Parses notes such as "Sam no nuts", "Priya can't eat dairy", "no cilantro" or "we hate mushrooms". */
export function parseNote(note: string): { allergies: DietEntry[]; dislikes: DietEntry[] } {
  const allergies: DietEntry[] = [];
  const dislikes: DietEntry[] = [];
  const clauses = note
    .replace(/[’`]/g, "'")
    .split(/[.;!?\n]+|,\s*(?=[A-Z][\p{L}'-]+\s)|\s+(?:and|but|while)\s+(?=[A-Z][\p{L}'-]+(?:'s)?\s)/u)
    .filter((c) => c.trim());
  const handle = (who: string | undefined, rest: string): void => {
    const push = (list: DietEntry[], items: string[]) => {
      for (const i of items) {
        const e = makeEntry(i, who);
        if (e) list.push(e);
      }
    };
    const a = rest.match(ALLERGY_VERB);
    const d = rest.match(DISLIKE_VERB);
    // "avoids dairy and is allergic to peanuts": handle each verb's part on its own.
    const later = a && d ? Math.max(a.index!, d.index!) : 0;
    if (later > 0) {
      handle(who, rest.slice(0, later).replace(/[\s,]+(?:and|but|while|or|though)?[\s,]*$/i, ''));
      handle(who, rest.slice(later));
      return;
    }
    if (a && (!d || a.index! <= d.index!)) {
      const after = rest.slice(a.index! + a[0].length);
      // "allergic to eggs and is allergic to milk": each allergy verb starts its own list.
      const again = after.match(ALLERGY_VERB);
      if (again && again.index! > 0) {
        push(allergies, splitItems(after.slice(0, again.index!).replace(/[\s,]+(?:and|but|while|or|though)?[\s,]*$/i, '')));
        handle(who, after.slice(again.index!));
        return;
      }
      push(allergies, splitItems(after));
      return;
    }
    const suffix = rest.match(ALLERGY_SUFFIX);
    if (suffix) {
      push(allergies, splitItems(suffix[1].replace(/^(?:(?:i|we|you|he|she|they|one|another|someone|person|is|am|are|has|have|had|got|a|an|severe|bad)\s+)+/i, '')));
      return;
    }
    if (CELIAC.test(rest)) {
      push(allergies, ['gluten']);
      return;
    }
    if (d) {
      const items = splitItems(rest.slice(d.index! + d[0].length));
      // "no nuts" for a top allergen is saved as an allergy to be safe.
      const isNo = /^no\s/i.test(d[0]);
      push(allergies, items.filter((i) => isNo && TOP_ALLERGENS.has(i)));
      push(dislikes, items.filter((i) => !(isNo && TOP_ALLERGENS.has(i))));
    }
  };
  for (const clause of clauses) {
    const { who, rest } = leadingName(clause);
    handle(who, rest);
  }
  return { allergies: dedupe(allergies), dislikes: dedupe(dislikes) };
}

// ---------- say ----------

function byWho(entries: DietEntry[], fmt: (items: string) => string): string[] {
  const groups = new Map<string, string[]>();
  for (const e of entries) groups.set(e.who ?? '', [...(groups.get(e.who ?? '') ?? []), e.item]);
  return [...groups].map(([who, items]) => (who ? `${who}: ` : '') + fmt(items.join(', ')));
}

const limit = (s: string, n = 300) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…');

export function sayRecord(r: PantryRecord): string {
  if (!r.allergies.length && !r.dislikes.length) return "I don't have any allergies or dislikes saved for you yet.";
  const parts = [...byWho(r.allergies, (i) => `allergic to ${i}`), ...byWho(r.dislikes, (i) => `no ${i}`)];
  return limit(`Here's what I have: ${parts.join('; ')}.`);
}

export function saySet(change: Change, mode: Mode, dropped: number): string {
  const entries = [...change.allergies, ...change.dislikes];
  if (mode === 'remove') return limit(`Done, I took off ${[...new Set(entries.map((e) => e.item))].join(', ')}.`);
  if (!entries.length) return "Got it, I've cleared that list.";
  const merged = dedupe(entries);
  const full = dropped ? ' My list is full, so a few were not saved.' : '';
  return limit(`Got it, ${byWho(merged, (i) => `no ${i}`).join('; ')}. I'll keep that in mind for every dinner idea.${full}`);
}
