import {NextResponse} from 'next/server';
import {smartEnabled} from '../../../lib/llm';
export function GET(){return NextResponse.json({smart:smartEnabled()});}
