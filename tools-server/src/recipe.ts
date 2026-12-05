import { promises as dns } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import type { DietEntry, PantryRecord } from './pantry.js';

export const MAX_INGREDIENTS = 60;
export const MAX_STEPS = 25;
export const MAX_STEP_CHARS = 280;
const MAX_TITLE_CHARS = 120;
const MAX_INGREDIENT_CHARS = 200;
const MAX_SAY_CHARS = 320;

export type Ingredient = { raw: string; quantity?: number; unit?: string; name: string };
export type ExtractedRecipe = {
  source: 'json-ld' | 'text';
  title: string;
  original_servings: number | null;
  ingredients: string[];
  steps: string[];
  total_time_minutes?: number;
};
export type Conflict = { ingredient: string; because: string; kind: 'allergy' | 'dislike'; who?: string };
export type RecipeError = 'fetch_failed' | 'blocked_url' | 'no_recipe_found' | 'timeout';

export const truncate = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…');

// ---------- HTML helpers ----------

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°',
  ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é', egrave: 'è', times: '×', frasl: '/',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const clean = (s: string) => decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// ---------- quantities ----------

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const UF = Object.keys(UNICODE_FRACTIONS).join('');
const NUM = `(?:\\d+(?:\\s+|-)\\d+\\/\\d+|\\d+\\/\\d+|\\d+\\s*[${UF}]|[${UF}]|\\d+(?:\\.\\d+)?|\\.\\d+)`;
const MIXED_UNICODE = new RegExp(`^(\\d+)\\s*([${UF}])$`);
const LEADING_QTY = new RegExp(`^(${NUM})(?:\\s*(?:-|–|to)\\s*(${NUM}))?(?![\\d/])\\s*`);

/** Parses "1 1/2", "1-1/2", "1/2", "½", "1½", "1.5" into a number. */
export function parseNumber(s: string): number | undefined {
  const t = s.replace(/\u2044/g, '/').trim();
  let m = t.match(MIXED_UNICODE);
  if (m) return Number(m[1]) + UNICODE_FRACTIONS[m[2]];
  if (UNICODE_FRACTIONS[t] !== undefined) return UNICODE_FRACTIONS[t];
  m = t.match(/^(\d+)(?:\s+|-)(\d+)\/(\d+)$/);
  if (m) return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : undefined;
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : undefined;
  return /^\d*\.?\d+$/.test(t) ? Number(t) : undefined;
}

