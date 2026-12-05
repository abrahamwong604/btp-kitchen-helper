import { makeQuote, type Quote } from './brain';
import { route } from './engine';
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function parseDate(t: string, todayIso: string) { const m = t.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/); if (!m) return; const mo = MONTHS.indexOf(m[1]) + 1; let y = Number(todayIso.slice(0, 4)); const iso = (yy: number) => `${yy}-${String(mo).padStart(2, '0')}-${m[2].padStart(2, '0')}`; if (iso(y) <= todayIso) y++; return iso(y); }
const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
// Deterministic replies used ONLY when the live model is unavailable. Labelled "scripted fallback" in the UI.
export function fallback(messages: { role: string; content: string }[], todayIso: string): { reply: string; quote?: Quote } {
  const users = messages.filter(m => m.role === 'user').map(m => m.content); const last = users.at(-1) || ''; const all = users.join(' ');
  const t = last.toLowerCase();
  if (/tear|rip|split|crack/.test(t) && /wrap|skin|dumpling/.test(t) || /wrappers? keep/.test(t)) return { reply: 'Tearing usually means the wrappers are drying out or overfilled. Keep the stack under a damp towel, dab water on the edge, and use about a teaspoon less filling. Are they tearing while you fold, or while they cook?' };
  if (/cooked|done|ready|raw|pink|temperature/.test(t)) return { reply: 'Boil until they float, then 2 to 3 more minutes. Pork filling is safe at 71°C / 160°F inside, or cut one open: no pink and the juices run clear. Are you boiling, steaming or pan-frying?' };
  const pm = all.match(/\b(\d{1,3})\s*(?:people|persons|guests|of us|pax)\b|\b(?:team|group|party)\s+of\s+(\d{1,3})\b/i); const people = pm ? Number(pm[1] || pm[2]) : undefined;
  const dates = users.map(u => parseDate(u, todayIso)).filter(Boolean) as string[]; const date = dates.at(-1);
  if (people && date) { const r = makeQuote(people, date);
    if (r.ok) return { reply: r.say, quote: r.quote };
    if (r.error === 'date_taken') return { reply: `${r.message} Open dates nearby: ${r.alternatives!.map(a => a.label).join(', ')}. Which one works? Abraham confirms the final date.` };
    return { reply: r.message.replace(/: hand off.*|Offer.*$/, '') + ' Abraham will follow up personally.' }; }
  if (people && /quote|team|private|party|group/.test(t)) return { reply: `Happy to quote ${people} people. Which date are you thinking?` };
  return { reply: route(last, {}).reply };
}
