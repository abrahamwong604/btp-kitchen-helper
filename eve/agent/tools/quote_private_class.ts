import { defineTool } from "eve/tools";
import { z } from "zod";
import { PER_PERSON, alternatives, isTaken, today } from "../lib/shared";
export default defineTool({
  description: "Check a date and quote a private/team cooking class from the rate card. Returns date_taken with alternatives when the date is booked.",
  inputSchema: z.object({ people: z.number().int(), date: z.string().describe("YYYY-MM-DD") }),
  async execute({ people, date }) {
    if (date <= today()) return { ok: false, error: "date_in_past" };
    if (people < 10) return { ok: false, error: "below_minimum", note: "Private classes start at 10 people, from $750 + GST." };
    if (people > 40) return { ok: false, error: "too_large", note: "Hand off to Abraham." };
    if (isTaken(date)) return { ok: false, error: "date_taken", alternatives: alternatives(date) };
    const subtotal = people * PER_PERSON; const total = Math.round(subtotal * 105) / 100;
    return { ok: true, id: "Q-" + Math.random().toString(36).slice(2, 8).toUpperCase(), people, date, subtotal, total, status: "pending_owner_approval", say: `from $${subtotal.toLocaleString("en-US")} + GST ($${total.toLocaleString("en-US", { minimumFractionDigits: 2 })} with GST). A 50% deposit holds the date.` };
  },
});
