import classesData from "../data/classes.json" with { type: "json" };
import calData from "../data/private_calendar.json" with { type: "json" };
export const classes: { name: string; date: string; weekday: string; time: string; audience: string; price: string }[] = classesData.classes;
const cal: { taken: string[] } = calData;
export const today = () => { const n = new Date().toISOString().slice(0, 10); return n < "2026-12-05" ? "2026-12-05" : n; };
const add = (iso: string, d: number) => { const t = new Date(iso + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
export const isTaken = (iso: string) => cal.taken.includes(iso) || classes.some((c) => c.date === iso);
export function alternatives(iso: string) { const out: string[] = []; for (let i = 1; out.length < 3 && i < 30; i++) for (const d of [add(iso, -i), add(iso, i)]) if (d > today() && !isTaken(d) && out.length < 3) out.push(d); return out.sort(); }
export const PER_PERSON = 75; // rate card: private/team "from $75 + GST per person", minimum 10
