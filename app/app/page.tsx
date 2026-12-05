'use client';
import { useEffect, useRef, useState } from 'react';
import ShoppingCard from './components/ShoppingCard';
import RemixChips from './components/RemixChips';
import StepTimer, { stepMinutes } from './components/StepTimer';

type Quote = { id: string; people: number; date: string; subtotal: number; gst: number; total: number; status: string };
type Msg = { role: 'user' | 'assistant'; content: string; image?: string; meta?: string; fallback?: boolean; quote?: Quote; deposit?: { amount: number; link: string; note: string } | null; owner?: boolean };
const STARTERS = ["What's for dinner tonight?", 'Cook with me', 'Plan 3 dinners, one shop', 'My wrappers keep tearing', 'Is my dumpling cooked?', 'Quote a team of 25 on Jan 20'];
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

  const [showMore, setShowMore] = useState(false);
  const [prefs, setPrefs] = useState('');
  useEffect(() => { try { setPrefs(localStorage.getItem('btp_prefs') || ''); } catch { /* private mode */ } }, []);
  function savePrefs(p: string) { setPrefs(p); try { p ? localStorage.setItem('btp_prefs', p) : localStorage.removeItem('btp_prefs'); } catch { /* private mode */ } }

  async function pickPhoto(file?: File) {
    if (!file || busy) return;
    const url = await shrink(file).catch(() => '');
    if (!url) { setMsgs(m => [...m, { role: 'assistant', content: "I couldn't read that photo. Try another one, or type what's in your fridge.", fallback: true }]); return; }
    send(text.trim() || "Here's my fridge. What can I make for dinner?", url);
  }

  async function send(t: string, image?: string) {
    const q = t.trim(); if (!q || busy) return;
    // "remember: Sam no nuts" saves a household note on this device and every later answer respects it.
    const rem = q.match(/^remember[:,]?\s+(.+)/i); const p2 = rem ? [prefs, rem[1]].filter(Boolean).join('; ').slice(0, 300) : prefs;
    if (rem) savePrefs(p2);
    const next: Msg[] = [...msgs, { role: 'user', content: q, image }]; setMsgs(next); setText(''); setBusy(true);
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: next.filter(m => !m.owner).map(({ role, content }) => ({ role, content })), image, prefs: p2 }) });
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
      <header className="top"><div className="foodart" aria-hidden="true"><span>🥟</span><span>🌮</span><span>🍝</span><span>🍛</span><span>🥘</span><span>🍜</span></div><div className="brand">BOW TO PLATES</div><h1>Chef on Call</h1><p className="sub">Bold weeknight dinners from any cuisine. Your chef, after class.</p></header>
      <a className="phone" href="sms:+17796251378">Text this number: <b>+1 779 625 1378</b></a>
      <section className="chat" aria-label="Chat">
        <div className="log">
          {msgs.map((m, i) => (
            <div key={i} ref={i === msgs.length - 1 ? last : undefined} className={'row ' + m.role}>
              <div className={'bubble' + (m.fallback ? ' warn' : '') + (m.owner ? ' ownerb' : '')}>{m.image && <img className="thumb" src={m.image} alt="Your photo" />}{m.role === 'assistant' ? <Rich text={m.content} /> : m.content}
                {m.deposit && <a className="btn pay" href={m.deposit.link} target="_blank" rel="noreferrer">Open 50% deposit link (demo)</a>}
              </div>
              {m.role === 'assistant' && stepMinutes(m.content) && <StepTimer minutes={stepMinutes(m.content)!} />}
              {m.role === 'assistant' && <ShoppingCard text={m.content} />}
              {m.role === 'assistant' && i === msgs.length - 1 && !busy && /(?:^|\n)\s*[123]\)\s/m.test(m.content) && <RemixChips onSend={send} />}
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
        {prefs && <div className="prefs">Remembering: {prefs} <button type="button" aria-label="Forget household notes" onClick={() => savePrefs('')}>✕</button></div>}
        <form className="bar" onSubmit={e => { e.preventDefault(); send(text); }}>
          <label className="cam" aria-label="Send a fridge photo" title="Send a fridge photo">📷<input type="file" accept="image/*" hidden disabled={busy} onChange={e => { pickPhoto(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <input value={text} onChange={e => setText(e.target.value)} placeholder="What's in your fridge?" aria-label="Message" maxLength={1000} />
          <button className="btn send" disabled={busy || !text.trim()} type="submit">Send</button>
        </form>
      </section>
      <section className="more"><button type="button" className="moreBtn" aria-expanded={showMore} onClick={() => setShowMore(v => !v)}>{showMore ? '▾' : '▸'} How it works · approvals &amp; failures · how we built it</button>{showMore && <div className="moreBody">
        <p><b>How it works.</b> Text the number or type here. The agent helps you cook at home after class, finds public classes, and quotes private or team classes from the Bow to Plates rate card.</p>
        <p><b>Approvals.</b> Every quote is held until Abraham approves it, here or by texting “YES Q-XXXXXX”. Only then does the 50% deposit step go out. Private chef, allergy and school requests go straight to Abraham.</p>
        <p><b>Failures.</b> If a date is taken, the agent says so and offers open dates. Replies are checked for prices not on the rate card and banned wording, and rewritten if they fail. If the model is down, a clearly labelled scripted fallback answers.</p>
        <p><b>How we built it.</b> Keiki gives it a number. The brain runs on Vercel with AI Gateway. Devin built the booking and approval tools, and Codex wrote the shopping list, servings and remix features.</p>
      </div>}</section>
    </main>);
}

// Chef replies: put "1) 2) 3)" ideas and "- " list items on their own lines, with a clear number.
function Rich({ text }: { text: string }) {
  const lines = text.replace(/\s+(?=[1-9][).]\s)/g, '\n').replace(/\n{3,}/g, '\n\n').split('\n');
  return <>{lines.map((l, i) => {
    const n = l.match(/^\s*([1-9])[).]\s+(.*)$/);
    if (n) return <div key={i} className="idea"><span className="num">{n[1]}</span><span>{n[2]}</span></div>;
    const tr = l.match(/^\s*(?:👨‍🍳\s*)?Chef'?s trick:\s*(.*)$/i);
    if (tr) return <div key={i} className="trick"><b>👨‍🍳 Chef's trick</b><span>{tr[1]}</span></div>;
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

// Shrink a photo to max 1024 px JPEG so it uploads fast on a phone.
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1024 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u); resolve(c.toDataURL('image/jpeg', 0.8)); };
    img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('bad image')); }; img.src = u;
  });
}
