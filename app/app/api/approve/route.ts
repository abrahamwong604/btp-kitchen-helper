export async function POST() { return Response.json({error:'draft_only', message:'Quotes remain drafts for Maya.'}, {status:403}); }
export async function GET() { return Response.json({error:'draft_only'}, {status:403}); }
