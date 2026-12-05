import { NextResponse } from 'next/server';
import { runBrain } from '../../../lib/brain';
import { saveQuote } from '../../../lib/approvals';
import { fallback } from '../../../lib/fallback';
import { today } from '../../../lib/data';
export const runtime = 'nodejs';
export const maxDuration = 60;
export async function POST(req: Request) {
  let messages: { role: 'user' | 'assistant'; content: string }[] = [];
  try { const b = await req.json(); messages = (b.messages || []).filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-12); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }); }
  if (!messages.length || messages.at(-1)!.role !== 'user') return NextResponse.json({ error: 'A user message is required.' }, { status: 400 });
  const t0 = Date.now();
  try {
    const r = await runBrain(messages);
    if (r.quote) saveQuote(r.quote);
    return NextResponse.json({ ...r, ms: Date.now() - t0 });
  } catch (e: any) {
    console.error('brain_error', e?.message);
    const fb = fallback(messages, today());
    if (fb.quote) saveQuote(fb.quote);
    return NextResponse.json({ reply: fb.reply, quote: fb.quote, live: false, fallback: true, error: /credit card|insufficient|quota|budget/i.test(String(e?.message)) ? 'AI Gateway credit not enabled' : String(e?.message || e).slice(0, 120), model: 'scripted-fallback', tools: [], ms: Date.now() - t0 });
  }
}
