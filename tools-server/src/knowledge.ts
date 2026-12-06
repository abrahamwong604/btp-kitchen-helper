import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const KNOWLEDGE_DIR =
  process.env.KNOWLEDGE_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../knowledge');

export type ClassRecord = {
  id: number;
  name: string;
  date: string;
  weekday: string;
  time: string;
  audience: string;
  price: string;
  register_url: string;
};

export function readKnowledge(file: string): string {
  return readFileSync(path.join(KNOWLEDGE_DIR, file), 'utf8');
}

export function loadClasses(): ClassRecord[] {
  const raw = JSON.parse(readKnowledge('classes.json')) as { classes: ClassRecord[] };
  return raw.classes.map(({ id, name, date, weekday, time, audience, price, register_url }) => ({
    id, name, date, weekday, time, audience, price, register_url,
  }));
}

/** Dollar amounts that may appear in a reply without a tool result. School and PAC prices are deliberately absent. */
export const BASE_PRICE_ALLOWLIST = [750, 75, 73, 78, 68, 125, 45];

export function parseDollarAmounts(text: string): number[] {
  return [...text.matchAll(/\$\s*(\d[\d,]*(?:\.\d+)?)/g)].map((m) => Number(m[1].replaceAll(',', '')));
}

export function quoteTableAmounts(): number[] {
  const out: number[] = [];
  for (const line of readKnowledge('quote_table.md').split('\n')) {
    if (/^\|\s*\d+\s*\|/.test(line)) out.push(...parseDollarAmounts(line));
  }
  return out;
}

export function buildPriceAllowlist(): Set<number> {
  return new Set([...BASE_PRICE_ALLOWLIST, ...quoteTableAmounts()].map((n) => Math.round(n * 100)));
}
