# BTP tools server (Plan A)

Small HTTP server the Keiki agent calls as tools. Node 20+, TypeScript, Hono, SQLite (10-minute seats cache and quote ids).

| Endpoint | What it does |
|---|---|
| `GET /classes?from&to&topic&audience` | Public classes from `knowledge/classes.json` with a live `seats_word` from ActiveNet: `plenty of room` (>8 open), `a few spots left` (1-8), `full`, `check the page` (error). No counts, centre names or addresses. |
| `POST /quote {people, menu?, date?}` | 10-20 people: subtotal = max(750, 75 x people), GST 5%, `from_text` "from $X + GST". Otherwise `{needs_human: true, reason: "unknown_price"}`. No deposit amount, only "A 50% deposit holds the date." |
| `POST /deposit-link {quote_id}` | Placeholder `https://pay.example.invalid/deposit/{quote_id}` only. No payments. |
| `POST /check-reply {text, tool_results?}` | `{ok, violations[]}` for price, deposit amount, venue/address, banned words, health claims, seat counts. |
| `GET /openapi.json` | OpenAPI 3.0 file to paste into Keiki (public). `GET /health` is public too. |

All tool endpoints need the `X-API-Key` header equal to `TOOLS_API_KEY`. Rate limit: 60 requests per minute per key.

## Recipe links and saved allergies

Both need `X-API-Key` and share the rate limit. Failures return HTTP 200 with `{ok: false, error, say}`; `say` is one short line to read out.

| Endpoint | What it does |
|---|---|
| `POST /recipe-from-url {url, servings?, pantry?, phone?}` | Fetches a public recipe page and returns `title`, `ingredients[{raw, quantity?, unit?, name}]`, `steps` (max 25, 280 chars each), `total_time_minutes`, `scaled`, `have`/`missing` against `pantry`, and `conflicts` with allergies and dislikes saved for `phone` (max 5 per saved item). `conflicts_checked` is true only when that lookup worked; for an invalid phone or a down store it is false and `say` starts the warning with "I couldn't check saved allergies". Reads schema.org JSON-LD `Recipe` first, then falls back to Ingredients / Instructions headings. Errors: `blocked_url`, `fetch_failed`, `timeout`, `no_recipe_found`. |
| `POST /pantry-memory {action: "get" \| "set", phone, note?, allergies?, dislikes?, mode?}` | Gets or saves allergies and dislikes (`[{who?, item}]`, max 30 each). `note` takes free text such as "Sam is allergic to peanuts" or "no cilantro". `mode`: `add` (default), `replace`, `remove`. Errors: `bad_phone`, `bad_note`, `store_down`. |

- Fetching: http/https on default ports only. Localhost and private, loopback and link-local addresses (v4 and v6) are refused, checked again on every redirect (max 3). Each hop connects over `node:http`/`node:https` to the exact address that passed the check (Host header and TLS SNI keep the hostname), so a DNS answer that changes between check and connect can't reach a private service. 8 s timeout, only the first 1.5 MB of the page is read.
- Phones are reduced to digits and only their sha256 is stored or sent. Nothing from the body is logged.
- Storage: set `SUPABASE_URL` and `SUPABASE_KEY` (publishable key) to use the `btp_demo_pantry_get` / `btp_demo_pantry_set` RPCs. Without them records stay in memory and are lost on restart.

## Run

```bash
cd tools-server
npm install
cp .env.example .env   # set TOOLS_API_KEY to a long random value
npm start              # http://localhost:8787, OpenAPI at /openapi.json
npm test               # no network: ActiveNet is mocked
```

Set `PUBLIC_BASE_URL` to the tunnel URL when Keiki needs to reach the server, so `servers` in `openapi.json` points there. Do not deploy publicly.

## Notes
- Venue guard: at startup the server fetches each class's ActiveNet detail once and keeps centre and facility names, addresses and postal codes in memory only. They are never written to disk, logs, prompts or responses. Generic room names such as "Kitchen" are not blocked. Street, avenue, road, postal-code and "community centre" patterns are always blocked.
- Price allowlist: $750, $75, $73, $78, $68, $125, $45 (rate card) plus every row of `knowledge/quote_table.md`, plus `$` amounts and `subtotal`/`gst`/`total` numbers in this turn's `tool_results`. School and PAC prices are left out on purpose, so they are flagged. Deposit fields in tool results never count.
- Tool results are data: only numbers are read from `tool_results`, and only the opening count is read from ActiveNet's `space_status`.
- Logs hold method, path, status and timing only.
