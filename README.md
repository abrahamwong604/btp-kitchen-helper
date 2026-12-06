# Chef on Call by Bow to Plates

**Your chef, after class.** Bow to Plates is a real cooking-class business in Metro Vancouver, run by chef Abraham Wong. Chef on Call keeps the class going at home over text, and the same number handles the business side: it finds classes, quotes team events from the real rate card, and holds every quote until the owner approves it.

> Build it with eve on Vercel, Devin writes the code, Keiki gives it a number.

- Text the agent: **+1 779 625 1378** (Keiki shared line)
- Live web chat: https://btp-chef-on-call.vercel.app

## Architecture
```
Phone (iMessage/SMS) --> Keiki agent (one number) --+
Web chat (Next.js on Vercel) -----------------------+--> Brain: eve app (eve/) / AI SDK route (app/lib/brain.ts)
                                                     |       model via Vercel AI Gateway (OIDC, no key in code)
                                                     |       tools: find_classes, quote_private_class, send_deposit_link (approval: always)
                                                     +--> Devin tools server (tools-server/, branch devin/*): classes, quote, check-reply
Owner (Abraham) <-- approve card on the web, or text "YES Q-XXXXXX" --> /api/approve, /api/sms
```

| Path | What |
|---|---|
| `eve/` | The eve application: `agent/instructions.md`, `agent/tools/*` (quote with taken-date failure, deposit link gated by `approval: always()`), `agent/channels/eve.ts` |
| `app/` | Next.js app on Vercel: one-screen chat, owner Approve/Decline card, `/api/chat`, `/api/approve`, `/api/sms` (text path for Keiki), `/deposit/[id]` demo page |
| `app/data/` | Public class list, rate card, cooking tips, demo private-class calendar |
| `tools-server/` (Devin) | Devin's BTP tools server (classes, quote, check-reply), live as `btp-devin-tools` on Vercel and called by the Keiki agent. Code: [PR #2](https://github.com/abrahamwong604/btp-kitchen-helper/pull/2), branch `devin/1796493909-tools-server` |

## Approvals (human in the loop)
- Every private or team quote is created with status `pending_owner_approval`. Nothing is sent to the client until Abraham approves.
- Approve on the web card, or by text: `YES Q-ABC123` / `NO Q-ABC123` to `/api/sms`. In eve, `send_deposit_link` uses `approval: always()`, so the run pauses durably until he answers.
- Private chef, allergies, schools and groups over 40 always go to Abraham.

## Failure handling
- **Date taken**: the quote tool returns `date_taken` with three nearby open dates. The agent says so and offers them.
- **Guardrails**: every reply is checked for prices that are not on the rate card, the word "Cantonese", venue or address names and health claims. A failing draft is rewritten once, then refused.
- **Model down / no credit**: the chat falls back to a deterministic engine (same quote and approval code) and the UI labels it "Scripted fallback".
- **Unknown quote id or double approval**: `/api/approve` returns 404 or 409 with a plain message.

## Run it
```
cd app && npm install && npm run build && npm start      # web + API, needs AI Gateway (OIDC on Vercel, or AI_GATEWAY_API_KEY locally)
cd eve && npm install && npm run dev                     # eve agent: POST /eve/v1/session
```
Deploy: see `DEPLOY_VERCEL.md` in the project notes (Vercel `create_deployment`, project `btp-chef-on-call`).

## Built with
Keiki (number, agent, handoffs), eve + Vercel AI Gateway (brain, approvals), Devin (tools server).

---

# btp-kitchen-helper

Customer-facing agent for Bow to Plates (BTP), a Vancouver cooking-class business run by chef Abraham Wong. One agent, three jobs: AI chef (cook with me), class concierge (real classes, prices from the rate card, sign-up links), and chef on demand / private events (quote for 10-20 people; private chef price is set by Abraham).

## For Devin: do Plan A
The agent already lives in Keiki: **Bow to Plates Kitchen Helper**, agent id `bdb74285-f4a1-4cc4-82d6-ce6dac0cff60` (Keiki org BTP). Your job is Plan A: build the BTP tools server that this agent calls. The full task is in [`DEVIN_PLAN_A.md`](DEVIN_PLAN_A.md) (also posted as the GitHub issue). Put the code in a new `tools-server/` folder. Read `SPEC.md` and `SYSTEM_PROMPT.md` first.

