import type { Quote } from './brain';
const store = (globalThis as any).__btpQuotes ?? ((globalThis as any).__btpQuotes = new Map<string, Quote>());
export const saveQuote = (q: Quote) => { store.set(q.id, q); return q; };
export const getQuote = (id: string): Quote | undefined => store.get(id);
export function decide(q: Quote, action: 'approve' | 'decline') {
  const done: Quote = { ...q, status: action === 'approve' ? 'approved' : 'declined' }; store.set(done.id, done);
  if (action === 'decline') return { quote: done, toClient: "Abraham couldn't take this one as quoted. He'll reply personally with another option.", deposit: null };
  const half = Math.round(done.total * 50) / 100;
  return { quote: done, toClient: `Good news: Abraham approved your quote (${done.id}). Here's your 50% deposit link to hold the date.`, deposit: { amount: half, currency: 'CAD', amount_note: 'shown to owner only; client copy never states a deposit dollar amount', link: `/deposit/${done.id}`, note: 'DEMO deposit page: no real payment is taken.' } };
}
export const isYes = (t: string) => /^\s*(yes|y|approve|approved|ok)\b/i.test(t);
export const isNo = (t: string) => /^\s*(no|n|decline|declined)\b/i.test(t);
