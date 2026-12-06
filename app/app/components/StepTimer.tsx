'use client';
import { useEffect, useRef, useState } from 'react';

// Cook mode: a step that says "⏱ 8 min" or "steam 8 to 10 minutes" gets a tap-to-start countdown that beeps at zero.
export function stepMinutes(text: string): number | null {
  if (!/⏱|step \d|say .?next/i.test(text)) return null;
  const m = text.match(/(\d{1,2})(?:\s*(?:to|-|–)\s*(\d{1,2}))?\s*(?:min|minutes?)\b/i);
  return m ? Number(m[1]) : null;
}

function beep() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext; const ctx = new Ctx();
    [0, 0.35, 0.7].forEach(t => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3); });
    navigator.vibrate?.([200, 100, 200]);
  } catch { /* audio blocked: the visual "Done" still shows */ }
}

export default function StepTimer({ minutes }: { minutes: number }) {
  const [left, setLeft] = useState(minutes * 60); const [running, setRunning] = useState(false); const end = useRef(0);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => { const s = Math.max(0, Math.round((end.current - Date.now()) / 1000)); setLeft(s); if (s === 0) { setRunning(false); beep(); } }, 250);
    return () => window.clearInterval(id);
  }, [running]);
  const mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0');
  const done = left === 0;
  return <div className={'timer' + (running ? ' on' : '') + (done ? ' done' : '')}>
    <span className="tclock" aria-live="polite">⏱ {done ? 'Done!' : `${mm}:${ss}`}</span>
    {!running && !done && <button type="button" className="tbtn" onClick={() => { end.current = Date.now() + left * 1000; setRunning(true); }}>{left === minutes * 60 ? `Start ${minutes} min timer` : 'Resume'}</button>}
    {running && <button type="button" className="tbtn ghost" onClick={() => setRunning(false)}>Pause</button>}
    {(done || (!running && left !== minutes * 60)) && <button type="button" className="tbtn ghost" onClick={() => { setLeft(minutes * 60); setRunning(false); }}>Reset</button>}
  </div>;
}
