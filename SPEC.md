# BTP Kitchen Helper: build spec (Sat Dec 5 2026, Keiki / Devin hackathon)

## Plain summary (5 lines)
1. One text-and-chat helper for Bow to Plates that does three jobs: cooks with a customer, books classes, and takes private chef requests.
2. It talks in Abraham's warm voice, says it is an AI, and uses only your real classes, prices and tips.
3. It answers in seconds, so a warm lead is never left waiting four hours again.
4. It never guesses: price not in the rate card, school quote, allergy, address, refund means it passes the chat to our team.
5. Keiki runs the agent and the chat. Devin builds the two extras Keiki lacks: live seats and a deposit link.

## 1. Architecture
```
Customer (iMessage / WhatsApp / test chat / later IG DM)
        |
   KEIKI  (agent: instructions + knowledge files + memory + team inbox handoff)
        |  calls tools over HTTP (OpenAPI)
        v
BTP TOOLS SERVER (Devin, Plan A)           ActiveNet public REST (read only)
  GET  /classes   ------------------------> /rest/activity/detail/{id}
  POST /quote     (code: price maths)
  POST /deposit-link (Stripe test link or placeholder)
  POST /check-reply (price, venue, word guards)
        |
   Handoff = Keiki team inbox  (+ email to hello@bowtoplates.com)
```
Plan B (standalone): same tools server plus a web chat widget, an LLM adapter and an admin page (DEVIN_PROMPT.md).

## 2. Router and the three modes
One agent, one thread. Router = the first intent in the message (cook, class, group, school, chef, other). If two, do them one at a time.

| Mode | Trigger | Flow | Ends with |
|---|---|---|---|
| Cook with me | "dough is sticky", "how long do I steam" | answer from recipes_tips (Tier A or C) -> ask what they see -> next tip | soft nudge to a matching class, or handoff if not in knowledge |
| Class concierge | "any class for...", "kids", "dates" | ask who and when -> `/classes` -> recommend 1 class (date, time, price, seat word) -> sign-up link | link; or private route below |
| Private group | 10 to 20 people, office, birthday | ask people, date, menu -> `/quote` -> say "from $X + GST", deposit 50% -> team confirms date -> `/deposit-link` after customer says go | deposit link (placeholder until Stripe is approved) |
| School / PAC | school, PAC, students, kids at school | private schools and PACs only: collect school, grade, students or families, dates, email | handoff, NO price |
| Chef on demand | "cook at my home", "private dinner" | collect date + backup, guests, home/office, menu idea, allergies to pass on, email | handoff, "Abraham confirms the price", NO number |
| Anything unsure | allergy, address, refund, will-it-run, upset | stop deciding | handoff with reason |

## 3. Tools (fields)
- `GET /classes?from&to&topic&audience` returns `[{id,name,date,weekday,time,audience,price_text,register_url,seats_word}]`. `seats_word` is `plenty of room` (>8 open), `a few spots left` (1-8), `full` (0), `check the page` (error). Never counts, never centre names.
- `POST /quote {people, menu?, date?}` returns `{from_text, subtotal, gst, total, deposit}` for 10 to 20 people; otherwise `{needs_human:true, reason:"unknown_price"}`. Maths with 2-decimal rounding (see knowledge/quote_table.md for expected values).
- `POST /deposit-link {quote_id}` returns `https://pay.example.invalid/deposit/{quote_id}` unless a Stripe TEST key is set in env, then a Payment Link for the deposit. Real money stays OFF until Abraham says yes.
- `POST /check-reply {text, tool_results}` returns `{ok, violations[]}`. Checks: every `$` amount appears in tool results or the allowlist {$750,$75,$73,$78,$68,$125,$45}; runtime venue blocklist from ActiveNet `centers[]`/`facilities` (never stored in files or prompts) plus street/postal patterns; banned words (the regional cuisine label, "all-inclusive", "all-in", "GST included", health-claim words).
- ActiveNet: `GET https://anc.ca.apm.activecommunities.com/{org}/rest/activity/detail/{id}?locale=en-US` -> `body.detail.space_status`. Same data the seats script `/workspace/shared/marketing/seats/btp_seats_live.py` uses. Cache 10 min. Fallback on error: seats_word `check the page`.
- Handoff payload (Keiki inbox or email): `{reason, summary, contact, mode, transcript_link}`. Reasons: unknown_price, school_or_pac, allergy_or_health, address_or_venue, refund_or_policy, will_it_run, angry_or_urgent, not_sure, chef_on_demand. Email to hello@bowtoplates.com stays OFF unless Abraham turns it on.

