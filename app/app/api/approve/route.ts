import { NextResponse } from 'next/server';
import { decide, getQuote, isNo, isYes, saveQuote } from '../../../lib/approvals';
import type { Quote } from '../../../lib/brain';
import { makeQuote } from '../../../lib/brain';
export const runtime = 'nodejs';
// Owner approval. Body: {id, action:'approve'|'decline'} or {id, reply:'YES'} (text path), optional quote echo from the page.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  let q: Quote | undefined = b.id ? getQuote(String(b.id)) : undefined;
  if (!q && b.quote && typeof b.quote === 'object') { const re = makeQuote(Number(b.quote.people), String(b.quote.date)); if (re.ok) q = saveQuote({ ...re.quote, id: String(b.quote.id) }); }
  if (!q) return NextResponse.json({ error: 'quote_not_found', message: 'No quote with that id. Ask the agent for a new quote.' }, { status: 404 });
  if (q.status !== 'pending_owner_approval') return NextResponse.json({ error: 'already_decided', quote: q }, { status: 409 });
  const action = b.action === 'approve' || (b.reply && isYes(b.reply)) ? 'approve' : b.action === 'decline' || (b.reply && isNo(b.reply)) ? 'decline' : null;
  if (!action) return NextResponse.json({ error: 'unclear_reply', message: 'Reply YES to approve or NO to decline.' }, { status: 400 });
  return NextResponse.json(decide(q, action));
}
export async function GET(req: Request) { const id = new URL(req.url).searchParams.get('id') || ''; const q = getQuote(id); return q ? NextResponse.json(q) : NextResponse.json({ error: 'quote_not_found' }, { status: 404 }); }
