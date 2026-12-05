'use client';
import { useEffect, useRef, useState } from 'react';

type Quote = { id: string; people: number; date: string; subtotal: number; gst: number; total: number; status: string };
type Msg = { role: 'user' | 'assistant'; content: string; meta?: string; fallback?: boolean; quote?: Quote; deposit?: { amount: number; link: string; note: string } | null; owner?: boolean };
const STARTERS = ["What's for dinner tonight?", 'Cook with me', 'My wrappers keep tearing', 'Is my dumpling cooked?', 'Quote a team of 25 on Jan 20'];
const $ = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nice = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export default function Page() {
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'assistant', content: "Hi! I'm Chef on Call, Abraham's AI kitchen helper. Not sure what to cook tonight? Tell me what's in your fridge, how many are eating and how long you have, and I'll suggest dinners, then cook along with you step by step. Or ask me anything about classes." }]);
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [deciding, setDeciding] = useState('');
  const end = useRef<HTMLDivElement>(null); const last = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Typing or a user message: show the bottom. A new chef reply: scroll to its top so the whole answer reads from the start.
    const lm = msgs.at(-1);
    if (!busy && lm?.role === 'assistant' && msgs.length > 1) last.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, busy]);

  async function send(t: string) {
    const q = t.trim(); if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: q }]; setMsgs(next); setText(''); setBusy(true);
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: next.filter(m => !m.owner).map(({ role, content }) => ({ role, content })) }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Request failed');
      setMsgs(m => [...m, { role: 'assistant', content: d.reply, fallback: !!d.fallback, quote: d.quote, meta: d.fallback ? 'Scripted fallback (live model offline' + (d.error ? ': ' + d.error : '') + ')' : `Live · ${d.model}${d.tools?.length ? ' · ' + d.tools.join(', ') : ''} · ${(d.ms / 1000).toFixed(1)}s` }]);
    } catch (e: any) {
      setMsgs(m => [...m, { role: 'assistant', content: "Sorry, I couldn't reach the kitchen just now. Please try again.", meta: 'Error: ' + (e?.message || 'network'), fallback: true }]);
    } finally { setBusy(false); }
  }

  async function decide(q: Quote, action: 'approve' | 'decline') {
    setDeciding(q.id + action);
    try {
      const r = await fetch('/api/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: q.id, action, quote: q }) });
      const d = await r.json();
      setMsgs(m => [...m.map(x => x.quote?.id === q.id ? { ...x, quote: { ...x.quote!, status: d.quote?.status || x.quote!.status } } : x),
        r.ok ? { role: 'assistant', content: d.toClient, deposit: d.deposit, meta: `Owner ${action}d · ${q.id}`, owner: true } : { role: 'assistant', content: d.message || 'That quote was already decided.', meta: 'Error: ' + d.error, owner: true, fallback: true }]);
    } catch { setMsgs(m => [...m, { role: 'assistant', content: 'Could not reach the approval service. Try again.', fallback: true, owner: true }]); }
    finally { setDeciding(''); }
  }

  return (
    <main className="wrap">
      <header className="top"><div className="brand">BOW TO PLATES</div><h1>Chef on Call</h1><p className="sub">Your chef, after class.</p></header>
      <a className="phone" href="sms:+17796251378">Text this number: <b>+1 779 625 1378</b></a>
      <section className="chat" aria-label="Chat">
        <div className="log">
          {msgs.map((m, i) => (
            <div key={i} ref={i === msgs.length - 1 ? last : undefined} className={'row ' + m.role}>
              <div className={'bubble' + (m.fallback ? ' warn' : '') + (m.owner ? ' ownerb' : '')}>{m.role === 'assistant' ? <Rich text={m.content} /> : m.content}
                {m.deposit && <a className="btn pay" href={m.deposit.link} target="_blank" rel="noreferrer">Open 50% deposit link (demo)</a>}
              </div>
              {m.meta && <div className="meta">{m.meta}</div>}
              {m.role === 'assistant' && i === msgs.length - 1 && !busy && i > 0 && <div className="quick">{quickFor(m.content).map(q => <button key={q} className="qr" onClick={() => send(q)}>{q}</button>)}</div>}
              {m.quote && (
                <div className="card">
                  <div className="cardh">Owner: approve this quote? <span className={'pill ' + m.quote.status}>{m.quote.status.replaceAll('_', ' ')}</span></div>
                  <div className="cardb">{m.quote.id} · {m.quote.people} people · {nice(m.quote.date)}<br />{$(m.quote.subtotal)} + GST = <b>{$(m.quote.total)}</b></div>
                  {m.quote.status === 'pending_owner_approval' && <div className="btns">
                    <button className="btn ok" disabled={!!deciding} onClick={() => decide(m.quote!, 'approve')}>{deciding === m.quote.id + 'approve' ? 'Approving…' : 'Approve'}</button>
                    <button className="btn no" disabled={!!deciding} onClick={() => decide(m.quote!, 'decline')}>{deciding === m.quote.id + 'decline' ? 'Declining…' : 'Decline'}</button>
                  </div>}
                </div>)}
            </div>))}
          {busy && <div className="row assistant"><div className="bubble typing">Chef is typing…</div></div>}
          <div ref={end} />
        </div>
        <div className="chips">{STARTERS.map(s => <button key={s} className="chip" disabled={busy} onClick={() => send(s)}>{s}</button>)}</div>
        <form className="bar" onSubmit={e => { e.preventDefault(); send(text); }}>
          <input value={text} onChange={e => setText(e.target.value)} placeholder="Ask the chef…" aria-label="Message" maxLength={1000} />
          <button className="btn send" disabled={busy || !text.trim()} type="submit">Send</button>
        </form>
      </section>
      <details className="more"><summary>How it works · approvals &amp; failures · how we built it</summary>
        <p><b>How it works.</b> Text the number or type here. The agent helps you cook at home after class, finds public classes, and quotes private or team classes from the Bow to Plates rate card.</p>
        <p><b>Approvals.</b> Every quote is held until Abraham approves it, here or by texting “YES Q-XXXXXX”. Only then does the 50% deposit step go out. Private chef, allergy and school requests go straight to Abraham.</p>
        <p><b>Failures.</b> If a date is taken, the agent says so and offers open dates. Replies are checked for prices not on the rate card and banned wording, and rewritten if they fail. If the model is down, a clearly labelled scripted fallback answers.</p>
        <p><b>How we built it.</b> Keiki gives it a number. The brain runs on Vercel with AI Gateway. Devin, Codex and Claude Code wrote and reviewed the code.</p>
      </details>
    </main>);
}

