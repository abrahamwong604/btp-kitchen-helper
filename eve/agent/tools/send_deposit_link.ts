import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
// Human-in-the-loop: every deposit link waits for Abraham's YES. eve pauses the run durably until he answers.
export default defineTool({
  description: "Send the client the 50% deposit link for an accepted quote. Requires owner approval.",
  inputSchema: z.object({ quoteId: z.string(), people: z.number().int(), date: z.string(), contact: z.string().optional() }),
  approval: always(),
  async execute({ quoteId }) {
    const base = process.env.CHEF_WEB_URL || "https://btp-chef-on-call.vercel.app";
    return { ok: true, quoteId, depositLink: `${base}/deposit/${quoteId}`, note: "Demo deposit page: no real payment is taken." };
  },
});
