import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
export type HandoffInput = { source:'web'|'imessage'|'desk'; enquiry:string; contact?:Record<string,string>; quote_result?:unknown; draft_text?:string; allergies?:string };
export function buildHandoff(input:HandoffInput) { return {...input, id:randomUUID(), created_at:new Date().toISOString(), status:'draft_for_maya' as const, sends:false as const}; }
export type Handoff = ReturnType<typeof buildHandoff>;
const file = () => process.env.BTP_HANDOFF_FILE || join(tmpdir(),'btp-handoffs.json');
const endpoint = () => `${process.env.SUPABASE_URL!.replace(/\/$/,'')}/rest/v1/${encodeURIComponent(process.env.BTP_HANDOFF_TABLE || 'chef_handoffs')}`;
const headers = () => ({apikey:process.env.SUPABASE_KEY!, Authorization:`Bearer ${process.env.SUPABASE_KEY!}`, 'Content-Type':'application/json'});
export async function listHandoffs():Promise<Handoff[]> { if (process.env.SUPABASE_URL && process.env.SUPABASE_KEY) { const r=await fetch(endpoint()+'?status=eq.draft_for_maya',{headers:headers()}); if(!r.ok) throw new Error('handoff store unavailable'); return r.json(); } try { return JSON.parse(await readFile(file(),'utf8')); } catch(e:any) { if(e.code==='ENOENT') return []; throw e; } }
export async function saveHandoff(h:Handoff):Promise<void> { if(process.env.SUPABASE_URL && process.env.SUPABASE_KEY) { const r=await fetch(endpoint(),{method:'POST',headers:headers(),body:JSON.stringify(h)}); if(!r.ok) throw new Error('handoff store unavailable'); return; } const all=await listHandoffs(); all.push(h); await writeFile(file(),JSON.stringify(all,null,2),{mode:0o600}); }
