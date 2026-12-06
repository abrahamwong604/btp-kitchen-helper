import { fetchDetail, seatsWordFromStatus, type FetchLike, type SeatsWord } from './activenet.js';
import type { Db } from './db.js';
import type { ClassRecord } from './knowledge.js';
import type { VenueBlocklist } from './venues.js';

export const CACHE_TTL_MS = 10 * 60 * 1000;
export const CHECK_PAGE_NOTE = "I'll double check the spots on the sign-up page.";

export type ClassOut = {
  id: number;
  name: string;
  date: string;
  weekday: string;
  time: string;
  audience: string;
  price_text: string;
  price_note?: string;
  register_url: string;
  seats_word: SeatsWord;
};

export type ClassFilters = { from?: string; to?: string; topic?: string; audience?: string };

export function todayInVancouver(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(now);
}

function splitPrice(price: string): { price_text: string; price_note?: string } {
  const m = price.match(/^(.*?)\s*\((.*)\)\s*$/);
  return m ? { price_text: m[1].trim(), price_note: m[2].trim() } : { price_text: price.trim() };
}

const KID_WORDS = /\b(kid|kids|child|children|teen|teens|youth|family|families)\b/i;

function matchesAudience(classAudience: string, wanted: string): boolean {
  const a = classAudience.toLowerCase();
  const w = wanted.toLowerCase().trim();
  if (/adult/.test(w)) return a.includes('adult');
  if (KID_WORDS.test(w)) return !a.startsWith('adults');
  return a.includes(w);
}

/** Number of topic words found in the class name. */
function topicScore(name: string, topic: string): number {
  const n = name.toLowerCase();
  const words = topic.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  return words.filter((w) => n.includes(w.replace(/s$/, ''))).length;
}

export class ClassService {
  constructor(
    private readonly opts: {
      classes: ClassRecord[];
      db: Db;
      venues: VenueBlocklist;
      fetchImpl: FetchLike;
      live: boolean;
      now?: () => number;
    },
  ) {}

  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }

  /** Fetches every class once: fills the seats cache and the in-memory venue blocklist. */
  async warm(concurrency = 4): Promise<{ ok: number; failed: number }> {
    let ok = 0;
    let failed = 0;
    const queue = [...this.opts.classes];
    const worker = async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        (await this.refresh(c)) === 'check the page' ? failed++ : ok++;
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    return { ok, failed };
  }

  private async refresh(c: ClassRecord): Promise<SeatsWord> {
    if (!this.opts.live) return 'check the page';
    try {
      const detail = await fetchDetail(c.register_url, this.opts.fetchImpl);
      this.opts.venues.addFromDetail(detail);
      const seats_word = seatsWordFromStatus(detail.space_status);
      if (seats_word !== 'check the page') {
        this.opts.db.putSeats({
          id: c.id, name: c.name, date: c.date, time: c.time, audience: c.audience,
          price_text: splitPrice(c.price).price_text, register_url: c.register_url,
          seats_word, fetched_at: this.now(),
        });
      }
      return seats_word;
    } catch {
      return 'check the page';
    }
  }

  private async seatsFor(c: ClassRecord): Promise<SeatsWord> {
    const cached = this.opts.db.getSeats(c.id);
    if (cached && this.now() - cached.fetched_at < CACHE_TTL_MS) return cached.seats_word;
    return this.refresh(c);
  }

  async list(filters: ClassFilters): Promise<{ classes: ClassOut[]; note?: string }> {
    const from = filters.from ?? todayInVancouver(new Date(this.now()));
    let picked = this.opts.classes.filter(
      (c) =>
        c.date >= from &&
        (!filters.to || c.date <= filters.to) &&
        (!filters.audience || matchesAudience(c.audience, filters.audience)),
    );
    if (filters.topic) {
      // Keep only the best matches, so "japanese sando" does not also return other Japanese classes.
      const topic = filters.topic;
      const best = Math.max(0, ...picked.map((c) => topicScore(c.name, topic)));
      picked = best > 0 ? picked.filter((c) => topicScore(c.name, topic) === best) : [];
    }
    const classes = await Promise.all(
      picked.map(async (c): Promise<ClassOut> => ({
        id: c.id,
        name: c.name,
        date: c.date,
        weekday: c.weekday,
        time: c.time,
        audience: c.audience,
        ...splitPrice(c.price),
        register_url: c.register_url,
        seats_word: await this.seatsFor(c),
      })),
    );
    return classes.some((c) => c.seats_word === 'check the page') ? { classes, note: CHECK_PAGE_NOTE } : { classes };
  }
}
