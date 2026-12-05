import { defineAgent } from "eve";

// Chef on Call brain. Model calls go through Vercel AI Gateway (OIDC on Vercel).
export default defineAgent({
  model: "anthropic/claude-haiku-4.5",
});
