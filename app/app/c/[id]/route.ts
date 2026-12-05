import { NextResponse } from 'next/server';
import data from '../../../data/classes.json';

// Short class links for texts: /c/649542 -> that class's sign-up page.
const classes: { id: number | string; register_url: string }[] = (data as any).classes ?? data;
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = classes.find(x => String(x.id) === id.replace(/\D/g, ''));
  return NextResponse.redirect(c?.register_url || new URL('/', req.url), 302);
}
