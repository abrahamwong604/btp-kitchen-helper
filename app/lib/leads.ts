import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import type {Message,State} from './engine';
export const temporary=()=>!!process.env.VERCEL;
export const leadPath=()=>process.env.BTP_LEADS_FILE || (temporary()?path.join(os.tmpdir(),'btp-leads.json'):path.join(process.cwd(),'data','leads.json'));
export async function readLeads():Promise<Record<string,unknown>[]> {try {const x=JSON.parse(await fs.readFile(leadPath(),'utf8'));return Array.isArray(x)?x:[];}catch{return [];}}
let queue:Promise<void>=Promise.resolve();
export async function saveLead(state:State, messages:Message[]){const lead={id:randomUUID(),createdAt:new Date().toISOString(),kind:state.kind,people:state.people??null,date:state.date??null,dishes:state.dishes??null,place_type:state.place_type??null,name:state.name??null,contact:state.contact??null,notes:JSON.stringify({notes:state.notes,backup:state.backup,school:state.school,grade:state.grade,allergies:state.allergies}),transcript:messages.slice(-12),status:'new'}; const work=queue.then(async()=>{const list=await readLeads();list.push(lead);await fs.mkdir(path.dirname(leadPath()),{recursive:true});await fs.writeFile(leadPath(),JSON.stringify(list,null,2));}); queue=work.catch(()=>{});await work;}
export function authorized(key:string|null){return process.env.ADMIN_KEY ? key===process.env.ADMIN_KEY : process.env.NODE_ENV!=='production';}
