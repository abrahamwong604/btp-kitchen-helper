import { defineTool } from "eve/tools";
import { z } from "zod";
import { alternatives, isTaken, today } from "../lib/shared";
export default defineTool({
  description: "Check a date and quote a private/team cooking class from the rate card. Returns date_taken with alternatives when the date is booked.",
  inputSchema: z.object({ people: z.number().int(), date: z.string().describe("YYYY-MM-DD") }),
  async execute({ people, date }) {
    if (date <= today()) return { ok: false, error: "date_in_past" };
    if (people < 10) return { ok: false, error: "below_minimum", note: "Private classes start at 10 people, from $750 + GST." };
    if (people > 40) return { ok: false, error: "too_large", note: "Hand off to Abraham." };
    if (isTaken(date)) return { ok: false, error: "date_taken", alternatives: alternatives(date) };
    // Price comes from Devin's tools server (btp-devin-tools on Vercel), the single source for rate-card math.
    const base = process.env.DEVIN_TOOLS_URL || "https://btp-devin-tools-btp-d97a.vercel.app";
    try {
      const r = await fetch(base + "/quote", { method: "POST", headers: { "content-type": "application/json", "x-api-key": process.env.DEVIN_TOOLS_KEY ?? "" }, body: JSON.stringify({ people }), signal: AbortSignal.timeout(8000) });
      if (!r.ok) return { ok: false, error: "tools_down", status: r.status };
      const q = (await r.json()) as Record<string, unknown>;
      return { ok: true, people, date, devin_quote: q, status: "pending_owner_approval", say: `${q.from_text ?? ""}${q.total_text ? ", so " + q.total_text : ""}. A 50% deposit holds the date once Abraham approves.` };
    } catch { return { ok: false, error: "tools_down" }; }
  },
});
