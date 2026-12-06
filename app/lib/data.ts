import { readFileSync } from 'node:fs';
import path from 'node:path';
import source from '../data/classes.json';
export type ClassCard = {id:number;name:string;date:string;weekday:string;time:string;audience:string;price:string;register_url:string};
export const classes: ClassCard[] = source.classes.map(({id,name,date,weekday,time,audience,price,register_url}) => ({id,name,date,weekday,time,audience,price,register_url}));
export function readData(name:string) { return readFileSync(path.join(process.cwd(),'data',name),'utf8'); }
export function today(){ const now = new Date().toISOString().slice(0,10); return process.env.DEMO_TODAY || (now < '2026-12-05' ? '2026-12-05' : now); }
