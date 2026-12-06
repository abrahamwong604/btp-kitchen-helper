import { mkdtemp, writeFile, readFile, readdir, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { getListingsWithSource } from '../app/lib/listings';
import { POST } from '../app/app/api/chat/route';
import { loadRates } from '../app/lib/desk/rates';
import { quoteDesk } from '../app/lib/desk/pricing';
import { buildDraft } from '../app/lib/desk/draft';
import { deskGuard } from '../app/lib/desk/guard';
import { buildHandoff } from '../app/lib/handoff';
import { applyDiscountWithFloor } from '../eve/agent/lib/floor';
import { MemoryPantryStore, parseNote } from '../tools-server/src/pantry';
import { createApp } from '../tools-server/src/app';

async function main() {
  if (process.env.BTP_MODE === 'live') throw new Error('Demo refuses live mode');
  const arg = (name:string) => { const i=process.argv.indexOf(name); if(i<0) return undefined; if(!process.argv[i+1] || process.argv[i+1].startsWith('--')) throw new Error(`Missing ${name} value`); return process.argv[i+1]; };
  const enquiry=arg('--enquiry') ?? "Hi, we're 12 adults from our office and want a hands-on cooking team event on Jan 19 evening. One person has a peanut allergy. Another place quoted us less, can you do better if we pay the deposit today?";
  const people=Number(enquiry.match(/\b(\d+)\s*(?:adults|people|persons|guests|participants)\b/i)?.[1] ?? 0);
  const temp=await mkdtemp(join(tmpdir(),'btp-demo-')); process.env.BTP_HANDOFF_FILE=join(temp,'chat.json');
  console.log('\n(a) Listings'); const listings=await getListingsWithSource(); console.log(`Count: ${listings.listings.length}; snapshot fallback: ${listings.fallback}`); listings.listings.filter(x=>x.start>=new Date().toISOString()).sort((a,b)=>a.start.localeCompare(b.start)).slice(0,3).forEach(x=>console.log(`${x.name} — ${x.start.slice(0,10)}`));
  console.log('\n(b) Chat draft'); const request = new Request('http://localhost/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:enquiry}]})}); const url=arg('--url'); const response=url ? await fetch(`${url.replace(/\/$/,'')}/api/chat`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:enquiry}]})}) : await POST(request); if(!response.ok) throw new Error(`Chat failed: ${response.status}`); console.log((await response.json()).reply);
  console.log('\n(c) Desk quote and draft'); const rates=await loadRates(); const list=quoteDesk(rates,{offer:'team',units:people}); const trade=quoteDesk(rates,{offer:'team',units:people,discountPct:10,trade:'deposit paid today'}); let draft="Hi there,\n\nThanks for reaching out. Abraham's team will send the quote and confirm the details.\n\nWarmly,\nAbraham\n\nAbraham Wong\nBow to Plates\nAs seen on CBC Vancouver, CityNews and OMNI TV";
  if(rates && list.ok && trade.ok) { console.log(`Group: ${people}; list: ${list.text.list_subtotal}; trade: ${trade.text.subtotal}; floor applied: ${trade.floor_applied}; owner review: ${trade.needs_abraham}`); draft=buildDraft(rates,trade,{trade:'deposit paid today'}); const amounts=[trade.list_subtotal,trade.subtotal,trade.gst,trade.total,trade.deposit_subtotal,trade.deposit_gst,trade.deposit_total,...(rates.offers.team.extra_person_price === undefined ? [] : [rates.offers.team.extra_person_price])]; if(deskGuard(draft,amounts).length) throw new Error('Draft failed guard'); } else console.log('Quote unavailable; Abraham’s team will send the quote.');
  console.log('\n(d) Eve floor'); if(rates && list.ok && trade.ok && rates.offers.team.start_price !== null && !trade.needs_abraham) { const floor=applyDiscountWithFloor(list.list_subtotal,10,rates.offers.team.start_price); console.log(`Subtotal: ${floor.subtotal}; floor applied: ${floor.floorApplied}; agrees: ${floor.subtotal===trade.subtotal && floor.floorApplied===trade.floor_applied}`); } else console.log('Not available or requires owner review.');
  console.log('\n(e) Pantry'); if(/allerg/i.test(enquiry)) { const store=new MemoryPantryStore(); const parsed=parseNote(enquiry); await store.set('demo',parsed); console.log(JSON.stringify(await store.get('demo'))); } else console.log('No allergy mentioned.');
  console.log('\n(f) Demo deposit'); const id='q_0000000000000000'; const app=createApp({apiKey:'demo',classes:{} as never,db:{quoteExists:(value:string)=>value===id} as never,venues:{} as never,allowlist:new Set(),log:()=>{}}); const dep=await app.request('/deposit-link',{method:'POST',headers:{'content-type':'application/json','x-api-key':'demo'},body:JSON.stringify({quote_id:id})}); if(!dep.ok) throw new Error('Deposit demo failed'); console.log(JSON.stringify(await dep.json()));
  console.log('\n(g) Handoff'); const handoff=buildHandoff({source:'imessage',enquiry,quote_result:trade.ok?trade:undefined,draft_text:draft,allergies:/allerg/i.test(enquiry)?enquiry:undefined}); const input=join(temp,'handoffs.json'), ledger=join(temp,'ledger.csv'), drafts=join(temp,'drafts'); await writeFile(input,JSON.stringify([handoff])); console.log(`Draft handoff: ${handoff.id}`);
  console.log('\n(h) Maya ledger'); const args=['../scripts/maya_handoff.py','--from-file',input,'--ledger',ledger,'--drafts-dir',drafts]; try { await access('/workspace/jev_gate/gate.py'); args.push('--jev-cmd','python3 /workspace/jev_gate/gate.py'); } catch {} console.log(execFileSync('python3',args,{encoding:'utf8'}).trim()); console.log((await readFile(ledger,'utf8')).trim()); const files=await readdir(drafts); console.log('Draft body:\n'+await readFile(join(drafts,files[0]),'utf8')); console.log('SENDS: none');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
