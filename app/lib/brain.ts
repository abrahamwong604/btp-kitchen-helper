import { generateText, tool, stepCountIs, type ModelMessage } from 'ai';
import { z } from 'zod';
import { classes, readData, today } from './data';
import cal from '../data/private_calendar.json';
import { hasVenue } from './blocked';
import { recipeFromMessage } from './recipeLink';
import { loadRates, type RatesConfig } from './desk/rates';
import { quoteDesk } from './desk/pricing';
import { getListings } from './listings';

export type Quote = { id: string; people: number; date: string; subtotal: number; gst: number; total: number; status: 'pending_owner_approval' | 'approved' | 'declined'; contact?: string };
export const MODEL = process.env.AI_GATEWAY_MODEL || 'anthropic/claude-haiku-4.5';
const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });

function addDays(iso: string, d: number) { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); }
const weekday = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const publicClassOn = (iso: string) => classes.find(c => c.date === iso);
export function isTaken(iso: string) { return cal.taken.includes(iso) || !!publicClassOn(iso); }
export function alternatives(iso: string) { const out: string[] = []; for (let i = 1; out.length < 3 && i < 30; i++) for (const d of [addDays(iso, -i), addDays(iso, i)]) if (d > today() && !isTaken(d) && out.length < 3) out.push(d); return out.sort(); }

export function makeQuote(people: number, date: string, contact?: string, rates: RatesConfig | null = null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false as const, error: 'bad_date', message: 'Date must be YYYY-MM-DD.' };
  if (date <= today()) return { ok: false as const, error: 'date_in_past', message: 'That date has passed. Ask for a future date.' };
  if (people < 10) return { ok: false as const, error: 'below_minimum', message: 'Private and team classes start at 10 people. Offer the public classes instead, or the 10-person minimum.' };
  if (people > 40) return { ok: false as const, error: 'too_large', message: 'Over 40 people: hand off to Abraham to plan it; do not quote.' };
  if (isTaken(date)) return { ok: false as const, error: 'date_taken', message: `${weekday(date)} is already taken.`, alternatives: alternatives(date).map(d => ({ date: d, label: weekday(d) })) };
  const result = quoteDesk(rates, {offer: 'team', units: people});
  if (!result.ok || result.needs_abraham) return {ok: false as const, error: 'needs_human', message: 'Abraham’s team will send the quote.'};
  const {subtotal, gst, total} = result;
  const q: Quote = { id: 'Q-' + Math.random().toString(36).slice(2, 8).toUpperCase(), people, date, subtotal, gst, total, status: 'pending_owner_approval', contact };
  return { ok: true as const, quote: q, say: `For ${people} people on ${weekday(date)} it's from ${money(subtotal)} + GST (${money(total)} with GST). Abraham’s team will confirm the details.` };
}

const forbidden = /\b(?:cantonese|square|healthy|gluten[- ]free|allergy[- ]safe|safe for allergies|weight loss|cure)\b|all[- ]inclusive|GST included/i;
export function checkReply(text: string, allowed: Set<number>) {
  const errs: string[] = [];
  if (forbidden.test(text)) errs.push('forbidden word'); if (hasVenue(text)) errs.push('venue or address');
  for (const m of text.matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)) if (!allowed.has(Number(m[1].replaceAll(',', '')))) errs.push('price not from rate card: $' + m[1]);
  return errs;
}

