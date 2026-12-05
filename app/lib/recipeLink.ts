// Paste-a-recipe-link: fetch the page server-side and pull the recipe (JSON-LD first, then page text).
const URL_RE = /https?:\/\/[^\s<>"']+/i;
const strip = (h: string) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function fromJsonLd(html: string): string | null {
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (x: any): any => { if (!x) return null; if (Array.isArray(x)) { for (const y of x) { const r = walk(y); if (r) return r; } return null; }
        if (typeof x === 'object') { const t = x['@type']; if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) return x; return walk(x['@graph']); } return null; };
      const r = walk(JSON.parse(m[1]));
      if (r) {
        const steps = (Array.isArray(r.recipeInstructions) ? r.recipeInstructions : [r.recipeInstructions]).flatMap((s: any) => s?.itemListElement ? s.itemListElement : [s]).map((s: any) => typeof s === 'string' ? s : s?.text).filter(Boolean);
        return `TITLE: ${r.name}\nSERVES: ${r.recipeYield ?? '?'}\nINGREDIENTS:\n${(r.recipeIngredient || []).join('\n')}\nSTEPS:\n${steps.map((s: string, i: number) => `${i + 1}. ${strip(s)}`).join('\n')}`;
      }
    } catch { /* not valid JSON-LD, try the next block */ }
  }
  return null;
}

export async function recipeFromMessage(text: string): Promise<{ url: string; recipe?: string; error?: string } | null> {
  const url = text.match(URL_RE)?.[0];
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)) return { url, error: 'blocked_host' };
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 ChefOnCall/1.0', accept: 'text/html' }, signal: AbortSignal.timeout(7000), redirect: 'follow' });
    if (!r.ok) return { url, error: 'http_' + r.status };
    const html = (await r.text()).slice(0, 600_000);
    const recipe = fromJsonLd(html) || strip(html).slice(0, 5000);
    return { url, recipe: recipe.slice(0, 5000) };
  } catch (e: any) { return { url, error: String(e?.name || e).slice(0, 40) }; }
}
