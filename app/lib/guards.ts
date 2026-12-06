import { classes, quotes } from './data';
import { hasVenue } from './blocked';
const forbidden = /\b(?:cantonese|square|healthy|gluten[- ]free|allergy[- ]safe|safe for allergies|vegan[- ]safe|weight loss|cure)\b|all[- ]inclusive|all[- ]in\b|GST included|\b\d+\s+[\w\s]+\s(?:street|st|avenue|ave|road|rd)\b|\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\s?\d[ABCEGHJ-NPRSTV-Z]\d\b/i;
const allowed = new Set<number>([750,75,73,78,68,125,45]);
for(const c of classes) for(const m of c.price.matchAll(/\$([\d,]+(?:\.\d+)?)/g)) allowed.add(Number(m[1].replaceAll(',','')));
for(const q of quotes.values()) for(const v of [q.subtotal,q.total]) allowed.add(Number(v.slice(1).replaceAll(',','')));
export function guard(text:string, noPrice=false, deskAmounts?: number[]): string[] { const errors:string[]=[]; if(forbidden.test(text)) errors.push('forbidden wording'); if(hasVenue(text)) errors.push('venue or address'); if(/https?:\/\/|www\./i.test(text)) errors.push('link in text'); if(text.length>1000) errors.push('message too long'); for(const m of text.matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)) if(noPrice || !(deskAmounts ? deskAmounts.includes(Number(m[1].replaceAll(',',''))) : allowed.has(Number(m[1].replaceAll(',',''))))) errors.push('disallowed price'); return errors; }
