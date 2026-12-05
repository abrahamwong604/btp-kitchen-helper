export const DEPOSIT_TEXT = 'A 50% deposit holds the date.';

export type Quote = {
  people: number;
  subtotal: number;
  gst: number;
  total: number;
  from_text: string;
  total_text: string;
  deposit_text: string;
};

export type QuoteResult = Quote | { needs_human: true; reason: 'unknown_price' };

const MIN_PEOPLE = 10;
const MAX_PEOPLE = 20;

const toCents = (dollars: number) => Math.round(dollars * 100);

export function formatMoney(dollars: number): string {
  const cents = toCents(dollars);
  const whole = Math.trunc(cents / 100).toLocaleString('en-US');
  const rest = cents % 100;
  return rest === 0 ? `$${whole}` : `$${whole}.${String(rest).padStart(2, '0')}`;
}

export function quotePrivate(people: number): QuoteResult {
  if (!Number.isInteger(people) || people < MIN_PEOPLE || people > MAX_PEOPLE) {
    return { needs_human: true, reason: 'unknown_price' };
  }
  const subtotalCents = Math.max(75000, 7500 * people);
  const gstCents = Math.round(subtotalCents * 0.05);
  const totalCents = subtotalCents + gstCents;
  const subtotal = subtotalCents / 100;
  const total = totalCents / 100;
  return {
    people,
    subtotal,
    gst: gstCents / 100,
    total,
    from_text: `from ${formatMoney(subtotal)} + GST`,
    total_text: `${formatMoney(total)} with GST`,
    deposit_text: DEPOSIT_TEXT,
  };
}
