# Keiki tool draft

Mappings are for configuration review, not a deployed tool registry. Routes may change; see `tools-server/src/app.ts`, `tools-server/src/extra-routes.ts`, and `eve/agent/tools/` for the current contracts. Tool calls and customer-facing text remain drafts in test mode. Never pass locations through to output.

| Keiki name | Calls | Inputs |
|---|---|---|
| `btp_quote` | tools-server `POST /quote` | `people`; optional `offer`, `discountPct`, `trade` |
| `btp_approve` | tools-server `POST /approve` | approval text or quote identifier and decision; confirm current contract |
| `btp_status` | tools-server `GET /status/:id` | quote ID |
| `btp_deposit_link` | tools-server `POST /deposit-link` | `quote_id` |
| `btp_check_reply` | tools-server `POST /check-reply` | `text`, optional `tool_results` |
| `btp_classes` | tools-server `GET /classes` | optional `from`, `to`, `topic`, `audience` |
| `btp_pantry_memory` | tools-server `POST /pantry-memory` | `phone`, `action`; for set: `mode`, `note`, `allergies`, `dislikes` |
| `btp_recipe_from_url` | tools-server `POST /recipe-from-url` | `url`; optional `servings`, `pantry`, `phone` |
| `eve_find_classes` | eve `find_classes` via `POST /eve/v1/keiki/tools/find_classes` | optional `topic`, `month` |
| `eve_plan_dinners` | eve `plan_dinners` via `POST /eve/v1/keiki/tools/plan_dinners` | `people`, optional `have`, `avoid`, `cravings` |
| `eve_quote` | eve `quote_private_class` via `POST /eve/v1/keiki/tools/quote_private_class` | `people`, `date` |
| `eve_negotiate` | eve `negotiate` via `POST /eve/v1/keiki/tools/negotiate` | `people`, `pct`, optional `target_subtotal`, `trade`, `company`, `per_seat` |
| `eve_deposit_link` | eve `send_deposit_link` via `POST /eve/v1/keiki/tools/send_deposit_link` | `quoteId`, `people`, `date`, optional `contact` |
| `chef_handoff` | web app `POST /api/desk/handoffs` (header `x-desk-key`) | `source`, `enquiry`, contact fields, `people`, `date`, `quote`, `allergies`; saves a draft for Maya, sends nothing |
| `escalate` | Keiki handoff integration; configure and verify in Keiki | reason and summary, including contact and relevant request details |

Environment variable names only: `BTP_RATES_JSON`, `BTP_RATES_FILE`, `BTP_MODE`, `DESK_KEY`, `OWNER_CODE`, `SUPABASE_URL`, `SUPABASE_KEY`, `BTP_HANDOFF_TABLE`, `BTP_HANDOFF_FILE`, `STRIPE_PAYMENT_LINK_BASE`, `AI_GATEWAY_API_KEY`, `BTP_BLOCKED_VENUES`, `TOOLS_API_KEY`, `DEVIN_TOOLS_URL`, `DEVIN_TOOLS_KEY`, `EVE_BRIDGE_KEY`, `CHEF_WEB_URL`, `DB_PATH`, `ACTIVENET_LIVE`, `PUBLIC_BASE_URL`, `KNOWLEDGE_DIR`, `PORT`, `HOST`. Configure only what the selected deployment needs; keep values outside the repository.
