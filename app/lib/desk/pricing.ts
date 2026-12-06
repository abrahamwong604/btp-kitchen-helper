import type { RatesConfig } from './rates';
export type QuoteInput = { offer: string; units: number; extraPersons?: number; discountPct?: number; trade?: string };
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100);
const dollars = (n: number) => n / 100;
export const formatMoney = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function quoteDesk(rates: RatesConfig | null, input: QuoteInput) {
  if (!rates) return { ok: false as const, error: 'rates_not_configured' };
  const o = rates.offers[input.offer];
  if (!o) return { ok: false as const, error: 'unknown_offer' };
  const extra = input.extraPersons ?? 0, pct = input.discountPct ?? 0;
  if (!Number.isSafeInteger(input.units) || input.units < 0 || !Number.isSafeInteger(extra) || extra < 0 || !Number.isFinite(pct) || pct < 0 || pct > 100) return { ok: false as const, error: 'invalid_input' };
  if (o.min_units !== null && input.units < o.min_units) return { ok: false as const, error: 'below_minimum', min_units: o.min_units };
  if (o.max_units !== undefined && input.units > o.max_units) return { ok: false as const, error: 'needs_abraham', reason: 'over max' };
  const list = o.flat_price !== undefined ? cents(o.flat_price) + cents(o.extra_person_price ?? 0) * (Math.max(0, input.units - (o.covers_units ?? 0)) + extra) : cents(o.price ?? 0) * input.units + cents(o.extra_person_price ?? 0) * extra;
  const reasons: string[] = [];
  if (o.open_question || o.start_price === null) reasons.push(o.open_question || 'start price needs confirmation');
  if (pct > rates.max_auto_discount_pct) reasons.push('discount exceeds automatic limit');
  if (pct > 0 && !input.trade?.trim()) reasons.push('discount needs a trade');
  let sub = list, floorApplied = false;
  if (pct > 0 && reasons.length === 0 && o.start_price !== null) {
    const discounted = Math.round(list * (1 - pct / 100));
    sub = Math.max(discounted, cents(o.start_price));
    floorApplied = sub > discounted;
  }
  const gst = Math.round(sub * rates.gst_rate), deposit = Math.round(sub * rates.deposit_pct / 100), depositGst = Math.round(gst * rates.deposit_pct / 100);
  const amounts = { list_subtotal: dollars(list), subtotal: dollars(sub), gst: dollars(gst), total: dollars(sub + gst), deposit_subtotal: dollars(deposit), deposit_gst: dollars(depositGst), deposit_total: dollars(deposit + depositGst) };
  const text = Object.fromEntries(Object.entries(amounts).map(([k,v]) => [k, formatMoney(v)])) as Record<keyof typeof amounts, string>;
  return { ok: true as const, offer: input.offer, label: o.label, units: input.units, unit_plural: o.unit_plural, ...amounts, applied_discount_pct: list ? Math.round((list - sub) / list * 10000) / 100 : 0, floor_applied: floorApplied, ...(floorApplied ? { note: 'Discount limited by the start price.' } : {}), needs_abraham: reasons.length > 0, reasons, text };
}
export type DeskQuote = Extract<ReturnType<typeof quoteDesk>, { ok: true }>;