Hard rules (all code, tests and copy): never call BTP food "Cantonese"; never show a venue, centre name or address; prices only from `knowledge/rate_card.md` and `knowledge/quote_table.md`; no deposit dollar amounts until Abraham confirms; private chef price is UNKNOWN (Abraham sets it); no health claims; no real customer names or emails; no secrets in the repo; nothing is sent, paid, posted or deployed by the code.

## What is in the repo
| Path | What |
|---|---|
| `DEVIN_PLAN_A.md` | The task for Devin (tools server for Keiki) |
| `DEVIN_PROMPT.md` | Longer original prompt. Plan A at the top; Plan B (standalone web chat) is the fallback. Deposit amounts in it are superseded: none yet. |
| `SPEC.md`, `SYSTEM_PROMPT.md`, `DEMO_SCRIPT.md` | Architecture, agent rules, 3-minute demo and test chats |
| `KEIKI_SETUP.md`, `KEIKI_AGENT_PROMPT_DEPLOYED.md` | How the Keiki agent was set up, and the prompt deployed to it |
| `knowledge/` | classes (snapshot Dec 5 2026), rate card, quote table, private offers, FAQ, cooking tips |
| `app/` | Next.js demo chat. Works with no AI key via a scripted engine. See `app/README.md`. |

## Run the demo app locally
```
cd app && npm install && npm test && npm run dev
```
Leads save to `app/data/leads.json` (git-ignored). Admin view: `/admin` (set `ADMIN_KEY` in production).


## How we built it

- Keiki: one agent on one number, with specialist skills behind it (Keiki agent group), knowledge docs, escalations to the Handoffs queue, and the free shared iMessage line.
- Devin: BTP tools server PR #2: classes, quote, check-reply; 27 tests.
- eve: the agent runtime, live on Vercel.
- Vercel: hosting.

## Approvals & failure handling
- Human approval: the agent never books, confirms or invoices. Private, team, school and chef-on-demand requests, refunds and unknown prices go to Abraham's team to approve. Quotes are "from" prices; a 50% deposit holds the date once the team confirms.
- Failures: unknown date or class -> says so and offers a real one; broken sign-up link or a lookup it can't do -> says so, never guesses, hands off; off-topic -> one friendly line, back to cooking. Guards block venues, addresses and made-up prices.

## How the 4 tools fit (Keiki × eve × Devin × Vercel)

You text the chef on iMessage. **Keiki** runs that line and the conversation: it holds the chef's voice and rules, remembers you, and decides which tool to call. For a dinner plan or a class quote it calls our **eve** agent (`eve/`, live at `btp-chef-eve.vercel.app`). eve runs the typed tools (`plan_dinners` builds 3 dinners from one shop with an aisle-sorted list; `quote_private_class` checks the calendar and offers open dates when one is taken), and eve traces every call. For prices, eve calls the tools server **Devin** built (`btp-devin-tools`). That server does the rate-card maths, the guard checks, recipe links, allergy memory and the owner approval-by-text flow, where Abraham texts YES plus his code and only then does the deposit link go out. **Vercel** hosts all three services (eve agent, Devin's tools, and the backup web chat) and routes model calls through AI Gateway. A real text goes iMessage → Keiki → eve on Vercel → Devin's tools → back to your phone in seconds.

## Chef on Call product flow

In default test mode, the chat gathers an enquiry, checks live class listings or private runtime rates, and prepares a quote and lead handoff for Maya. Allergy notes go to pantry memory and the handoff. The desk applies the commitment trade and start-price floor; exceptions go to Abraham. Customer-facing output is a draft: no messages are sent and no payments are taken. Abraham approves bookings and payments before live action. See [the desk guide](app/DESK.md), [Keiki draft](keiki/PROMPT_DRAFT.md), [tool mappings](keiki/TOOLS.md), and [go-live checklist](GO_LIVE.md).
