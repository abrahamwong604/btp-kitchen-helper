import { MODEL } from '../../../lib/brain';
export const runtime = 'nodejs';
export async function GET() { return Response.json({ smart: true, brain: 'AI SDK + Vercel AI Gateway (OIDC)', model: MODEL, oidc: !!process.env.VERCEL_OIDC_TOKEN || !!process.env.VERCEL }); }
