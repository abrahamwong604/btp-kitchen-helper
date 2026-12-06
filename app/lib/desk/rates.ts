import { readFile } from 'node:fs/promises';
import { z } from 'zod';

const money = z.number().finite().nonnegative();
const offerSchema = z.object({ label: z.string().min(1), unit: z.string().min(1), unit_plural: z.string().min(1), price: money.optional(), flat_price: money.optional(), covers_units: z.number().int().nonnegative().optional(), min_units: z.number().int().nonnegative().nullable(), max_units: z.number().int().nonnegative().optional(), start_price: money.nullable(), extra_person_price: money.optional(), price_wording: z.string().optional(), terms: z.string().optional(), grandfathered: z.boolean().optional(), open_question: z.string().optional() }).refine(o => (o.flat_price !== undefined && o.covers_units !== undefined) || (o.flat_price === undefined && o.price !== undefined)).refine(o => o.max_units === undefined || o.min_units === null || o.max_units >= o.min_units);
export const ratesSchema = z.object({ version: z.string(), gst_rate: z.number().finite().min(0).max(1), deposit_pct: z.number().finite().min(0).max(100), max_auto_discount_pct: z.number().finite().min(0).max(100), offers: z.record(z.string(), offerSchema) });
export type RatesConfig = z.infer<typeof ratesSchema>;
export async function loadRates(): Promise<RatesConfig | null> {
  try {
    const raw = process.env.BTP_RATES_JSON ?? (process.env.BTP_RATES_FILE ? await readFile(process.env.BTP_RATES_FILE, 'utf8') : undefined);
    if (!raw) return null;
    const result = ratesSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch { return null; }
}
