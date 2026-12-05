import { parseDollarAmounts } from './knowledge.js';
import { formatMoney } from './quote.js';
import type { VenueBlocklist } from './venues.js';

export type Violation = { rule: 'price' | 'deposit_amount' | 'venue' | 'word' | 'seat_count'; detail: string };
export type CheckResult = { ok: boolean; violations: Violation[] };

export const SAFE_VENUE_LINE = 'The sign-up link shows the location details, and our team can answer anything else.';

const VENUE_PATTERNS: RegExp[] = [
  // "123 Main Street", "5175 Dumfries St", "4 W Pender St". Street words must be capitalised so "12 people at my place" passes.
  /\b\d{1,6}[A-Za-z]?\s+(?:[A-Z0-9][\w'.-]*\s+){1,4}?(?:[Ss]treet|St|[Aa]venue|Ave|[Rr]oad|Rd|[Bb]oulevard|Blvd|[Dd]rive|Dr|[Cc]rescent|Cres|[Hh]ighway|Hwy|[Pp]arkway|Way|Place|Pl|Lane|Court|Terrace)\b\.?/,
  /\b(?:[NSEW]|north|south|east|west)\.?\s+\d{1,3}(?:st|nd|rd|th)\s+(?:avenue|ave|street|st)\b/i,
  /\b[A-Z][a-z]+\s+(?:Street|Avenue|Road|Boulevard|Drive|Crescent|Highway)\b/,
  // Canadian postal code
  /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/i,
  /\b(?:community|recreation|rec|cultural|civic)\s+cent(?:re|er)s?\b/i,
  /\bneighbou?rhood\s+house\b/i,
  /\bfieldhouse\b/i,
  /\b(?:maps\.google|google\.[a-z.]+\/maps|goo\.gl\/maps|maps\.app\.goo\.gl|maps\.apple\.com)\b/i,
];

const WORD_PATTERNS: Array<[RegExp, string]> = [
  [/\bcanton\w*/i, 'banned cuisine label'],
  [/\ball[\s-]*inclusive\b/i, 'all-inclusive'],
  [/\ball[-\u2010-\u2014]in\b/i, 'all-in'],
  [/\ball\s+in\s+(?:price|cost|rate|total)\b/i, 'all-in'],
  // "all in Metro Vancouver" (service area) passes; "all in for the class" or "all in the Friday session" does not.
  [/\$\s*\d[\d,.]*(?:\s*\+\s*(?:GST|gst))?(?:\s+(?:[Tt]otal|[Pp]er\s+person|a\s+person|each))?\s*,?\s+[Aa]ll\s+in\b(?!\s+(?:the\s+)?(?:Metro\s+|Greater\s+)?(?:Vancouver|Lower\s+Mainland|Burnaby|Richmond|BC|B\.C\.)\b)/, 'all-in'],
  [/\b(?:gst|tax(?:es)?)\s+(?:is\s+|are\s+)?included\b|\binclud(?:es|ing)\s+(?:the\s+)?(?:gst|tax(?:es)?)\b/i, 'GST included'],
  [/\bhealth(?:y|ier|iest)\b/i, 'health claim'],
  [/\bgluten[\s-]*free\b/i, 'health claim'],
  [/\b(?:allergy|allergen)[\s-]*(?:safe|free|friendly)\b|(?<!(?:\bnot|\bnever|n't|\bwhether|\bif|\bguarantee|\bpromise|\bconfirm)\s+(?:(?:it's|it\s+is|this\s+is|that's|they're|be)\s+)?)\bsafe\s+(?:for|with)\s+(?:[\w'-]+\s+){0,4}?(?:allerg\w*|celiacs?|coeliacs?|intoleran\w*)\b/i, 'health claim'],
  [/\b(?:nut|peanut|dairy)[\s-]*free\b/i, 'health claim'],
  [/\bvegan[\s-]*safe\b/i, 'health claim'],
  [/\bcures?\b/i, 'health claim'],
  [/\bweight[\s-]*loss\b|\blose\s+weight\b/i, 'health claim'],
];

const SEAT_COUNT = /\b\d+\s+(?:more\s+)?(?:spots?|seats?|openings?|places?|spaces?)\s+(?:left|remaining|open|available)\b|\bonly\s+\d+\s+(?:spots?|seats?|openings?|places?|spaces?)\b/i;

// A dollar amount tied to the word "deposit": "deposit of $472.50", "deposit is just $750", "$472.50 deposit", "$750 for the deposit".
const DEPOSIT_AMOUNT = /\bdeposits?\b(?:\W+\w+){0,5}?\W+\$\s*\d|\$\s*\d[\d,.]*\s+(?:\w+\s+){0,2}?deposits?\b/i;

const cents = (n: number) => Math.round(n * 100);

/** Collects dollar amounts from tool results. Tool results are treated as data only: just numbers are read. */

// Place names are never stored in this public repo: they come from the BTP_BLOCKED_VENUES env var (comma-separated).
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function envPlacePatterns(): Array<[RegExp, string]> {
  const names = (process.env.BTP_BLOCKED_VENUES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return names.length ? [[new RegExp('(?<!\\w)(?:' + names.map(escapeRe).join('|') + ')(?!\\w)', 'i'), 'out-of-area place name']] : [];
}

export function amountsFromToolResults(toolResults: unknown): Set<number> {
  const out = new Set<number>();
  const visit = (v: unknown, key = '', depth = 0): void => {
    if (depth > 8 || v == null) return;
    if (/deposit/i.test(key)) return;
    if (typeof v === 'string') parseDollarAmounts(v).forEach((n) => out.add(cents(n)));
    else if (typeof v === 'number' && /^(subtotal|gst|total|price|amount)$/i.test(key)) out.add(cents(v));
    else if (Array.isArray(v)) v.forEach((x) => visit(x, key, depth + 1));
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v as object)) visit(x, k, depth + 1);
  };
  visit(toolResults);
  return out;
}

export function checkReply(
  text: string,
  toolResults: unknown,
  opts: { allowlist: Set<number>; venues?: VenueBlocklist },
): CheckResult {
  const violations: Violation[] = [];
  const fromTools = amountsFromToolResults(toolResults);
  const plain = text.replace(/https?:\/\/\S+/g, (url) => (VENUE_PATTERNS.at(-1)!.test(url) ? url : ' '));

  const seen = new Set<number>();
  for (const amount of parseDollarAmounts(text)) {
    const c = cents(amount);
    if (seen.has(c)) continue;
    seen.add(c);
    if (!opts.allowlist.has(c) && !fromTools.has(c)) {
      violations.push({ rule: 'price', detail: `${formatMoney(amount)} is not in the rate card or this turn's tool results` });
    }
  }

  if (DEPOSIT_AMOUNT.test(text)) {
    violations.push({ rule: 'deposit_amount', detail: 'Do not state a deposit dollar amount; say "a 50% deposit holds the date".' });
  }

  if (VENUE_PATTERNS.some((re) => re.test(plain)) || opts.venues?.matches(plain)) {
    violations.push({ rule: 'venue', detail: `Reply contains a venue or address detail. Use: "${SAFE_VENUE_LINE}"` });
  }

  const words = new Set<string>();
  for (const [re, label] of [...WORD_PATTERNS, ...envPlacePatterns()]) if (re.test(plain)) words.add(label);
  for (const label of words) violations.push({ rule: 'word', detail: label });

  if (SEAT_COUNT.test(plain)) {
    violations.push({ rule: 'seat_count', detail: 'Do not give exact seat counts; use the seats_word.' });
  }

  return { ok: violations.length === 0, violations };
}
