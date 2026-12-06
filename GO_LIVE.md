# Go-live checklist

The default is test mode. All customer-facing material is a draft for Maya; no messages or payments are sent or taken. Abraham's explicit approval is required before any external send, post, deployment or payment activation. Validate the current implementation and routes before changing these switches.

| Switch | Who flips it | Cost |
|---|---|---|
| Set `BTP_MODE` to `live` in each intended deployment after approval | Abraham or deployment operator with his approval | see PR |
| Configure private `BTP_RATES_JSON` or `BTP_RATES_FILE`, `DESK_KEY`, `OWNER_CODE`, `BTP_BLOCKED_VENUES` and service keys in the deployment environment | Abraham or deployment operator | see PR |
| Configure `SUPABASE_URL`, `SUPABASE_KEY`, `BTP_HANDOFF_TABLE` and run the applicable Supabase migration; verify access and retention | Deployment operator with Abraham's approval | see PR |
| Choose and secure `BTP_HANDOFF_FILE` if using a file-backed handoff instead of the database | Deployment operator | see PR |
| Review and publish the Keiki prompt and configure its tools and credentials against the verified routes | Abraham and Keiki operator | see PR |
| Configure `STRIPE_PAYMENT_LINK_BASE` and verify the approved deposit link and payment flow before enabling real payments | Abraham and payment operator | see PR |
| Put the approved web chat link on the site | Site operator with Abraham's approval | see PR |
| Switch the handoff ledger to `--live` only after reviewing its effects and obtaining approval | Maya with Abraham's approval | see PR |
| Configure `AI_GATEWAY_API_KEY` or the deployment's supported gateway credentials | Deployment operator | see PR |

Run the relevant Jev checks before sending or claiming completion; Jev is advisory and does not grant approval. Keep private rate values and secrets out of the public repository.
