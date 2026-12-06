import { z } from 'zod';
import { loadRates } from '../../../../lib/desk/rates';
import { quoteDesk } from '../../../../lib/desk/pricing';
import { buildDraft } from '../../../../lib/desk/draft';
import { deskGuard } from '../../../../lib/desk/guard';
import { guard } from '../../../../lib/guards';
const inputSchema = z.object({ offer: z.string(), units: z.number(), extraPersons: z.number().optional(), discountPct: z.number().optional(), trade: z.string().optional(), firstName: z.string().optional(), eventLine: z.string().optional(), dates: z.array(z.string()).optional() });
export async function GET() { return Response.json({ ok: true, desk: 'quote', configured: !!(await loadRates()) }); }
export async function POST(request: Request) {
  if (!process.env.DESK_KEY) return Response.json({ error: 'desk_not_configured' }, { status: 503 });
  if (request.headers.get('x-desk-key') !== process.env.DESK_KEY) return Response.json({ error: 'unauthorized' }, { status: 401 });
  let input; try { input = inputSchema.safeParse(await request.json()); } catch { return Response.json({ error: 'invalid_input' }, { status: 400 }); }
  if (!input.success) return Response.json({ error: 'invalid_input' }, { status: 400 });
  const rates = await loadRates();
  const quote = quoteDesk(rates, input.data);
  if (!quote.ok || !rates) return Response.json({ ok: false, status: 'draft_for_maya', quote, draft: '', problems: [], date_check: 'maya_to_confirm_on_class_calendar', sends: false });
  const draft = buildDraft(rates, quote, input.data);
  const amounts = [quote.list_subtotal, quote.subtotal, quote.gst, quote.total, quote.deposit_subtotal, quote.deposit_gst, quote.deposit_total, ...(rates.offers[quote.offer].extra_person_price !== undefined ? [rates.offers[quote.offer].extra_person_price!] : [])];
  const problems = [...new Set([...guard(draft, false, amounts), ...deskGuard(draft, amounts)])];
  return Response.json({ ok: problems.length === 0, status: 'draft_for_maya', quote, draft, problems, date_check: 'maya_to_confirm_on_class_calendar', sends: false });
}