const FRACTIONS: Array<[number, string]> = [[0, ''], [1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4'], [1, '']];
const METRIC = new Set(['g', 'gram', 'grams', 'kg', 'kilogram', 'kilograms', 'mg', 'ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters', 'l', 'litre', 'litres', 'liter', 'liters', 'cl', 'dl']);

/** Kitchen-friendly number: 1.5 -> "1 1/2", 0.333 -> "1/3", 337.5 g -> "338". */
export function formatQuantity(n: number, unit?: string): string {
  if (!(n > 0)) return '0';
  if (unit && METRIC.has(unit.toLowerCase())) {
    if (n >= 10) return String(Math.round(n));
    return String(Math.round(n * 10) / 10);
  }
  if (n >= 20) return String(Math.round(n));
  let whole = Math.floor(n);
  const frac = n - whole;
  let best = FRACTIONS[0];
  for (const f of FRACTIONS) if (Math.abs(frac - f[0]) < Math.abs(frac - best[0])) best = f;
  if (best[0] === 1) whole += 1;
  if (whole === 0 && !best[1]) return '1/8';
  return [whole ? String(whole) : '', best[1]].filter(Boolean).join(' ');
}

const UNITS = [
  'cups?', 'c', 'tablespoons?', 'tbsps?', 'tbs', 'teaspoons?', 'tsps?', 'kilograms?', 'kg', 'grams?', 'g', 'milligrams?', 'mg',
  'millilit(?:re|er)s?', 'ml', 'lit(?:re|er)s?', 'l', 'cl', 'dl', 'ounces?', 'oz', 'pounds?', 'lbs?', 'pinch(?:es)?', 'dash(?:es)?',
  'cloves?', 'cans?', 'tins?', 'jars?', 'packages?', 'pkgs?', 'packets?', 'slices?', 'sticks?', 'bunch(?:es)?', 'sprigs?', 'quarts?', 'qt',
  'pints?', 'pt', 'handfuls?', 'heads?', 'stalks?', 'fl\\.? ?oz', 'drops?',
];
const UNIT_RE = new RegExp(`^(${UNITS.join('|')})\\.?(?![a-z])\\s*`, 'i');

export function parseIngredient(line: string): Ingredient {
  const raw = truncate(line.replace(/\s+/g, ' ').trim(), MAX_INGREDIENT_CHARS);
  const out: Ingredient = { raw, name: raw };
  let rest = raw.replace(/\u2044/g, '/');
  const q = rest.match(LEADING_QTY);
  if (q) {
    const n = parseNumber(q[1]);
    if (n !== undefined) {
      out.quantity = round2(n);
      rest = rest.slice(q[0].length);
      const size = rest.match(/^\([^)]*\)\s*/)?.[0] ?? '';
      const u = rest.slice(size.length).match(UNIT_RE) ?? rest.match(UNIT_RE);
      if (u) {
        out.unit = u[1].toLowerCase();
        rest = rest.startsWith(u[0]) ? rest.slice(u[0].length) : rest.slice(size.length + u[0].length);
      }
    }
  }
  if (out.unit && WEIGHT_UNIT.test(out.unit)) rest = rest.replace(CONTAINER, '');
  out.name = ingredientName(rest) || raw;
  return out;
}

const WEIGHT_UNIT = /^(?:g|grams?|kg|kilograms?|oz|ounces?|lbs?|pounds?|ml|millilit(?:er|re)s?|l|lit(?:er|re)s?)$/i;
/** "90g pack prosciutto" is prosciutto. */
const CONTAINER = /^\s*(?:packs?|packets?|balls?|tins?|cans?|jars?|bunch(?:es)?|bags?|boxes|box|tubs?|cartons?|bottles?|blocks?)\s+(?:of\s+)?/i;
/** The name ends at the first of these: "olive oil plus extra for the dish", "passata or tomato sauce". */
const NAME_END = /\s+plus\s|\s+or\s|\s+\(|,|\s+for\s+the\s/i;

function ingredientName(rest: string): string {
  const t = rest.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const end = t.search(NAME_END);
  const s = (end > 0 ? t.slice(0, end) : t)
    .replace(/^\s*of\s+/i, '')
    .split(/,|;|\s+-\s+/)[0]
    .replace(/\s+(?:to taste|as needed|for serving|for garnish)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return truncate(s, 80);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Rewrites the leading quantity of an ingredient line (and a range such as 2-3) multiplied by factor. */
export function scaleIngredient(ing: Ingredient, factor: number): Ingredient {
  if (ing.quantity === undefined || factor === 1) return ing;
  const line = ing.raw.replace(/\u2044/g, '/');
  const q = line.match(LEADING_QTY);
  if (!q) return ing;
  const a = parseNumber(q[1]);
  if (a === undefined) return ing;
  const b = q[2] ? parseNumber(q[2]) : undefined;
  const amount = formatQuantity(a * factor, ing.unit) + (b !== undefined ? '-' + formatQuantity(b * factor, ing.unit) : '');
  const rest = line.slice(q[0].length);
  const raw = truncate(`${amount}${/\s$/.test(q[0]) ? ' ' : ''}${rest}`.trim(), MAX_INGREDIENT_CHARS);
  return { ...ing, raw, quantity: round2(a * factor) };
}

/** Durations such as PT1H15M, PT90M, P0DT1H30M0S, P1D into minutes. */
export function parseDurationMinutes(v: unknown): number | undefined {
  if (typeof v !== 'string') return undefined;
  const m = v.trim().match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m || !(m[1] || m[2] || m[3] || m[4])) return undefined;
  const mins = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60;
  return mins > 0 ? Math.round(mins) : undefined;
}

/** recipeYield as 4, "4", "Serves 4-6", "12 cookies" or ["4", "4 servings"]. */
export function parseYield(v: unknown): number | null {
  const list = Array.isArray(v) ? v : [v];
  for (const y of list) {
    if (typeof y === 'number' && y > 0 && Number.isFinite(y)) return Math.round(y);
    if (typeof y === 'string') {
      const m = y.match(/\d+/);
      if (m && Number(m[0]) > 0) return Number(m[0]);
    }
  }
  return null;
}

// ---------- JSON-LD ----------

const typesOf = (node: Record<string, unknown>) =>
  (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).filter((t): t is string => typeof t === 'string').map((t) => t.replace(/^.*[/:#]/, '').toLowerCase());

function findRecipeNode(node: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 6 || !node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipeNode(n, depth + 1);
      if (r) return r;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  if (typesOf(obj).includes('recipe')) return obj;
  for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'about']) {
    const r = findRecipeNode(obj[key], depth + 1);
    if (r) return r;
  }
  return null;
}

function parseJsonLd(text: string): unknown {
  const t = text.replace(/^\s*(?:<!--|<!\[CDATA\[)/, '').replace(/(?:-->|\]\]>)\s*$/, '').trim();
  try {
    return JSON.parse(t);
  } catch {
    try {
      return JSON.parse(t.replace(/[\u0000-\u001f]+/g, ' '));
    } catch {
      return null;
    }
  }
}

function flattenSteps(node: unknown, out: string[], depth = 0): void {
  if (depth > 6 || out.length >= MAX_STEPS * 4 || node == null) return;
  if (typeof node === 'string') {
    const parts = /<li\b/i.test(node) ? node.split(/<li\b[^>]*>/i) : /<(?:p|br)\b/i.test(node) ? node.split(/<(?:p|br)\b[^>]*>/i) : node.split(/\n+/);
    for (const p of parts) addStep(out, p);
  } else if (Array.isArray(node)) {
    for (const n of node) flattenSteps(n, out, depth + 1);
  } else if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const types = typesOf(obj);
    if (typeof obj.text === 'string' && !types.includes('howtosection')) addStep(out, obj.text);
    else if (obj.itemListElement) flattenSteps(obj.itemListElement, out, depth + 1);
    else if (typeof obj.name === 'string') addStep(out, obj.name);
  }
}

function addStep(out: string[], s: string): void {
  const t = clean(s).replace(/^(?:step\s*)?\d+\s*[.):-]\s*/i, '').trim();
  if (t) out.push(truncate(t, MAX_STEP_CHARS));
}

function stringList(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n+/) : [];
  return list.filter((x): x is string => typeof x === 'string').map(clean).filter(Boolean);
}

export function extractJsonLdRecipe(html: string): ExtractedRecipe | null {
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of html.matchAll(re)) {
    const node = findRecipeNode(parseJsonLd(m[1]));
    if (!node) continue;
    const ingredients = stringList(node.recipeIngredient ?? node.ingredients);
    const steps: string[] = [];
    flattenSteps(node.recipeInstructions, steps);
    if (!ingredients.length && !steps.length) continue;
    const total = parseDurationMinutes(node.totalTime);
    const prep = parseDurationMinutes(node.prepTime);
    const cook = parseDurationMinutes(node.cookTime);
    const name = typeof node.name === 'string' ? node.name : typeof node.headline === 'string' ? node.headline : '';
    return {
      source: 'json-ld',
      title: truncate(clean(name) || 'Recipe', MAX_TITLE_CHARS),
      original_servings: parseYield(node.recipeYield ?? node.yield),
      ingredients,
      steps,
      total_time_minutes: total ?? (prep || cook ? (prep ?? 0) + (cook ?? 0) : undefined),
    };
  }
  return null;
}

