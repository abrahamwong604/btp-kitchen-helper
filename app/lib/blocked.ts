// Venue and place names are never stored in this public repo. They come from the
// BTP_BLOCKED_VENUES env var (comma-separated), set on the Vercel project.
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = (process.env.BTP_BLOCKED_VENUES || '').split(',').map(s => s.trim()).filter(Boolean);
const venueRe = names.length ? new RegExp('\\b(?:' + names.map(esc).join('|') + ')\\b', 'i') : null;
// Generic patterns kept in code: street addresses, Canadian postal codes, "community centre" style words.
const generic = /\b\d+\s+[\w\s]+\s(?:street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|way)\b|\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\s?\d[ABCEGHJ-NPRSTV-Z]\d\b|\b(?:community|rec(?:reation)?|neighbourhood|neighborhood)\s+(?:cent(?:re|er)|house|hall)\b/i;
export const hasVenue = (text: string) => generic.test(text) || (!!venueRe && venueRe.test(text));
