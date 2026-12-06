import type { ActiveNetDetail } from './activenet.js';

const GENERIC_WORDS = new Set([
  'kitchen', 'room', 'rooms', 'multipurpose', 'multi', 'purpose', 'multi-purpose', 'gym', 'gymnasium', 'hall',
  'studio', 'lounge', 'main', 'floor', 'level', 'upper', 'lower', 'and', 'the', 'of', 'a', 'area', 'space',
  'community', 'centre', 'center', 'recreation', 'rec', 'complex', 'building', 'arts', 'program', 'teaching',
]);

const CENTRE_SUFFIX = /\s+(community|recreation|rec|cultural|seniors'?|aquatic|sports)?\s*(centre|center|complex|hall|house|fieldhouse)\b.*$/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * In-memory list of venue names and addresses learnt from ActiveNet at runtime.
 * Never written to disk, logs, prompts or API responses.
 */
export class VenueBlocklist {
  #phrases = new Set<string>();
  #acronyms = new Set<string>();
  #pattern: RegExp | null = null;

  get size(): number {
    return this.#phrases.size + this.#acronyms.size;
  }

  addPhrase(raw: unknown): void {
    if (typeof raw !== 'string') return;
    const p = norm(raw);
    if (p.length < 4) return;
    this.#phrases.add(p.toLowerCase());
    this.#pattern = null;
  }

  addFromDetail(detail: Pick<ActiveNetDetail, 'centers' | 'facilities'>): void {
    for (const c of detail.centers) {
      const name = typeof c.name === 'string' ? norm(c.name) : '';
      if (name) {
        this.addPhrase(name);
        for (const m of name.matchAll(/\(([A-Z0-9]{2,6})\)/g)) this.#acronyms.add(m[1]);
        const core = norm(name.replace(/\([^)]*\)/g, '').replace(CENTRE_SUFFIX, ''));
        if (core && core.toLowerCase() !== name.toLowerCase() && !this.#isGeneric(core)) this.addPhrase(core);
      }
      this.addPhrase(c.address1);
      this.addPhrase(c.address2);
      this.addPhrase(c.zip_code);
    }
    for (const f of detail.facilities) {
      if (typeof f.name === 'string' && !this.#isGeneric(f.name)) this.addPhrase(f.name);
      this.addPhrase(f.address1);
      this.addPhrase(f.address2);
      this.addPhrase(f.zip_code);
    }
    this.#pattern = null;
  }

  matches(text: string): boolean {
    if (this.size === 0) return false;
    if (!this.#pattern) {
      const parts = [...this.#phrases].sort((a, b) => b.length - a.length).map((p) => escape(p).replace(/ /g, '\\s+'));
      this.#pattern = parts.length ? new RegExp(`(?<![\\w])(?:${parts.join('|')})(?![\\w])`, 'i') : null;
    }
    if (this.#pattern?.test(text)) return true;
    for (const a of this.#acronyms) if (new RegExp(`\\b${escape(a)}\\b`).test(text)) return true;
    return false;
  }

  #isGeneric(name: string): boolean {
    const tokens = name.toLowerCase().split(/[\s/,&()-]+/).filter(Boolean);
    return tokens.every((t) => GENERIC_WORDS.has(t) || /^\d+[a-z]?$/.test(t) || this.#acronyms.has(t.toUpperCase()));
  }
}
