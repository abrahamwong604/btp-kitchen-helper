import snapshot from '../data/classes.json';
export type Listing = { name:string; description:string; start:string; end:string|null; price:number|null; currency:string|null; url:string|null };
function safeName(name:string):string { return /cantonese|\b(?:centre|center|venue|street|road|avenue)\b|\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\s?\d[ABCEGHJ-NPRSTV-Z]\d\b/i.test(name) ? 'Cooking class' : name; }
export function parseListings(html:string):Listing[] {
  const result:Listing[] = [];
  function walk(value:unknown):void {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value || typeof value !== 'object') return;
    const o = value as Record<string,any>;
    if ((Array.isArray(o['@type']) ? o['@type'].includes('Course') : o['@type'] === 'Course') && o.hasCourseInstance) {
      for (const instance of (Array.isArray(o.hasCourseInstance) ? o.hasCourseInstance : [o.hasCourseInstance])) {
        if (!instance || typeof instance !== 'object') continue;
        const date = new Date(instance.startDate); if (!Number.isFinite(date.getTime())) continue;
        const offer = (Array.isArray(instance.offers) ? instance.offers[0] : instance.offers) ?? (Array.isArray(o.offers) ? o.offers[0] : o.offers) ?? {};
        const price = offer.price == null || offer.price === '' ? null : Number(offer.price);
        const end = new Date(instance.endDate);
        result.push({name: safeName(String(o.name ?? '')), description:'', start:date.toISOString(), end:Number.isFinite(end.getTime()) ? end.toISOString() : null, price:price !== null && Number.isFinite(price) ? price : null, currency:typeof offer.priceCurrency === 'string' ? offer.priceCurrency : null, url:typeof (instance.url ?? o.url) === 'string' ? (instance.url ?? o.url) : null});
      }
    }
    Object.values(o).forEach(walk);
  }
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) { try { walk(JSON.parse(match[1])); } catch { /* skip malformed blocks */ } }
  return result;
}
let cache:{until:number; value:Listing[]; fallback:boolean}|undefined;
export async function getListingsWithSource():Promise<{listings:Listing[]; fallback:boolean}> {
  if (cache && cache.until > Date.now()) return {listings:cache.value, fallback:cache.fallback};
  let value:Listing[]; let fallback = false;
  try { const response = await fetch('https://bowtoplates.com/classes', {signal:AbortSignal.timeout(8000)}); if (!response.ok) throw new Error('fetch failed'); value = parseListings(await response.text()); if (!value.length) throw new Error('empty'); }
  catch { fallback = true; value = snapshot.classes.map(c => ({name:safeName(c.name), description:'', start:new Date(c.date+'T12:00:00Z').toISOString(), end:null, price:null, currency:'CAD', url:c.register_url})); }
  cache={until:Date.now()+15*60_000,value,fallback}; return {listings:value, fallback};
}

export async function getListings():Promise<Listing[]> { return (await getListingsWithSource()).listings; }