## 4. Data model (SQLite, Plan A needs only the first two)
- `class_cache(id, name, date, time, audience, price_text, register_url, seats_word, fetched_at)`
- `quotes(id, people, subtotal, gst, total, deposit, created_at)`
- Plan B adds: `sessions(id, channel, mode, created_at)`, `messages(id, session_id, role, text, tool_calls, guard_hits, ts)`, `handoffs(id, session_id, reason, summary, contact, sent, ts)`, `leads(id, session_id, kind, people, date, email, status)`.
- Demo data uses made-up names only (see DEMO_SCRIPT.md). No real student or client names or emails anywhere.

## 5. Guardrails (apply to every mode)
Never "Cantonese" (Hong Kong dishes OK); never a venue, centre or address; prices only from the rate card; school and PAC prices never stated in chat; private schools and PACs only; no health claims; no card details in chat; nothing sent, posted or paid by the agent without a person's approval; AI disclosed in the first message; no Square, no out-of-area city names.

## 6. Build order (about 8 hours, Plan A)
| Hours | Do | Done when |
|---|---|---|
| 0:00-0:30 | Keiki: create agent, paste KEIKI_SETUP.md blocks, upload 6 knowledge files | Test chats 1 and 2 reply well |
| 0:30-1:15 | Run test chats 3 to 7; fix wording in instructions | All 7 pass the must/must-not list |
| 1:15-2:30 | Devin: tools server skeleton, `/classes` with live ActiveNet | seats_word correct vs the sign-up page |
| 2:30-3:15 | `/quote` with unit tests (10 -> $787.50, 12 -> $945, 18 -> $1,417.50; 9 and 21 -> needs_human) | tests green |
| 3:15-4:00 | `/deposit-link` placeholder, `/check-reply` guards | guard tests green |
| 4:00-4:45 | Connect tools to Keiki (OpenAPI URL), rerun tests 2, 3 | quote and seat words appear in chat |
| 4:45-5:30 | Keiki handoff: confirm team inbox gets summary + reason | handoff visible |
| 5:30-6:30 | Demo rehearsal with DEMO_SCRIPT.md, trim replies to text length | 3-minute run, no wrong facts |
| 6:30-8:00 | Stretch: voice note / phone call, IG DM channel, Apple Pay (needs Abraham's yes) | only if time |

## 7. Unknowns Abraham must decide (also on the Page)
1. PRIVATE CHEF / IN-HOME DINNER PRICE: unknown, Abraham to set. Agent never quotes it.
2. Private groups under 10 (parties minimum is open in the rate card): agent hands off.
3. Deposit base: 50% of the total with GST (as built) or of the subtotal.
4. Tier C cooking tips and the 74 C / 71 C safe-temperature lines: your read before the demo.
5. Deposit: real Stripe link / Apple Pay in the thread, or the team sends the request. Default: team sends, no money by the agent.
6. Real handoff emails to hello@bowtoplates.com: default OFF.
7. Roast duck masterclass date, Valentine dinner unit (per person or per pair).
8. Buy an iMessage line (Keiki charges): default NO, use the free shared line.
9. Say "AI helper" in the first message: built in. Change only if you decide.

## 8. Source facts (checked Dec 5 2026)
Rate card /workspace/shared/btp_rate_card.md; bowtoplates.com/llms.txt (private "from $750 + GST for 10", windows Dec 1-23 and Jan 4-Feb 14, packages); live ActiveNet pulls for 29 classes; /workspace/shared/marketing/ig_1205/README.md for Dec 8, 20, 22 facts. The bowtoplates.com/private-events page renders in JavaScript and could not be read here, so the "$750 for 10" fact was verified from llms.txt and the rate card instead.
