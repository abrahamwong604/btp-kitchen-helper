import { loadRates } from '../../../../lib/desk/rates';
export async function GET(request: Request) {
  if (!process.env.DESK_KEY) return Response.json({ error: 'desk_not_configured' }, { status: 503 });
  if (request.headers.get('x-desk-key') !== process.env.DESK_KEY) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const rates = await loadRates();
  if (!rates) return Response.json({ error: 'rates_not_configured' }, { status: 503 });
  return Response.json({ offers: Object.entries(rates.offers).map(([key, offer]) => ({ key, label: offer.label })) });
}
