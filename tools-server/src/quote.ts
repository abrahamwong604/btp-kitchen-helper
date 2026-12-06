export const DEPOSIT_TEXT = 'The team will confirm the deposit.';
export type Quote = {people:number; subtotal:number; gst:number; total:number; from_text:string; total_text:string; deposit_text:string};
export type QuoteResult = Quote | {needs_human:true; reason:'unknown_price'};
export function formatMoney(amount:number):string { return '$'+amount.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
/** Quotes require runtime rates and are calculated by the quote endpoint. */
export function quotePrivate(_people:number):QuoteResult { return {needs_human:true,reason:'unknown_price'}; }
