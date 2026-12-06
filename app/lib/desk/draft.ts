import type { RatesConfig } from './rates';
import { formatMoney, type DeskQuote } from './pricing';
export type DraftContext = { firstName?: string; eventLine?: string; dates?: string[]; signature?: boolean; trade?: string };
export function buildDraft(rates: RatesConfig, quote: DeskQuote, ctx: DraftContext): string {
  const o = rates.offers[quote.offer];
  const lines = [`Hi ${ctx.firstName?.trim() || 'there'},`, '', `Thank you so much for thinking of us for ${ctx.eventLine?.trim() || quote.label.charAt(0).toLowerCase() + quote.label.slice(1)}. We'd love to cook with your group!`];
  const dates = ctx.dates?.map(s => s.trim()).filter(Boolean) ?? [];
  if (dates.length) lines.push(`These dates are open on my side: ${dates.length > 1 ? dates.slice(0, -1).join(', ') + ' or ' + dates.at(-1) : dates[0]}.`);
  lines.push('');
  const price = `${quote.text.subtotal} + ${quote.text.gst} GST = ${quote.text.total} for ${quote.units} ${quote.unit_plural}.`;
  if (quote.applied_discount_pct > 0) lines.push(`Our usual price is ${quote.text.list_subtotal} + GST. In return for the ${ctx.trade?.trim()}, I'm happy to take ${quote.applied_discount_pct}% off, so it's ${price}`);
  else lines.push(`For your group it's ${price}`);
  lines.push('Everyone cooks hands-on at shared tables, and all the ingredients are included.');
  if (o.extra_person_price !== undefined) lines.push(`+ ${formatMoney(o.extra_person_price)} + GST for each extra child or parent.`);
  lines.push(`A ${rates.deposit_pct}% deposit holds your date: ${quote.text.deposit_subtotal} + ${quote.text.deposit_gst} GST = ${quote.text.deposit_total}.`, '', "Send me a date or two that work for you and I'll check the calendar right away. If anyone has allergies, just tell me ahead of time and we can talk it through together.", '', 'Looking forward to cooking with you all!', '', 'Warmly,', 'Abraham');
  if (ctx.signature !== false) lines.push('', 'Abraham Wong', 'Bow to Plates', 'As seen on CBC Vancouver, CityNews and OMNI TV', 'hello@bowtoplates.com | 604-307-2212');
  return (quote.needs_abraham ? `[HOLD FOR ABRAHAM: ${quote.reasons.join('; ')}]\n\n` : '') + lines.join('\n');
}
