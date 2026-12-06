import { POST as chat } from '../chat/route';
export const runtime = 'nodejs';
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (typeof body.text !== 'string' || !body.text.trim()) return Response.json({error:'text required'}, {status:400});
  const history = Array.isArray(body.history) ? body.history : [];
  return chat(new Request(req.url, {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({messages:[...history, {role:'user',content:body.text}]})}));
}
