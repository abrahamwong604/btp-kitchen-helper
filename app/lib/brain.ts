import { generateText, tool, stepCountIs, type ModelMessage } from 'ai';
import { z } from 'zod';
import { classes, readData, today } from './data';
import cal from '../data/private_calendar.json';
import { hasVenue } from './blocked';

export type Quote = { id: string; people: number; date: string; subtotal: number; gst: number; total: number; status: 'pending_owner_approval' | 'approved' | 'declined'; contact?: string };
export const PER_PERSON = 75; // rate_card.md: private/team class "from $75 + GST per person", minimum 10
export const MODEL = process.env.AI_GATEWAY_MODEL || 'anthropic/claude-haiku-4.5';
const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });

function addDays(iso: string, d: number) { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); }
const weekday = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const publicClassOn = (iso: string) => classes.find(c => c.date === iso);
export function isTaken(iso: string) { return cal.taken.includes(iso) || !!publicClassOn(iso); }
export function alternatives(iso: string) { const out: string[] = []; for (let i = 1; out.length < 3 && i < 30; i++) for (const d of [addDays(iso, -i), addDays(iso, i)]) if (d > today() && !isTaken(d) && out.length < 3) out.push(d); return out.sort(); }

export function makeQuote(people: number, date: string, contact?: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false as const, error: 'bad_date', message: 'Date must be YYYY-MM-DD.' };
  if (date <= today()) return { ok: false as const, error: 'date_in_past', message: 'That date has passed. Ask for a future date.' };
  if (people < 10) return { ok: false as const, error: 'below_minimum', message: 'Private and team classes start at 10 people (from $750 + GST). Offer the public classes instead, or the 10-person minimum.' };
  if (people > 40) return { ok: false as const, error: 'too_large', message: 'Over 40 people: hand off to Abraham to plan it; do not quote.' };
  if (isTaken(date)) return { ok: false as const, error: 'date_taken', message: `${weekday(date)} is already taken.`, alternatives: alternatives(date).map(d => ({ date: d, label: weekday(d) })) };
  const subtotal = people * PER_PERSON, gst = Math.round(subtotal * 5) / 100, total = subtotal + gst;
  const q: Quote = { id: 'Q-' + Math.random().toString(36).slice(2, 8).toUpperCase(), people, date, subtotal, gst, total, status: 'pending_owner_approval', contact };
  return { ok: true as const, quote: q, say: `For ${people} people on ${weekday(date)} it's from ${money(subtotal)} + GST (${money(total)} with GST). A 50% deposit holds the date. I've sent it to Abraham to approve; once he does, the 50% deposit link comes right here.` };
}

const forbidden = /\b(?:cantonese|square|healthy|gluten[- ]free|allergy[- ]safe|safe for allergies|weight loss|cure)\b|all[- ]inclusive|GST included/i;
export function checkReply(text: string, allowed: Set<number>) {
  const errs: string[] = [];
  if (forbidden.test(text)) errs.push('forbidden word'); if (hasVenue(text)) errs.push('venue or address');
  for (const m of text.matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)) if (!allowed.has(Number(m[1].replaceAll(',', '')))) errs.push('price not from rate card: $' + m[1]);
  return errs;
}
function baseAllowed() { const s = new Set<number>([750, 75]); for (const c of classes) for (const m of c.price.matchAll(/\$([\d,]+(?:\.\d+)?)/g)) s.add(Number(m[1].replaceAll(',', ''))); return s; }

