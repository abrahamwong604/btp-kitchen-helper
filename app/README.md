# Bow to Plates kitchen helper

A phone-first demo using Next.js 15, the App Router and TypeScript. No account or AI key is needed for guided mode.

## Run

```sh
npm install
npm run dev
npm test
npm run build
npm start
```

Open http://localhost:3000. The local admin view is at `/admin`. Set `ADMIN_KEY` and use `/admin?key=YOUR_KEY` in production; if the key is unset, production denies access. The same rule applies to `/api/leads`.

## Configuration

Copy `.env.example` to `.env.local` and fill only the values you need. Keep it private. For Vercel AI Gateway, set `AI_GATEWAY_API_KEY` in your environment; optionally set `LLM_MODEL` (default `anthropic/claude-sonnet-4.5`). Alternatively set `LLM_API_KEY` and `LLM_BASE_URL`, or use `XAI_API_KEY` or `OPENAI_API_KEY`. All model calls happen on the server. `DEMO_TODAY` overrides the date for class filtering, and `BTP_LEADS_FILE` overrides the local lead file for testing.

Routing, class selection, quotes, slot collection, safety rules and lead storage are deterministic. When a key is configured, an AI model can phrase cooking replies; the server computes facts and applies the same guards to all replies. Other replies retain deterministic wording to preserve commitments and questions. The footer shows the mode.

Leads are stored in `data/leads.json`, created on first save and ignored by Git. On Vercel they are stored in a temporary directory, which is ephemeral and not shared reliably across instances; use a persistent database before relying on leads in production. Requests are saved only, not emailed or texted.

## Vercel

Import the repository into Vercel, optionally configure `ADMIN_KEY` and AI environment variables in the project settings, and deploy with the default Next.js build settings. The data directory is included in server output tracing. This demo uses in-memory rate limiting, which is per instance and resets on restart; production should use a shared rate limiter.

## How we built it

- Keiki: the live agent, its knowledge docs, 11 test chats, and the free shared iMessage line.
- Devin: BTP tools server: classes, quote, check-reply.
- Claude Code: connected to the Keiki and Devin MCP servers (BTP org) to drive agent changes from the terminal.
- Codex: this web app made deploy-ready.
- Vercel: hosting.

## Approvals & failure handling
- Human approval: the agent never books, confirms or invoices. Private, team, school and chef-on-demand requests, refunds and unknown prices go to Abraham's team to approve. Quotes are "from" prices; a 50% deposit holds the date once the team confirms.
- Failures: unknown date or class -> says so and offers a real one; broken sign-up link or a lookup it can't do -> says so, never guesses, hands off; off-topic -> one friendly line, back to cooking. Guards block venues, addresses and made-up prices.