// ---------- plain-text fallback ----------

const HEADING = '\u0001';
const ING_HEAD = /^(?:the\s+)?ingredients?\b[^a-z]{0,3}(?:.{0,25})$/i;
const STEP_HEAD = /^(?:instructions|directions|method|preparation|steps|how to make it)\b[^a-z]{0,3}(?:.{0,25})$/i;
const STOP_HEAD = /^(?:notes?|recipe notes|nutrition|tips|video|comments?|reviews?|related|you may also like|share|equipment|storage)\b/i;
const SUB_HEAD = /^(?:step\s*\d+|for the\b|to (?:make|serve|finish)\b|part\s*\d+)/i;
const BULLET = /^(?:[•*·▢□–-]|\d+[.)](?!\d))\s*/;

function htmlToLines(html: string): string[] {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<h[1-6]\b[^>]*>/gi, `\n${HEADING}`)
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>|<\/(?:p|div|h[1-6]|li|ul|ol|tr|section|article|header|footer|dt|dd)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  return decodeEntities(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((l) => l && l !== HEADING);
}

const isHeading = (l: string) => l.startsWith(HEADING);
const bare = (l: string) => l.replace(HEADING, '').trim();

function section(lines: string[], start: number, end: (l: string, collected: number) => boolean, max: number): string[] {
  const body: string[] = [];
  for (let i = start; i < lines.length && body.length < max * 3; i++) {
    if (end(lines[i], body.length)) break;
    body.push(lines[i]);
  }
  const bullets = body.filter((l) => l.startsWith('• '));
  const picked = (bullets.length ? bullets : body.filter((l) => !isHeading(l) && !/:$/.test(l)))
    .map((l) => clean(bare(l).replace(BULLET, '')))
    .filter((l) => l && l.length <= 600);
  return picked;
}

export function extractTextRecipe(html: string): ExtractedRecipe | null {
  const titleMatch = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) ?? html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const lines = htmlToLines(html);
  const ingAt = lines.findIndex((l) => ING_HEAD.test(bare(l)));
  if (ingAt < 0) return null;
  const stepAt = lines.findIndex((l, i) => i > ingAt && STEP_HEAD.test(bare(l)));
  if (stepAt < 0) return null;
  const ingredients = section(lines, ingAt + 1, (l) => STEP_HEAD.test(bare(l)) || STOP_HEAD.test(bare(l)), MAX_INGREDIENTS);
  const stepLines = section(
    lines,
    stepAt + 1,
    (l, n) => STOP_HEAD.test(bare(l)) || (isHeading(l) && n > 0 && !SUB_HEAD.test(bare(l))),
    MAX_STEPS,
  );
  const steps: string[] = [];
  for (const s of stepLines) addStep(steps, s);
  if (!ingredients.length || !steps.length) return null;
  const plain = lines.map(bare).join('\n');
  const serves = plain.match(/\b(?:serves|servings|yield|yields|makes)\s*:?\s*(\d{1,3})\b/i);
  const firstLine = lines.slice(0, ingAt).map(bare).find((l) => l.length > 2 && l.length <= MAX_TITLE_CHARS);
  const title = titleMatch ? clean(titleMatch[1]).split(/\s+[|–—]\s+/)[0] : firstLine ?? '';
  return {
    source: 'text',
    title: truncate(title || 'Recipe', MAX_TITLE_CHARS),
    original_servings: serves ? Number(serves[1]) || null : null,
    ingredients,
    steps,
  };
}

