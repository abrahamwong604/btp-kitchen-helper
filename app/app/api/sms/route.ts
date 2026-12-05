import { NextResponse } from 'next/server';
import { runBrain } from '../../../lib/brain';
import { decide, getQuote, isNo, isYes, saveQuote } from '../../../lib/approvals';
export const runtime = 'nodejs';
export const maxDuration = 60;
// Text-channel endpoint for Keiki (or any SMS bridge). Body: {text, history?:[{role,content}], owner?:boolean}
// Owner texts "YES Q-ABC123" / "NO Q-ABC123" to approve or decline a held quote.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const text = String(b.text || '').slice(0, 1000);
  if (!text) return NextResponse.json({ error: 'text required' }, { status: 400 });
  const m = text.match(/\b(Q-[A-Z0-9]{6})\b/i);
  if (m && (isYes(text) || isNo(text))) { const q = getQuote(m[1].toUpperCase()); if (!q) return NextResponse.json({ reply: `I can't find quote ${m[1]}. It may have expired; ask for a new quote.` }); return NextResponse.json({ reply: decide(q, isYes(text) ? 'approve' : 'decline').toClient }); }
  try { const r = await runBrain([...(Array.isArray(b.history) ? b.history : []), { role: 'user', content: text }]); if (r.quote) saveQuote(r.quote);
    return NextResponse.json({ reply: r.reply + (r.quote ? ` (Quote ${r.quote.id} sent to Abraham. Owner: reply YES ${r.quote.id} to approve.)` : ''), quote: r.quote, live: true }); }
  catch { return NextResponse.json({ reply: "Sorry, I'm having trouble right now. Abraham will reply to you personally.", live: false, handoff: true }); }
}
