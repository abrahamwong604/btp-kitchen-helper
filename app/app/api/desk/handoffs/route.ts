import { NextResponse } from 'next/server';
import { buildHandoff, listHandoffs, saveHandoff } from '../../../../lib/handoff';
function authorized(req:Request) { return !!process.env.DESK_KEY && req.headers.get('x-desk-key') === process.env.DESK_KEY; }
export async function GET(req:Request) { if(!authorized(req)) return NextResponse.json({error:'unauthorized'},{status:401}); return NextResponse.json(await listHandoffs()); }
export async function POST(req:Request) { if(!authorized(req)) return NextResponse.json({error:'unauthorized'},{status:401}); const b=await req.json(); if(typeof b.enquiry !== 'string') return NextResponse.json({error:'enquiry required'},{status:400}); const h=buildHandoff({source:'desk', enquiry:b.enquiry, contact:b.contact, quote_result:b.quote_result, draft_text:b.draft_text, allergies:b.allergies}); await saveHandoff(h); return NextResponse.json(h); }
