import { defineTool } from "eve/tools";
import { z } from "zod";
import { classes, today } from "../lib/shared";
export default defineTool({
  description: "List upcoming public Bow to Plates classes, optionally by topic (dumpling, pizza...) or month number.",
  inputSchema: z.object({ topic: z.string().optional(), month: z.number().int().min(1).max(12).optional() }),
  async execute({ topic, month }) {
    let f = classes.filter((c) => c.date >= today());
    if (topic) f = f.filter((c) => c.name.toLowerCase().includes(topic.toLowerCase().replace(/s$/, "")));
    if (month) f = f.filter((c) => Number(c.date.slice(5, 7)) === month);
    return f.slice(0, 4);
  },
});
