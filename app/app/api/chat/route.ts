import { NextResponse } from 'next/server';
import { route, type State } from '../../../lib/engine';
import { loadRates } from '../../../lib/desk/rates';
import { quoteDesk } from '../../../lib/desk/pricing';
import { getListings } from '../../../lib/listings';
import { guard } from '../../../lib/guards';
import { buildHandoff, saveHandoff } from '../../../lib/handoff';
export const runtime = 'nodejs';
export async function POST(req: Request) {
  let messages: {role:string;content:string}[];
  try { const b = await req.json(); messages = (b.messages || []).filter((m: any) => m.role === 'user' && typeof m.content === 'string').slice(-12); }
  catch { return NextResponse.json({error:'Bad request'}, {status:400}); }
  if (!messages.length) return NextResponse.json({error:'A user message is required.'}, {status:400});
  const rates = await loadRates(); let state:State = {}; let plan = route('', state, rates);
  for (const m of messages) { plan = route(m.content, state, rates); state = plan.state; }
  const all = messages.map(m=>m.content).join('\n');
  if (plan.mode === 'booking') {
    const listings = (await getListings()).filter(l=>l.start.slice(0,10)>=new Date().toISOString().slice(0,10)).slice(0,3);
    return NextResponse.json({reply: listings.length ? 'Here are upcoming classes. Our team can help with registration.' : 'Our team can help find a class for you.', listings, live:false, model:'scripted', tools:[]});
  }
  const q = plan.mode === 'private_class' && state.people ? quoteDesk(rates,{offer:'team',units:state.people}) : null;
  if (plan.leadReady && (state.kind === 'private_class' || state.kind === 'school_pac' || state.kind === 'chef_on_demand' || state.kind === 'question')) {
    try { await saveHandoff(buildHandoff({source:'web', enquiry:all, contact:state.contact ? {contact:state.contact} : undefined, quote_result:q?.ok ? q : undefined, allergies:/allerg|peanut/i.test(all) ? all : undefined, draft_text:plan.reply})); }
    catch { return NextResponse.json({reply:'Abraham’s team will follow up with a quote. Please contact the team directly to share your details.',live:false,model:'scripted',tools:[]}); }
  }
  const amounts = q?.ok && !q.needs_abraham ? [q.subtotal, q.total] : [];
  const reply = guard(plan.reply, plan.noPrice, amounts).length ? 'Abraham’s team will send the quote. What contact details can the team use?' : plan.reply;
  return NextResponse.json({reply, quote:q?.ok && !q.needs_abraham ? q : undefined, status:'draft_for_maya', sends:false, live:false, model:'scripted', tools:[]});
}