export function extractRecipe(html: string): ExtractedRecipe | null {
  const ld = extractJsonLdRecipe(html);
  // JSON-LD without ingredients would hide the visible list from the allergy check.
  if (ld?.ingredients.length) return ld;
  return extractTextRecipe(html) ?? ld;
}

// ---------- words ----------

export function singular(w: string): string {
  if (w.length <= 3 || /(?:ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (/(?:ches|shes|xes|sses|oes)$/.test(w)) return w.slice(0, -2);
  return w.endsWith('s') ? w.slice(0, -1) : w;
}

export const tokens = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, ' ').trim().split(' ').filter(Boolean).map(singular);

const DESCRIPTORS = new Set(
  ('fresh freshly chopped finely roughly coarsely large small medium diced minced sliced thinly thickly grated shredded peeled crushed ground whole ' +
    'boneless skinless ripe raw cooked organic extra virgin packed softened melted room temperature unsalted salted toasted divided optional about ' +
    'approximately cubed halved quartered trimmed rinsed drained cut into piece plus more for serving garnish to taste of a an the good quality ' +
    'lightly beaten firmly heaping level dried frozen thawed baby jumbo').split(' ').map(singular),
);

const BASIC_WORDS = new Set('water salt black pepper peppercorn kosher sea table flaky ice boiling cold warm hot lukewarm tap and cracked ground fine coarse freshly to taste'.split(' ').map(singular));

export function isBasic(name: string): boolean {
  const t = tokens(name);
  return t.length > 0 && t.every((w) => BASIC_WORDS.has(w)) && t.some((w) => ['water', 'salt', 'pepper', 'peppercorn', 'ice'].includes(w));
}

const coreTokens = (s: string) => tokens(s).filter((w) => !DESCRIPTORS.has(w));

function containsSeq(hay: string[], needle: string[]): boolean {
  if (!needle.length || needle.length > hay.length) return false;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

// A word in front of the shared food makes it a different item ("coconut milk" is not "milk").
const OTHER_FOOD = new Set(
  ('coconut almond oat soy soya rice cashew peanut hazelnut macadamia goat sheep buttermilk condensed evaporated sweetened powdered icing ' +
    'brown sweet green spring red yellow white black sesame chili chilli hot smoked cream sour chicken beef pork vegetable veggie fish ' +
    'bone mushroom tomato apple lemon lime orange garlic onion cider wine balsamic corn potato sugar maple vanilla cocoa chocolate').split(' ').map(singular),
);

// Trailing count words: "garlic cloves" is garlic, "celery stalks" is celery.
const PIECE = new Set('clove sprig stalk head bunch slice wedge strip stick knob sheet'.split(' ').map(singular));
const dropPieces = (t: string[]) => {
  let n = t.length;
  while (n > 1 && PIECE.has(t[n - 1])) n--;
  return t.slice(0, n);
};

function sameFood(x: string[], y: string[]): boolean {
  const a = dropPieces(x);
  const b = dropPieces(y);
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short.length || !containsSeq(long.slice(long.length - short.length), short)) return false;
  return !long.slice(0, long.length - short.length).some((w) => OTHER_FOOD.has(w));
}

/** Splits ingredients into what the pantry covers and what is missing. Basics (water, salt, black pepper) are never missing. */
export function comparePantry(ingredients: Ingredient[], pantry: string[]): { have: string[]; missing: string[] } {
  const items = pantry.map(coreTokens).filter((t) => t.length);
  const have = new Map<string, string>();
  const missing = new Map<string, string>();
  for (const ing of ingredients) {
    const key = ing.name.toLowerCase();
    if (have.has(key) || missing.has(key)) continue;
    const options = ing.name.split(/\s+(?:or|and\/or)\s+|\//i).map(coreTokens).filter((t) => t.length);
    const found = isBasic(ing.name) || options.some((opt) => items.some((p) => sameFood(opt, p)));
    (found ? have : missing).set(key, ing.name);
  }
  return { have: [...have.values()], missing: [...missing.values()] };
}

// ---------- allergies and dislikes ----------

const NUTS = ['almond', 'walnut', 'cashew', 'peanut', 'pecan', 'pistachio', 'hazelnut', 'macadamia', 'brazil nut', 'pine nut', 'nut', 'praline', 'marzipan', 'nutella', 'filbert', 'gianduja'];
const DAIRY = [
  'dairy', 'milk', 'butter', 'cheese', 'cream', 'yogurt', 'yoghurt', 'ghee', 'buttermilk', 'parmesan', 'parmigiano', 'mozzarella', 'cheddar',
  'ricotta', 'feta', 'mascarpone', 'paneer', 'kefir', 'whey', 'custard', 'creme fraiche', 'half and half', 'brie', 'gouda', 'gruyere',
  'pecorino', 'burrata', 'halloumi', 'lactose', 'casein',
];
const GLUTEN = [
  'gluten', 'flour', 'bread', 'breadcrumb', 'panko', 'pasta', 'spaghetti', 'penne', 'macaroni', 'fettuccine', 'linguine', 'noodle', 'couscous',
  'soy sauce', 'wheat', 'barley', 'rye', 'seitan', 'semolina', 'bulgur', 'farro', 'spelt', 'cracker', 'tortilla', 'pita', 'naan', 'baguette',
  'brioche', 'crouton', 'beer', 'malt', 'udon', 'ramen', 'orzo', 'lasagna', 'lasagne', 'wrapper', 'pastry', 'bun',
];
const SHELLFISH = ['shellfish', 'shrimp', 'crab', 'lobster', 'prawn', 'scallop', 'clam', 'mussel', 'oyster', 'crayfish', 'crawfish', 'langoustine', 'squid', 'octopus', 'abalone'];
const FISH = ['fish', 'salmon', 'tuna', 'cod', 'halibut', 'anchovy', 'sardine', 'trout', 'mackerel', 'tilapia', 'snapper', 'bass', 'haddock', 'pollock', 'bonito', 'katsuobushi', 'dashi', 'worcestershire'];
const EGG = ['egg', 'yolk', 'mayonnaise', 'mayo', 'meringue', 'aioli'];
const SOY = ['soy', 'soya', 'soybean', 'soya bean', 'tofu', 'edamame', 'miso', 'tempeh', 'tamari'];
const SESAME = ['sesame', 'tahini', 'gomasio'];

type Family = { words: string[]; except?: string[] };
const NOT_DAIRY = ['coconut milk', 'coconut cream', 'almond milk', 'oat milk', 'soy milk', 'rice milk', 'cashew milk', 'peanut butter', 'almond butter', 'cashew butter', 'nut butter', 'cocoa butter', 'apple butter', 'cream of tartar', 'dairy free', 'vegan butter', 'vegan cheese', 'butter bean', 'butter lettuce'];
const NOT_GLUTEN = ['rice flour', 'almond flour', 'coconut flour', 'corn flour', 'cornflour', 'tapioca flour', 'chickpea flour', 'potato flour', 'cassava flour', 'gluten free', 'rice noodle', 'rice vermicelli', 'glass noodle', 'corn tortilla', 'rice paper wrapper'];
const FAMILIES: Record<string, Family> = {
  nut: { words: NUTS },
  'tree nut': { words: NUTS.filter((w) => w !== 'peanut') },
  peanut: { words: ['peanut', 'groundnut'] },
  dairy: { words: DAIRY, except: NOT_DAIRY },
  milk: { words: DAIRY, except: NOT_DAIRY },
  lactose: { words: DAIRY, except: NOT_DAIRY },
  egg: { words: EGG },
  soy: { words: SOY },
  soya: { words: SOY },
  sesame: { words: SESAME },
  'sesame seed': { words: SESAME },
  soybean: { words: SOY },
  'soy bean': { words: SOY },
  'soya bean': { words: SOY },
  gluten: { words: GLUTEN, except: NOT_GLUTEN },
  wheat: { words: GLUTEN, except: NOT_GLUTEN },
  celiac: { words: GLUTEN, except: NOT_GLUTEN },
  shellfish: { words: SHELLFISH, except: ['oyster mushroom'] },
  fish: { words: [...FISH, 'fish sauce'], except: ['shellfish'] },
  seafood: { words: [...SHELLFISH, ...FISH], except: ['oyster mushroom'] },
  cilantro: { words: ['cilantro', 'coriander'] },
  coriander: { words: ['cilantro', 'coriander'] },
};

function removeSeq(hay: string[], needle: string[]): string[] {
  const out = [...hay];
  for (let i = 0; i + needle.length <= out.length; i++) {
    if (needle.every((w, j) => out[i + j] === w)) out.splice(i, needle.length, '_');
  }
  return out;
}

export function itemMatches(item: string, ingredient: string): boolean {
  const itemTokens = coreTokens(item);
  if (!itemTokens.length) return false;
  let hay = tokens(ingredient);
  const fam = FAMILIES[itemTokens.join(' ')];
  if (fam) {
    for (const e of fam.except ?? []) hay = removeSeq(hay, tokens(e));
    return fam.words.some((w) => containsSeq(hay, tokens(w)));
  }
  return containsSeq(hay, itemTokens);
}

/** Ingredients that contain a stored allergy or dislike. Matches the whole ingredient line to stay on the safe side. */
/** Capped per saved item, so one busy allergy can never hide another. */
export const MAX_CONFLICTS_PER_ITEM = 5;

export function findConflicts(ingredients: Ingredient[], record: Pick<PantryRecord, 'allergies' | 'dislikes'>): Conflict[] {
  const out: Conflict[] = [];
  const check = (entries: DietEntry[], kind: Conflict['kind']) => {
    for (const e of entries) {
      let n = 0;
      for (const ing of ingredients) {
        if (n >= MAX_CONFLICTS_PER_ITEM) break;
        if (itemMatches(e.item, ing.raw)) {
          out.push({ ingredient: itemMatches(e.item, ing.name) ? ing.name : ing.raw, because: e.item, kind, ...(e.who ? { who: e.who } : {}) });
          n++;
        }
      }
    }
  };
  check(record.allergies, 'allergy');
  check(record.dislikes, 'dislike');
  return out;
}

// ---------- response ----------

export type RecipeResult = {
  ok: true;
  source: ExtractedRecipe['source'];
  title: string;
  original_servings: number | null;
  servings: number | null;
  ingredients: Ingredient[];
  steps: string[];
  total_time_minutes?: number;
  scaled: boolean;
  missing: string[];
  have: string[];
  conflicts: Conflict[];
  conflicts_checked: boolean;
  say: string;
};

const listText = (items: string[], max = 5) => (items.length > max ? `${items.slice(0, max).join(', ')} and ${items.length - max} more` : items.join(', '));

function timeText(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h} hr${m ? ` ${m} min` : ''}` : `${m} min`;
}

export function buildRecipeResult(
  recipe: ExtractedRecipe,
  opts: { servings?: number; pantry?: string[]; diet?: Pick<PantryRecord, 'allergies' | 'dislikes'> | null; dietProblem?: 'bad_phone' | 'store_down' } = {},
): RecipeResult {
  let ingredients = recipe.ingredients.slice(0, MAX_INGREDIENTS).map(parseIngredient);
  const steps = recipe.steps.slice(0, MAX_STEPS).map((s) => truncate(s, MAX_STEP_CHARS));
  const orig = recipe.original_servings;
  const notes: string[] = [];
  const warnings: string[] = [];
  let scaled = false;
  let servings = orig;
  if (opts.servings !== undefined) {
    if (!orig) notes.push("The page doesn't say how many it serves, so I kept the original amounts.");
    else if (opts.servings !== orig) {
      const factor = opts.servings / orig;
      ingredients = ingredients.map((i) => scaleIngredient(i, factor));
      scaled = true;
      servings = opts.servings;
      notes.push(`Scaled from ${orig} to ${opts.servings} servings; amounts written in the steps are still for ${orig}.`);
    }
  }
  const { have, missing } = opts.pantry ? comparePantry(ingredients, opts.pantry) : { have: [], missing: [] };
  if (opts.pantry) notes.push(missing.length ? `You still need ${listText(missing)}.` : 'You have everything you need.');
  const conflicts = opts.diet ? findConflicts(ingredients, opts.diet) : [];
  if (conflicts.length) {
    const seen = new Set<string>();
    const firsts: Conflict[] = [];
    const repeats: Conflict[] = [];
    for (const c of conflicts) {
      const k = `${c.kind}|${c.who ?? ''}|${c.because}`.toLowerCase();
      (seen.has(k) ? repeats : firsts).push(c);
      seen.add(k);
    }
    const parts = [...firsts, ...repeats].map((c) => `${c.ingredient} (${c.who ? `${c.who}: ` : ''}${c.because} ${c.kind})`);
    warnings.push(`Heads up: ${listText(parts, 3)}.`);
  }
  if (opts.dietProblem === 'bad_phone') warnings.push("I couldn't check saved allergies because that phone number doesn't look right.");
  if (opts.dietProblem === 'store_down') warnings.push("I couldn't check saved allergies just now.");
  const head = `${truncate(recipe.title, 80)}: ${ingredients.length} ingredients, ${steps.length} steps${recipe.total_time_minutes ? `, about ${timeText(recipe.total_time_minutes)}` : ''}.`;
  return {
    ok: true,
    source: recipe.source,
    title: recipe.title,
    original_servings: orig,
    servings,
    ingredients,
    steps,
    ...(recipe.total_time_minutes ? { total_time_minutes: recipe.total_time_minutes } : {}),
    scaled,
    missing,
    have,
    conflicts,
    conflicts_checked: !!opts.diet,
    say: truncate([head, ...warnings, ...notes].join(' '), MAX_SAY_CHARS),
  };
}

// ---------- fetching (SSRF-safe) ----------

export type LookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>;
export const defaultLookup: LookupFn = (host) => dns.lookup(host, { all: true, verbatim: true });

const V4_BLOCKED: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const v4ToInt = (ip: string) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);
const V4_RANGES = V4_BLOCKED.map(([base, bits]) => [v4ToInt(base), bits] as const);

function v4Blocked(ip: string): boolean {
  const n = v4ToInt(ip);
  return V4_RANGES.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
}

function expandV6(ip: string): number[] | null {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const dotted = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const o = dotted[1].split('.').map(Number);
    s = s.slice(0, -dotted[1].length) + `${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = tail !== undefined ? 8 - h.length - t.length : 0;
  if (fill < 0) return null;
  const parts = [...h, ...Array(fill).fill('0'), ...t].map((x) => parseInt(x, 16));
  return parts.length === 8 && parts.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? parts : null;
}

const v4From = (a: number, b: number) => `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;

/** True for loopback, private, link-local, CGNAT, multicast, documentation and other non-public addresses (v4 and v6, incl. mapped forms). */
export function isBlockedIp(ip: string): boolean {
  const kind = isIP(ip.replace(/^\[|\]$/g, '').replace(/%.*$/, ''));
  if (kind === 4) return v4Blocked(ip);
  if (kind !== 6) return true;
  const p = expandV6(ip);
  if (!p) return true;
  if (p.slice(0, 6).every((x) => x === 0)) return true; // ::, ::1, IPv4-compatible ::a.b.c.d
  if (p.slice(0, 5).every((x) => x === 0) && p[5] === 0xffff) return v4Blocked(v4From(p[6], p[7])); // ::ffff:a.b.c.d
  if (p[0] === 0x64 && p[1] === 0xff9b) return p[2] !== 0 || p[3] !== 0 || p[4] !== 0 || p[5] !== 0 || v4Blocked(v4From(p[6], p[7])); // NAT64
  if (p[0] === 0x2002) return v4Blocked(v4From(p[1], p[2])); // 6to4
  if ((p[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((p[0] & 0xffc0) === 0xfe80 || (p[0] & 0xffc0) === 0xfec0) return true; // link-local, site-local
  if ((p[0] & 0xff00) === 0xff00) return true; // multicast
  if (p[0] === 0x2001 && (p[1] === 0x0db8 || p[1] === 0)) return true; // documentation, Teredo
  if (p[0] === 0x0100 && p[1] === 0 && p[2] === 0 && p[3] === 0) return true; // discard
  return false;
}

const BLOCKED_HOST = /(?:^|\.)(?:localhost|local|internal|lan|intranet|home\.arpa|localdomain)$/i;

export type PinnedAddress = { address: string; family: number };
export type UrlCheck = ({ ok: true; url: URL } & PinnedAddress) | { ok: false; error: 'blocked_url' | 'fetch_failed' };

/** Validates scheme, port, host and every resolved address. */
export async function checkUrl(raw: string, lookup: LookupFn): Promise<UrlCheck> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: 'blocked_url' };
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || url.port !== '') return { ok: false, error: 'blocked_url' };
  const host = url.hostname.replace(/\.$/, '').toLowerCase();
  if (!host) return { ok: false, error: 'blocked_url' };
  if (host.startsWith('[') || isIP(host)) {
    const address = host.replace(/^\[|\]$/g, '');
    return isBlockedIp(host) ? { ok: false, error: 'blocked_url' } : { ok: true, url, address, family: isIP(address) };
  }
  if (BLOCKED_HOST.test(host) || !host.includes('.')) return { ok: false, error: 'blocked_url' };
  let addrs: Array<{ address: string; family?: number }>;
  try {
    addrs = await lookup(host);
  } catch {
    return { ok: false, error: 'fetch_failed' };
  }
  if (!addrs.length) return { ok: false, error: 'fetch_failed' };
  if (addrs.some((a) => isBlockedIp(a.address))) return { ok: false, error: 'blocked_url' };
  return { ok: true, url, address: addrs[0].address, family: addrs[0].family || isIP(addrs[0].address) };
}

export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export type FetchOptions = {
  /** Tests only. Without it, each hop connects to the address that passed the checks (see pinnedFetch). */
  fetchImpl?: typeof fetch;
  lookup?: LookupFn;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  pinned?: (pin: PinnedAddress) => typeof fetch;
};

/**
 * A minimal fetch over node:http / node:https whose DNS lookup always returns `pin`, so the
 * connection goes to the address that was checked (no DNS rebinding). Host header and TLS SNI
 * still use the URL's hostname. Does not follow redirects.
 */
export function pinnedFetch(pin: PinnedAddress): typeof fetch {
  const lookup = ((_host: string, opts: { all?: boolean } | undefined, cb: (...args: unknown[]) => void) =>
    opts?.all ? cb(null, [{ address: pin.address, family: pin.family }]) : cb(null, pin.address, pin.family)) as unknown as LookupFunction;
  return ((input: string | URL, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const url = new URL(String(input));
      const headers: Record<string, string> = {};
      new Headers(init.headers).forEach((v, k) => (headers[k] = v));
      headers['accept-encoding'] = 'gzip, deflate, br';
      const mod = url.protocol === 'https:' ? https : http;
      const req = mod.request(url, { method: init.method ?? 'GET', headers, agent: false, lookup, signal: init.signal ?? undefined }, (res) => {
        const status = res.statusCode ?? 502;
        const out = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) out.set(k, Array.isArray(v) ? v.join(', ') : v);
        const bodyless = [204, 205, 304].includes(status) || status < 200 || status > 599;
        const enc = bodyless ? '' : (res.headers['content-encoding'] ?? '').toLowerCase().trim();
        const decoder =
          enc === 'gzip' || enc === 'x-gzip' ? zlib.createGunzip() : enc === 'deflate' ? zlib.createInflate() : enc === 'br' ? zlib.createBrotliDecompress() : null;
        if (decoder) out.delete('content-encoding');
        const stream: Readable = decoder ? res.pipe(decoder) : res;
        if (decoder) {
          res.on('error', (e) => decoder.destroy(e));
          decoder.on('close', () => res.destroy());
        }
        if (bodyless) {
          res.resume();
          return resolve(new Response(null, { status: status < 200 || status > 599 ? 502 : status, headers: out }));
        }
        resolve(new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers: out }));
      });
      req.on('error', reject);
      req.end();
    })) as typeof fetch;
}
export type FetchPageResult = { ok: true; url: string; body: string } | { ok: false; error: RecipeError };

class Timeout extends Error {}

function abortable<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Timeout());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Timeout());
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => (signal.removeEventListener('abort', onAbort), resolve(v)),
      (e) => (signal.removeEventListener('abort', onAbort), reject(signal.aborted ? new Timeout() : e)),
    );
  });
}

async function readCapped(res: Response, maxBytes: number, signal: AbortSignal): Promise<string> {
  const charset = (res.headers.get('content-type') ?? '').match(/charset=["']?([\w-]+)/i)?.[1];
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset || 'utf-8');
  } catch {
    decoder = new TextDecoder('utf-8');
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      const room = maxBytes - total;
      chunks.push(value.byteLength > room ? value.subarray(0, room) : value);
      total += Math.min(value.byteLength, room);
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) (buf.set(c, off), (off += c.byteLength));
  return decoder.decode(buf);
}

/**
 * GETs a public web page: http/https on default ports only, every hop's host resolved and checked against private ranges,
 * at most maxRedirects redirects, one overall timeout, and at most maxBytes of body read (the rest is ignored).
 */
export async function fetchPage(rawUrl: string, opts: FetchOptions): Promise<FetchPageResult> {
  const { fetchImpl, lookup = defaultLookup, timeoutMs = 8000, maxBytes = 1.5 * 1024 * 1024, maxRedirects = 3, pinned = pinnedFetch } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let current = rawUrl;
    for (let hop = 0; ; hop++) {
      const check = await abortable(checkUrl(current, lookup), controller.signal);
      if (!check.ok) return check;
      const doFetch = fetchImpl ?? pinned({ address: check.address, family: check.family });
      const res = await abortable(
        doFetch(check.url.href, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'user-agent': BROWSER_UA, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5', 'accept-language': 'en;q=0.9' },
        }),
        controller.signal,
      );
      if (res.status >= 300 && res.status < 400) {
        res.body?.cancel().catch(() => {});
        const location = res.headers.get('location');
        if (!location || hop >= maxRedirects) return { ok: false, error: 'fetch_failed' };
        current = new URL(location, check.url).href;
        continue;
      }
      if (!res.ok) {
        res.body?.cancel().catch(() => {});
        return { ok: false, error: 'fetch_failed' };
      }
      const type = (res.headers.get('content-type') ?? '').toLowerCase();
      if (type && !/text\/html|application\/xhtml|text\/plain|application\/(?:ld\+)?json/.test(type)) {
        res.body?.cancel().catch(() => {});
        return { ok: false, error: 'no_recipe_found' };
      }
      return { ok: true, url: check.url.href, body: await readCapped(res, maxBytes, controller.signal) };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Timeout || controller.signal.aborted ? 'timeout' : 'fetch_failed' };
  } finally {
    clearTimeout(timer);
  }
}

const SOCIAL = /(?:^|\.)(?:tiktok\.com|instagram\.com|facebook\.com|fb\.watch|youtube\.com|youtu\.be|x\.com|twitter\.com|threads\.net|snapchat\.com|pinterest\.[a-z.]+|pin\.it)$/i;

export function isSocialUrl(raw: string): boolean {
  try {
    return SOCIAL.test(new URL(raw).hostname);
  } catch {
    return false;
  }
}

export const ERROR_SAY: Record<RecipeError | 'social', string> = {
  blocked_url: 'I can only open regular public web links, so please send a normal recipe page or paste the recipe here.',
  fetch_failed: "I couldn't open that page, so could you paste the ingredients and steps here?",
  timeout: 'That page took too long to load, so could you paste the ingredients and steps here?',
  no_recipe_found: "I couldn't find a recipe on that page, so could you paste the ingredients and steps here?",
  social: "Video and social posts don't share the recipe with me, so please paste the ingredients and steps from the caption and I'll take it from there.",
};

/** Adds https:// to bare links like "example.com/pasta". */
export function normaliseUrl(raw: string): string {
  const t = raw.trim();
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]|$)/i.test(t) ? `https://${t}` : t;
}