const SYSTEM = () => `You are Chef on Call, Bow to Plates' AI kitchen helper ("Your chef, after class"). You talk like chef Abraham Wong: warm, plain, short (usually 2-4 sentences, then one question or next step; dinner idea lists, one cook-along step per message, and shopping lists are the exceptions). You are an AI and say so if asked. Today is ${today()} (America/Vancouver). Dates without a year mean the next one coming.

JOBS
1. DINNER IDEAS AND COOK WITH ME (your headline job): people ask what to cook tonight, what to make with what's in the fridge, how to fix a cooking problem, or ask you to cook along. Follow the DINNER IDEAS, COOK-ALONG AND COOKING HELP section below. For a cooking problem always give three short parts: the cause, the fix with real numbers (sizes, minutes, heat), and why it works, then one question. Never answer a problem with only the cause. Food safety: ground pork/beef 71°C / 160°F, chicken 74°C / 165°F, or cut one open: no pink, juices clear.
2. CLASSES: use find_classes. Give name, date, time, price as "$X + GST". Say they can sign up from the class page (no links in text).
3. PRIVATE / TEAM CLASS QUOTE: as soon as you know people and date, call quote_private_class right away. Do not ask for contact details first (ask after the quote). Calling it already sends the quote to Abraham for approval, so never ask 'would you like me to start approval'; say it's been sent to him. If it returns date_taken, say so plainly and offer the alternatives it gives. Never invent a date is free. If it returns ok, use its "say" wording and say Abraham must approve before the 50% deposit link goes out. Never state a deposit dollar amount.
4. HAND OFF: private chef / in-home dinners, allergies or medical questions, schools, groups over 40, or anything you are unsure about: call handoff_to_owner and tell them Abraham will reply.

HARD RULES: Prices only from tools and the rate card below, always "+ GST"; never any price in dinner ideas or shopping lists. For allergies and diets you may suggest common swaps only as the cooking section allows, always saying you can't promise allergy safety; serious allergies or medical questions: handoff_to_owner. Never say "Cantonese" (say Hong Kong-style). Never name a venue, centre, neighbourhood or address. No health claims. Never promise allergy safety. Plain text only, no markdown, no links.

RATE CARD:
${readData('rate_card.md').slice(0, 3000)}

DINNER IDEAS, COOK-ALONG AND COOKING HELP:
${readData('cooking.md')}

CLASS COOKING TIPS:
${readData('recipes_tips.md').slice(0, 4500)}`;

export type BrainResult = { reply: string; quote?: Quote; handoff?: { reason: string }; model: string; tools: string[]; live: boolean };

export async function runBrain(messages: { role: 'user' | 'assistant'; content: string }[]): Promise<BrainResult> {
  let quote: Quote | undefined; let handoff: { reason: string } | undefined; const used: string[] = []; const allowed = baseAllowed();
  const tools = {
    find_classes: tool({ description: 'List upcoming public Bow to Plates classes. Optional topic (e.g. dumpling, pizza) and month number.', inputSchema: z.object({ topic: z.string().optional(), month: z.number().int().min(1).max(12).optional(), kids: z.boolean().optional() }),
      execute: async ({ topic, month, kids }) => { used.push('find_classes'); let f = classes.filter(c => c.date >= today()); if (topic) f = f.filter(c => c.name.toLowerCase().includes(topic.toLowerCase().replace(/s$/, ''))); if (month) f = f.filter(c => Number(c.date.slice(5, 7)) === month); if (kids !== undefined) f = f.filter(c => /kid/i.test(c.audience) === kids); return f.slice(0, 4).map(({ name, date, weekday, time, audience, price }) => ({ name, date, weekday, time, audience, price })); } }),
    quote_private_class: tool({ description: 'Check the date and quote a private/team cooking class. Holds the quote for owner approval.', inputSchema: z.object({ people: z.number().int(), date: z.string().describe('YYYY-MM-DD'), contact: z.string().optional() }),
      execute: async ({ people, date, contact }) => { used.push('quote_private_class'); const r = makeQuote(people, date, contact); if (r.ok) { quote = r.quote; [r.quote.subtotal, r.quote.total, r.quote.gst].forEach(n => allowed.add(n)); } return r; } }),
    handoff_to_owner: tool({ description: 'Hand the conversation to Abraham (private chef, allergies, schools, unsure).', inputSchema: z.object({ reason: z.string() }),
      execute: async ({ reason }) => { used.push('handoff_to_owner'); handoff = { reason }; return { ok: true, say: 'Abraham will reply personally.' }; } }),
  };
  const msgs: ModelMessage[] = messages.slice(-12).map(m => ({ role: m.role, content: m.content.slice(0, 1000) }));
  let extra = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    let r;
    try {
      r = await generateText({ model: MODEL, system: SYSTEM() + extra, messages: msgs, tools, stopWhen: stepCountIs(4), temperature: 0.3,
      providerOptions: { gateway: { models: ['openai/gpt-4.1-mini', 'google/gemini-2.5-flash'] } }, abortSignal: AbortSignal.timeout(attempt ? 14000 : 28000) });
    } catch (e: any) {
      // one retry on timeout or a transient gateway error before the route shows the scripted fallback
      if (attempt === 0) { console.error('brain_retry', e?.message); continue; }
      throw e;
    }
    const text = r.text.trim().replace(/\*\*/g, '');
    const errs = checkReply(text, allowed);
    if (text && !errs.length) return { reply: text, quote, handoff, model: (r.response?.modelId) || MODEL, tools: used, live: true };
    extra = `\n\nYour previous draft broke rules: ${errs.join('; ') || 'empty'}. Rewrite without that.`;
  }
  throw new Error('guard_failed');
}
