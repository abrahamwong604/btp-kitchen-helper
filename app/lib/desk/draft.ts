import type { RatesConfig } from './rates';
import { formatMoney, type DeskQuote } from './pricing';
export type DraftContext = { firstName?: string; eventLine?: string; dates?: string[]; signature?: boolean; trade?: string };
export function buildDraft(rates: RatesConfig, quote: DeskQuote, ctx: DraftContext): string {
  const o = rates.offers[quote.offer];
  const lines = [`Hi ${ctx.firstName?.trim() || 'there'},`, '', `Thanks for reaching out about ${quote.label.charAt(0).toLowerCase() + quote.label.slice(1)}.`];
  if (ctx.eventLine?.trim()) lines.push(ctx.eventLine.trim());
  const dates = ctx.dates?.map(s => s.trim()).filter(Boolean) ?? [];
  if (dates.length) lines.push(`These dates are open on my side: ${dates.length > 1 ? dates.slice(0, -1).join(', ') + ' or ' + dates.at(-1) : dates[0]}.`);
  lines.push('');
  const price = `${quote.text.subtotal} + ${quote.text.gst} GST = ${quote.text.total} for ${quote.units} ${quote.unit_plural}.`;
  if (quote.applied_discount_pct > 0) lines.push(`The list price is ${quote.text.list_subtotal} + GST. With ${quote.applied_discount_pct}% off for ${ctx.trade?.trim()}, that's ${price}`);
  else lines.push(`That's ${price}`);
  if (o.extra_person_price !== undefined) lines.push(`+ ${formatMoney(o.extra_person_price)} + GST for each extra child or parent.`);
  lines.push(`A ${rates.deposit_pct}% deposit holds the date: ${quote.text.deposit_subtotal} + ${quote.text.deposit_gst} GST = ${quote.text.deposit_total}.`, '', 'Would one of those work for you?', '', 'Warmly,', 'Abraham');
  if (ctx.signature !== false) lines.push('', 'Abraham Wong', 'Bow to Plates', 'As seen on CBC Vancouver, CityNews and OMNI TV', 'hello@bowtoplates.com | 604-307-2212');
  return (quote.needs_abraham ? `[HOLD FOR ABRAHAM: ${quote.reasons.join('; ')}]\n\n` : '') + lines.join('\n');
}
