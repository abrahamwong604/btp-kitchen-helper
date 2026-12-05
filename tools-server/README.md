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
