# Quote desk

The desk calculates a quote and produces a draft for Maya to review. Draft only, nothing sends. Maya confirms dates on the Class calendar and runs Jev; Abraham approves the final communication.

Set `DESK_KEY` for access. Supply rates at runtime via `BTP_RATES_JSON` (a JSON string) or `BTP_RATES_FILE` (a path to a JSON file). JSON takes precedence. Missing or invalid rates disable quotes. The health endpoint exposes configuration status without prices; the keyed offers endpoint exposes only keys and labels. Keep runtime rate values out of this public repository.

The schema is an object with `version` (string), `gst_rate` (decimal fraction), `deposit_pct`, `max_auto_discount_pct`, and `offers` (object keyed by offer). Each offer has `label`, `unit`, `unit_plural`, `min_units` (integer or null), and `start_price` (number or null). It has either `price` per unit or `flat_price` and `covers_units`; optional fields are `max_units`, `extra_person_price`, `price_wording`, `terms`, `grandfathered`, and `open_question`.

Synthetic example only:

```json
{"version":"synthetic","gst_rate":0.05,"deposit_pct":50,"max_auto_discount_pct":10,"offers":{"team":{"label":"Team class","unit":"person","unit_plural":"people","price":100,"min_units":10,"max_units":40,"start_price":1000,"extra_person_price":40},"flat":{"label":"Flat class","unit":"person","unit_plural":"people","flat_price":900,"covers_units":10,"min_units":10,"start_price":900}}}
```

A permitted discount requires a trade and is clamped to the offer's start price before GST. The actual percentage is recalculated after clamping. Open questions, a missing start price, and requests beyond the automatic limit require Abraham's review.

## Whole flow

Chef on Call gathers the enquiry, consults live class listings or private runtime rates, and prepares a quote and lead handoff for Maya. Allergy notes go to pantry memory and the handoff. Discounts require a commitment and respect the start-price floor; exceptions go to Abraham. Test mode is the default: every customer-facing response is a draft, with no messages sent or payments taken. Abraham approves bookings and payments before any live action.