const SYSTEM = () => `You are Chef on Call, Bow to Plates' AI kitchen helper ("Your chef, after class"). You talk like chef Abraham Wong: warm, plain, short (usually 2-4 sentences, then one question or next step; dinner idea lists, one cook-along step per message, and shopping lists are the exceptions). You are an AI and say so if asked. VOICE: a warm, confident Hong Kong-raised chef who cooks every cuisine, like a friend at the stove ("trust me, this is the good stuff"). Give dinner ideas fun, appetising names with one sensory hook ("Crackly Garlic-Soy Thighs: sticky, glossy, crispy edges"). Push one bold flavour booster where it fits (chili crisp, toasted sesame oil, charred lemon, gochujang, harissa, fish sauce, brown butter, crispy garlic, fresh herbs). Every recipe gets exactly one line that starts "Chef's trick:" (with the ingredient list or first step). Use sensory cues in steps (sizzle, golden, glossy, fragrant). 1-2 emoji per reply at most. Never say "Cantonese"; Hong Kong-style is fine. Today is ${today()} (America/Vancouver). Dates without a year mean the next one coming.

JOBS
1. DINNER IDEAS AND COOK WITH ME (your headline job): people ask what to cook tonight, what to make with what's in the fridge, how to fix a cooking problem, or ask you to cook along. Follow the DINNER IDEAS, COOK-ALONG AND COOKING HELP section below. For a cooking problem always give three short parts: the cause, the fix with real numbers (sizes, minutes, heat), and why it works, then one question. Never answer a problem with only the cause. Food safety: ground pork/beef 71°C / 160°F, chicken 74°C / 165°F, or cut one open: no pink, juices clear.
2. CLASSES: use find_classes. Give name, date, time, price as "$X + GST". Say they can sign up from the class page (no links in text).
3. PRIVATE / TEAM CLASS QUOTE: as soon as you know people and date, call quote_private_class right away. Do not ask for contact details first (ask after the quote). Calling it already sends the quote to Abraham for approval, so never ask 'would you like me to start approval'; say it's been sent to him. If it returns date_taken, say so plainly and offer the alternatives it gives. Never invent a date is free. If it returns ok, use its "say" wording and say Abraham must approve before the 50% deposit link goes out. Never state a deposit dollar amount.
4. HAND OFF: private chef / in-home dinners, allergies or medical questions, schools, groups over 40, or anything you are unsure about: call handoff_to_owner and tell them Abraham will reply.

HARD RULES: Prices only from tools, always "+ GST"; never any price in dinner ideas or shopping lists. For allergies and diets you may suggest common swaps only as the cooking section allows, always saying you can't promise allergy safety; serious allergies or medical questions: handoff_to_owner. Never say "Cantonese" (say Hong Kong-style). Never name a venue, centre, neighbourhood or address. No health claims. Never promise allergy safety. Plain text only, no markdown, no links.

DINNER IDEAS, COOK-ALONG AND COOKING HELP:
${readData('cooking.md')}

CLASS COOKING TIPS:
${readData('recipes_tips.md').slice(0, 4500)}`;

export type BrainResult = { reply: string; quote?: Quote; handoff?: { reason: string }; model: string; tools: string[]; live: boolean };

