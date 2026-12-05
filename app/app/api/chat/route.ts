import { NextResponse } from 'next/server';
import { runBrain } from '../../../lib/brain';
import { saveQuote } from '../../../lib/approvals';
import { route } from '../../../lib/engine';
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
    const plan = route(messages.at(-1)!.content, {});
    return NextResponse.json({ reply: plan.reply, live: false, fallback: true, error: String(e?.message || e).slice(0, 200), model: 'scripted-fallback', tools: [], ms: Date.now() - t0 });
  }
}
