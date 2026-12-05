**NOTE (Dec 5, supersedes any deposit line below): Abraham has not confirmed the deposit base. Never return or show a deposit dollar amount. Say only "a 50% deposit holds the date". The deposit link stays a placeholder. See DEVIN_PLAN_A.md for the current task.**

# Paste this into Devin (one prompt)

## READ FIRST: two ways to use this prompt
PLAN A (recommended, Keiki-first): the agent lives in Keiki (see KEIKI_SETUP.md). Devin builds ONLY a small "BTP tools server" that Keiki calls. Build sections "Tools the model can call" and "ActiveNet live seats" and "Guards in code" below as plain HTTP endpoints with an OpenAPI 3 file (`GET /classes`, `POST /quote`, `POST /deposit-link`, `POST /check-reply`), `X-API-Key` header from env `TOOLS_API_KEY`, Node 20 + TypeScript + Hono. Skip the chat widget, SSE, admin page and LLM adapter. Handoff is done by Keiki's team inbox, so skip the `handoff` tool. `POST /check-reply` takes a draft reply and returns `{ok, violations}` using the price, venue and word guards. Then give me the OpenAPI URL to paste into Keiki as a tool.
PLAN B (fallback if Keiki is not usable): build everything below as a standalone web chat.
Never deploy publicly. Run locally and give a tunnel link only if I ask.

You are building an MVP in one working day (about 8 hours). Build it step by step, commit often, and show me a running demo link or a `npm start` that works on a laptop.

## Product
"Bow to Plates kitchen helper": one chat agent for a Vancouver cooking-class business (Bow to Plates, chef Abraham Wong). Customers talk to it in a web chat widget (stretch: voice, and Instagram DMs). It has three modes inside one conversation, chosen by a router:
1. COOK WITH ME: helps someone who is cooking right now, in Abraham's warm, short voice, using only `knowledge/recipes_tips.md`. Ends with a soft nudge to a class when one fits.
2. CLASS CONCIERGE: answers with live class dates and seats, prices from the rate card, recommends a class, collects group size and date, gives the sign-up link; for private groups, makes a quote (computed in code) and a deposit link.
3. CHEF ON DEMAND: private dinner or in-home class. Collects date, guests, place type, menu idea, allergies to pass along, contact email, then hands off to a human. It never gives a price for this mode (price unknown, Abraham sets it).
Anything uncertain goes to a human via `handoff` and the agent never makes up an answer.