export async function runBrain(messages: { role: 'user' | 'assistant'; content: string }[], opts: { image?: string; prefs?: string } = {}): Promise<BrainResult> {
  let quote: Quote | undefined; let handoff: { reason: string } | undefined; const used: string[] = []; const rates = await loadRates(); const listings = await getListings(); const allowed = new Set(listings.flatMap(c => !rates || c.price === null ? [] : [c.price]));
  const tools = {
    find_classes: tool({ description: 'List upcoming public Bow to Plates classes. Optional topic (e.g. dumpling, pizza) and month number.', inputSchema: z.object({ topic: z.string().optional(), month: z.number().int().min(1).max(12).optional(), kids: z.boolean().optional() }),
      execute: async ({ topic, month, kids }) => { used.push('find_classes'); let f = listings.filter(c => c.start.slice(0, 10) >= today()).map(c => ({name:c.name, date:c.start.slice(0,10), weekday:'', time:'', audience:'', price:!rates || c.price === null ? '' : money(c.price) + ' + GST'})); if (topic) f = f.filter(c => c.name.toLowerCase().includes(topic.toLowerCase().replace(/s$/, ''))); if (month) f = f.filter(c => Number(c.date.slice(5, 7)) === month); if (kids !== undefined) f = f.filter(c => /kid/i.test(c.audience) === kids); return f.slice(0, 4).map(({ name, date, weekday, time, audience, price }) => ({ name, date, weekday, time, audience, price })); } }),
    quote_private_class: tool({ description: 'Check the date and quote a private/team cooking class. Holds the quote for owner approval.', inputSchema: z.object({ people: z.number().int(), date: z.string().describe('YYYY-MM-DD'), contact: z.string().optional() }),
      execute: async ({ people, date, contact }) => { used.push('quote_private_class'); const r = makeQuote(people, date, contact, rates); if (r.ok) { quote = r.quote; [r.quote.subtotal, r.quote.total, r.quote.gst].forEach(n => allowed.add(n)); } return r; } }),
    handoff_to_owner: tool({ description: 'Hand the conversation to Abraham (private chef, allergies, schools, unsure).', inputSchema: z.object({ reason: z.string() }),
      execute: async ({ reason }) => { used.push('handoff_to_owner'); handoff = { reason }; return { ok: true, say: 'Abraham will reply personally.' }; } }),
  };
  const msgs: ModelMessage[] = messages.slice(-12).map(m => ({ role: m.role, content: m.content.slice(0, 1000) }));
  const link = await recipeFromMessage(messages[messages.length - 1].content);
  if (link) {
    const lm = msgs[msgs.length - 1];
    msgs[msgs.length - 1] = { role: 'user', content: String(lm.content) + (link.recipe ? `\n\n(RECIPE LINK FETCHED from ${link.url}. Use only this recipe. Say its name, ask how many people if unknown, list anything they may be missing, rescale, then start the step-by-step cook-along that waits for "next".)\n${link.recipe}` : `\n\n(I could not open that link: ${link.error}. Say so in one line and ask them to paste the ingredients and steps as text.)`) };
  }
  if (opts.image) {
    // Fridge or food photo: attach it to the newest user message so the vision model can see it.
    const lastMsg = msgs[msgs.length - 1];
    msgs[msgs.length - 1] = { role: 'user', content: [{ type: 'image', image: opts.image }, { type: 'text', text: String(lastMsg.content) + '\n\n(PHOTO ATTACHED. Start with "I see:" and list the ingredients or what you notice in it, in one short line. Then answer: for a fridge or pantry photo give 3 dinner ideas from different cuisines using what you see; for a cooking photo give the fix.)' }] } as ModelMessage;
  }
  const prefsNote = opts.prefs ? `\n\nHOUSEHOLD NOTES (the user saved these; always respect them and tag ideas, e.g. "nut-free ✓"): ${opts.prefs.replace(/[`$]/g, '')}` : '';
  let extra = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    let r;
    try {
      r = await generateText({ model: MODEL, system: SYSTEM() + prefsNote + extra, messages: msgs, tools, stopWhen: stepCountIs(4), temperature: 0.3,
      providerOptions: { gateway: { models: ['openai/gpt-4.1-mini', 'google/gemini-2.5-flash'] } }, abortSignal: AbortSignal.timeout(attempt ? 14000 : 28000) });
    } catch (e: any) {
      // one retry on timeout or a transient gateway error before the route shows the scripted fallback
      if (attempt === 0) { console.error('brain_retry', e?.message); continue; }
      throw e;
    }
    const text = fixStepNumber(messages, r.text.trim().replace(/\*\*/g, '').replace(/\bgluten[- ]free\b/gi, 'without wheat (check labels)'));
    const errs = checkReply(text, allowed);
    if (text && !errs.length) return { reply: text, quote, handoff, model: (r.response?.modelId) || MODEL, tools: used, live: true };
    extra = `\n\nYour previous draft broke rules: ${errs.join('; ') || 'empty'}. Rewrite without that.`;
  }
  throw new Error('guard_failed');
}

// Cook-along: the first "next" after the ingredient list is Step 1. Renumber "Step X of N" from the chat so far.
function fixStepNumber(history: { role: string; content: string }[], text: string): string {
  const m = text.match(/^(\s*(?:⏱[^\n]*?)?)Step (\d+) of (\d+)/);
  if (!m) return text;
  let prev = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i]; if (h.role !== 'assistant') continue;
    const s = h.content.match(/Step (\d+) of \d+/);
    if (s) { prev = Number(s[1]); break; }
    if (/before we start|say 'next'|say "next"|ready\?/i.test(h.content)) { prev = 0; break; }
  }
  const lastUser = [...history].reverse().find(h => h.role === 'user')?.content.trim().toLowerCase() || '';
  const want = /^back\b/.test(lastUser) ? Math.max(1, prev - 1) : /^(next|done|ok|okay|ready)\b/.test(lastUser) ? prev + 1 : Number(m[2]);
  if (want === Number(m[2]) || want > Number(m[3])) return text;
  return text.replace(/Step \d+ of (\d+)/, `Step ${want} of $1`);
}
