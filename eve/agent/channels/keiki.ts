import { defineChannel, POST, GET } from "eve/channels";

// Keiki bridge: the iMessage chef (Keiki) calls eve tools over HTTPS.
// POST /eve/v1/keiki/tools/:name  { ...tool input }  header x-bridge-key
// Each call is traced by eve as an execute_tool span.
const KEIKI = { attributes: {}, authenticator: "keiki-bridge", principalId: "keiki-imessage-chef", principalType: "service" } as const;

export default defineChannel({
  routes: [
    GET("/eve/v1/keiki/health", async (_req, { describe }) => {
      const d = await describe();
      return Response.json({ ok: true, agent: "btp-chef-on-call-eve", tools: d.tools.map((t: { name: string }) => t.name) });
    }),
    POST("/eve/v1/keiki/tools/:name", async (request, { params, invokeTool }) => {
      const want = process.env.EVE_BRIDGE_KEY;
      if (!want || request.headers.get("x-bridge-key") !== want) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
      const input = await request.json().catch(() => ({}));
      const started = Date.now();
      const r = await invokeTool(params.name, input, { auth: KEIKI });
      const trace = { via: "eve", tool: params.name, ms: Date.now() - started, deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null, request_id: request.headers.get("x-vercel-id") };
      if (r.outcome === "completed") { const out = r.output; return Response.json(out && typeof out === "object" && !Array.isArray(out) ? { ...(out as object), _eve: trace } : { result: out, _eve: trace }); }
      return Response.json({ ok: false, error: r.outcome === "failed" ? r.error.message ?? "failed" : r.reason, _eve: trace }, { status: 200 });
    }),
  ],
});