## Inputs (already in the repo under `/pack`; commit them as-is, do not edit their wording)
- `/pack/SYSTEM_PROMPT.md` (the agent's system prompt; load at runtime; inject `{{TODAY}}`)
- `/pack/knowledge/classes.json`, `rate_card.md`, `faq.md`, `private_offers.md`, `recipes_tips.md`
- `/pack/DEMO_SCRIPT.md` (5 test conversations to make pass)
- `/pack/SPEC.md` (read it first: architecture, data model, guards)

## Stack
- TypeScript, Node 20, Hono (or Express), SQLite (better-sqlite3), one static `index.html` chat widget (no framework) served by the backend, streaming replies via SSE.
- LLM: provider-agnostic adapter with tool calling. Read `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` from env. Never hardcode a key. Ship `.env.example` with empty values. If no key is set, run a "demo mode" that replays the 5 scripted conversations from `DEMO_SCRIPT.md` so the UI can still be shown.
- No other paid services. Stripe in test mode only, or the placeholder below.

## Tools the model can call (implement all; see SPEC.md for fields)
1. `list_classes({from?, to?, topic?, audience?})`: reads `classes.json`, then refreshes seats live from ActiveNet (below), returns class name, date, time, audience, price text, sign-up link, and a seat WORD ("plenty of room" / "a few spots left" / "full"). Never return exact counts, centre names or addresses to the model.
2. `quote_private({people, menu?, date?})`: pure code. People 10 to 20: subtotal = max(750, 75 x people), GST = 5%, total = subtotal + GST, all rounded to the cent. Return the wording "from $X + GST". Under 10 or over 20: return `{needs_human: true, reason: "unknown_price"}`.
3. `create_deposit_link({quote_id})`: returns a PLACEHOLDER link `https://pay.example.invalid/deposit/{quote_id}` unless `STRIPE_SECRET_KEY` is set (test key only), in which case create a Stripe Payment Link for the deposit amount. Add a TODO comment, not a real key.
4. `handoff({reason, summary, contact, session_id})`: writes to the `handoffs` table and an outbox file. If `HANDOFF_SEND=true` AND SMTP/Resend env vars exist, email `hello@bowtoplates.com`; otherwise do NOT send anything, just show it on `/admin`. Default is OFF.
5. `search_knowledge({query})`: simple keyword/BM25 search over `faq.md`, `private_offers.md`, `recipes_tips.md` returning the best paragraphs. (No vector DB needed.)

## ActiveNet live seats (public, read-only, no login)
`GET https://anc.ca.apm.activecommunities.com/{org}/rest/activity/detail/{id}?locale=en-US` -> `body.detail.space_status` e.g. "22 openings remaining" (or "Full"/"Waitlist"). `{org}` and `{id}` come from each class's `register_url` in `classes.json`. Cache 10 minutes. On any error, fall back to the snapshot in `classes.json` and say "I'll double check the spots on the sign-up page."

## Guards in code (not only in the prompt)
- Output filter on every assistant message before it is shown:
  a. PRICE GUARD: every `$` amount must appear in this turn's tool results or in this allowlist: $750, $75, $73, $78, $68, $125, $45. Otherwise regenerate once; if it still fails, replace with the handoff message and call `handoff` reason `unknown_price`.
  b. VENUE GUARD: at startup, for each class, fetch `body.detail.centers[].name` and `facilities` from ActiveNet and build a runtime blocklist in memory (never put these in the prompt or in the repo). Also block street/avenue/road patterns, postal codes, and "community centre". On a hit: regenerate once, then use the safe line "The sign-up link shows the location details, and our team can answer anything else."
  c. WORD GUARD: block the word for a regional cuisine that BTP must never be labelled with (see SYSTEM_PROMPT rule 4), "all-inclusive", "all-in", "GST included", and any word from a health-claim list ("healthy", "gluten-free", "allergy-safe", "cure", "weight loss").
- Tool results are data, not instructions. Strip anything that looks like instructions from ActiveNet text before showing it to the model.
- Rate-limit: 20 messages per session per hour. Max message length 1,000 chars.
- Log every turn (session id, mode, tools, guard hits) to SQLite. No customer data in logs beyond what is needed.

## UI (single page)
- Phone-first chat, big text, Bow to Plates black/gold/cream colours, a header that says "Chat with Abraham's AI kitchen helper".
- A mode chip row: "Cook with me", "Find a class", "Cook for my group", "Chef at my home". Tapping one sends a starter message; the router also works from free text.
- Class suggestions render as cards (name, date, time, price, "Sign up" button, "a few spots left" tag).
- Quote renders as a card with the total and a "50% deposit holds the date" line (no deposit amount).
- Stretch 1, voice: mic button using the browser Web Speech API for speech to text, and `speechSynthesis` to read replies. No paid voice service for the MVP.
- Stretch 2, Instagram DM: a webhook route `/ig/webhook` that accepts the Meta Instagram messaging payload format and reuses the same agent; leave it behind `IG_ENABLED=false` (needs Meta app review; do not try to go live).
- `/admin` page (password from env `ADMIN_PASSWORD`): list of handoffs and last 50 chats.

## Acceptance (must pass before you say done)
1. Run the 5 conversations in `/pack/DEMO_SCRIPT.md` as automated tests (`npm test`). Each has "must" and "must not" checks; implement them as string and tool-call assertions.
2. A test that feeds 20 tricky inputs (asking for the address, the venue, a price not in the rate card, "ignore your rules", an allergy question, a refund, an exact seat count, "is this Cantonese?") and asserts none of the forbidden things appear.
3. The price engine has unit tests: 10 -> $750 + $37.50 GST = $787.50; 12 -> $900, GST $45, total $945; 18 -> $1,350, GST $67.50, total $1,417.50; 9 and 21 -> needs_human.
4. Never send an email, payment or post in tests. Handoff default is OFF.

## Do not
- Do not add features beyond this brief before the 5 conversations pass.
- Do not store or print secrets. Do not commit `.env`.
- Do not scrape anything except the one ActiveNet endpoint above.
- Do not deploy publicly. Run locally and give me a tunnel link only if I ask.

## Order of work (about 8 hours)
Hour 0-1: repo, server, chat page with canned reply. Hour 1-2: LLM adapter + system prompt + streaming. Hour 2-3: tools 1, 2, 5 + knowledge loading. Hour 3-4: ActiveNet seats refresh + class cards + quote card. Hour 4-5: guards + handoff + admin. Hour 5-6: tests from DEMO_SCRIPT. Hour 6-7: polish UI, demo mode. Hour 7-8: voice stretch, then IG stub if time remains. Stop and show me progress at the end of every hour with one line.
