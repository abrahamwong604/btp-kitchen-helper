import { defineTool } from "eve/tools";
import { z } from "zod";
import { applyDiscountWithFloor } from "../lib/floor";

// Give-get negotiation math for private/team classes. The base price comes from Devin's
// tools server (rate card). Abraham's rule (Dec 5, 13:23 MT): the chef may give up to 10%
// on its own, only in trade for commitment; anything more goes to him.
const MAX_AUTO_PCT = 10;
const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const cents = (n: number) => Math.round(n * 100) / 100;

export default defineTool({
  description: "Price a private/team class with an optional discount traded for commitment. pct 0-10 is auto-approved; over 10 (or a target price implying over 10%) returns needs_owner. Also returns the 10-person floor option.",
  inputSchema: z.object({
    people: z.number().int().min(1).max(40).default(1),
    pct: z.number().min(0).max(100).default(0).describe("discount percent being offered or asked"),
    target_subtotal: z.number().optional().describe("a dollar price the client named, before GST"),
    trade: z.string().max(120).optional().describe("what the client gives: deposit today, more people, ..."),
    company: z.string().max(60).optional(),
    per_seat: z.number().optional().describe("a per-person price the client named, before GST"),
  }),
  async execute({ people, pct, target_subtotal, trade, company, per_seat }) {
    let team: { start_price: number; price: number; min_units: number; max_units?: number } | undefined;
    try {
      const schema = z.object({ offers: z.object({ team: z.object({ start_price: z.number().finite().nonnegative(), price: z.number().finite().positive(), min_units: z.number().int().positive(), max_units: z.number().int().positive().optional() }) }) });
      team = schema.parse(JSON.parse(process.env.BTP_RATES_JSON || "")).offers.team;
    } catch { /* Discount requests fail closed below. */ }
    if (team && people < team.min_units) return { ok: false, error: "below_minimum", say: `Private groups start at ${team.min_units}.` };
    if (team?.max_units !== undefined && people > team.max_units) return { ok: true, needs_owner: true, people, reason: "over max" };
    if (team && typeof per_seat === "number" && per_seat > 0 && per_seat < team.price) pct = Math.max(pct, Math.round((1 - per_seat / team.price) * 10000) / 100);
    const base = process.env.DEVIN_TOOLS_URL || "https://btp-devin-tools-btp-d97a.vercel.app";
    const r = await fetch(base + "/quote", { method: "POST", headers: { "content-type": "application/json", "x-api-key": process.env.DEVIN_TOOLS_KEY ?? "" }, body: JSON.stringify({ people, company: [company, pct || target_subtotal ? `NEGOTIATED ask ${pct || ""}% ${target_subtotal ? "$" + target_subtotal : ""}`.trim() : ""].filter(Boolean).join(" | ").slice(0, 80) || undefined }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { ok: false, error: "tools_down" };
    const q = (await r.json()) as { quote_id?: string; subtotal?: number; needs_human?: boolean };
    if (!q.subtotal) return { ok: false, error: "needs_human" };
    const list = q.subtotal;
    let ask = pct;
    if (typeof target_subtotal === "number" && target_subtotal > 0) ask = Math.max(ask, cents((1 - target_subtotal / list) * 100));
    if (ask > MAX_AUTO_PCT || (!team && (ask > 0 || (typeof per_seat === "number" && per_seat > 0)))) return { ok: true, needs_owner: true, people, list_subtotal: list, asked_pct: ask, quote_id: q.quote_id, say: "Fair ask. I've asked Abraham to review it." };
    const result = ask > 0 && team ? applyDiscountWithFloor(list, ask, team.start_price) : { subtotal: list, appliedPct: 0, floorApplied: false };
    const sub = result.subtotal;
    const gst = cents(sub * 0.05);
    const total = cents(sub + gst);
    return {
      ok: true, needs_owner: false, people, pct: result.appliedPct, floor_applied: result.floorApplied, trade: trade ?? null, quote_id: q.quote_id,
      list_subtotal: list, subtotal: sub, gst, total,
      from_text: `from ${money(sub)} + GST`, total_text: `${money(total)} with GST`,
      discount_text: result.appliedPct > 0 ? `${result.appliedPct}% off (${money(list)} → ${money(sub)})${trade ? " for " + trade : ""}` : null,
    };
  },
});
