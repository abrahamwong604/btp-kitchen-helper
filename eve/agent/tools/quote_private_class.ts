import { defineTool } from "eve/tools";
import { z } from "zod";
import { alternatives, isTaken, today } from "../lib/shared";
import { loadRates } from "../lib/rates";
import { applyDiscountWithFloor } from "../lib/floor";
export default defineTool({
  description: "Prepare a private class quote for owner review using runtime rates.",
  inputSchema: z.object({ people: z.number().int(), date: z.string().describe("YYYY-MM-DD") }),
  async execute({ people, date }) {
    if (date <= today()) return { ok: false, error: "date_in_past" };
    if (people < 10) return { ok: false, error: "below_minimum", note: "Private and team classes start at 10 people." };
    if (isTaken(date)) return { ok: false, error: "date_taken", alternatives: alternatives(date) };
    const rates = await loadRates(), offer = rates?.offers.team;
    if (!rates || !offer || offer.start_price === null || offer.open_question || (offer.min_units !== null && people < offer.min_units) || (offer.max_units !== undefined && people > offer.max_units)) return {ok:false, error:"needs_human", note:"Abraham's team will send the quote."};
    const list = offer.flat_price !== undefined ? offer.flat_price + (offer.extra_person_price ?? 0) * Math.max(0, people - (offer.covers_units ?? 0)) : offer.price! * people;
    const subtotal = applyDiscountWithFloor(list, 0, 0).subtotal;
    const gst = Math.round(subtotal * rates.gst_rate * 100) / 100;
    return {ok:true, people, date, subtotal, gst, total:subtotal + gst, status:"pending_owner_approval"};
  },
});