// Chef replies: put "1) 2) 3)" ideas and "- " list items on their own lines, with a clear number.
function Rich({ text }: { text: string }) {
  const lines = text.replace(/\s+(?=[1-9][).]\s)/g, '\n').replace(/\n{3,}/g, '\n\n').split('\n');
  return <>{lines.map((l, i) => {
    const n = l.match(/^\s*([1-9])[).]\s+(.*)$/);
    if (n) return <div key={i} className="idea"><span className="num">{n[1]}</span><span>{n[2]}</span></div>;
    const d = l.match(/^\s*[-•]\s+(.*)$/);
    if (d) return <div key={i} className="li">{d[1]}</div>;
    return l.trim() ? <p key={i} className="ln">{l}</p> : <div key={i} className="gap" />;
  })}</>;
}

// Quick replies under the newest chef reply: pick an idea, step through a cook-along, or get the list.
function quickFor(t: string): string[] {
  const out: string[] = [];
  if (/(^|\s)[1-3][).]\s/.test(t) && /pick|which/i.test(t)) out.push('1', '2', '3');
  if (/say .?next|ready\?|step \d/i.test(t)) out.push('Next');
  if (/step [2-9]/i.test(t)) out.push('Back');
  if (!/fresh:|pantry:/i.test(t)) out.push('Shopping list');
  return out;
}
