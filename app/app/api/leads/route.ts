import {NextResponse} from 'next/server';
import {authorized,readLeads,temporary} from '../../../lib/leads';
export async function GET(req:Request){if(!authorized(new URL(req.url).searchParams.get('key')))return NextResponse.json({error:'Unauthorized'},{status:401});return NextResponse.json({leads:(await readLeads()).reverse(),temporary:temporary()});}
