import { defineTool } from "eve/tools";
import { generateText } from "ai";
import { z } from "zod";

// Cooking first: 3 weeknight dinners that share one shop, any cuisine, plus one aisle-sorted list.
export default defineTool({
  description: "Plan 3 weeknight dinners for N people that share ingredients (one shop), any cuisine, respecting allergies and dislikes. Returns a text-ready plan (under 300 characters) and one shopping list sorted by aisle.",
  inputSchema: z.object({
    people: z.number().int().min(1).max(12).default(4),
    have: z.string().max(400).optional().describe("what they already have"),
    avoid: z.string().max(200).optional().describe("allergies or dislikes, e.g. 'no nuts'"),
    cravings: z.string().max(200).optional(),
  }),
  async execute({ people, have, avoid, cravings }) {
    const ask = { prompt: `You are a warm, confident Hong Kong-raised chef who cooks every cuisine (never say "Cantonese"). Plan 3 weeknight dinners (30-40 min, supermarket ingredients, mixed cuisines) for ${people} people that SHARE ingredients so it is one shop.
Already have: ${have || "nothing listed"}. Avoid: ${avoid || "none"}. Cravings: ${cravings || "none"}.
Return ONLY JSON: {"plan":"Mon: <fun dish name> (<min> min)\\nTue: ...\\nWed: ...","trick":"one short Chef's trick","list":{"Produce":[],"Meat & Fish":[],"Dairy & Eggs":[],"Pantry":[]}}. The plan string must be under 200 characters. List quantities for ${people}. Skip anything they already have. Never include an avoided ingredient.`, };
    let text = ""; let model = "";
    for (const id of ["anthropic/claude-haiku-4.5", "nvidia/nemotron-3.5-lightning-free"]) {
      try { const r = await generateText({ model: id, abortSignal: AbortSignal.timeout(id.includes("free") ? 5000 : 12000), maxRetries: 0, ...ask }); text = r.text; model = id; break; } catch (e) { console.warn("plan_dinners model failed", id, String(e).slice(0, 120)); }
    }
    if (!text) {
      // Last resort: the Chef on Call brain on Vercel (same team) answers the same ask.
      const r = await fetch("https://btp-chef-on-call.vercel.app/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: ask.prompt }] }), signal: AbortSignal.timeout(25000) });
      const j = (await r.json()) as { reply?: string; model?: string };
      text = j.reply ?? ""; model = "chef-on-call-web:" + (j.model ?? "");
    }
    const m = text.match(/\{[\s\S]*\}/);
    let j: { plan: string; trick?: string; list: Record<string, string[]> } | null = null;
    try { j = m ? JSON.parse(m[0]) : null; } catch { j = null; }
    if (!j || typeof j.plan !== "string") return text ? { ok: true, model, people, say: text.replace(/\*\*/g, "").slice(0, 300), shopping_list: null } : { ok: false, error: "bad_plan" };
    j.list = j.list ?? {};
    const listText = Object.entries(j.list).filter(([, v]) => v?.length).map(([k, v]) => `${k}: ${v.join(", ")}`).join("\n");
    return { ok: true, model, people, avoid: avoid ?? null, say: `3 dinners, one shop 🛒\n${j.plan}\nWant the one shopping list?`.slice(0, 300), trick: j.trick ?? null, shopping_list: listText, list: j.list };
  },
});
