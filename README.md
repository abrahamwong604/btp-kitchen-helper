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

- Keiki: the live agent, its knowledge docs, 11 test chats, and the free shared iMessage line.
- Devin: BTP tools server: classes, quote, check-reply.
- Claude Code: connected to the Keiki and Devin MCP servers (BTP org) to drive agent changes from the terminal.
- Codex: this web app made deploy-ready.
- Vercel: hosting.

## Approvals & failure handling
- Human approval: the agent never books, confirms or invoices. Private, team, school and chef-on-demand requests, refunds and unknown prices go to Abraham's team to approve. Quotes are "from" prices; a 50% deposit holds the date once the team confirms.
- Failures: unknown date or class -> says so and offers a real one; broken sign-up link or a lookup it can't do -> says so, never guesses, hands off; off-topic -> one friendly line, back to cooking. Guards block venues, addresses and made-up prices.
