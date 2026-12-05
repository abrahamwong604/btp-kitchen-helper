# Bow to Plates: "Your chef, after class." (2-minute demo)

One agent, one number: text **+1 779 625 1378** (Keiki's free shared iMessage line). In your first text, include the code **K-KGF4RL**.

## 1. The task (15 s)
Cooking students go home and get stuck: tearing wrappers, sticky dough, "is it cooked?". The class doesn't end when they leave. Abraham's agent stays in their pocket by text, and the same number turns group enquiries into approved quotes.

## 2. Live demo (75 s)
1. **Chef on Call (opener).** Text: `my dumpling wrappers keep tearing (K-KGF4RL)`.
   It gives short fixes (damp towel, dab of water, less filling, thicker centre) and asks what you see.
   Follow up: `is the pork cooked when they float?`. It says no: check for 71 °C / 160 °F or cut one open.
2. **It texts first (day after class).** Text: `I took your dumpling class yesterday!`. It replies "How did your dumplings turn out? Send me a photo!" (scripted on the web page as the proactive check-in; in production it only messages students who opted in).
3. **Quote to cash (money finish, with a planned failure).** Text: `team cooking party for 25 on Jan 20 evening?`.
   - Failure, handled: "Jan 20 evening is already taken. Jan 19 evening or Jan 20 daytime look open, Abraham confirms."
   - Quote, from the rate card only: "from $1,875 + GST, so $1,968.75 with GST."
   - Text: `Jan 19 evening works. Maple Tech, sam@maple.example`. It says "I've sent this to Abraham to approve. Once he approves, you'll get the payment link for the 50% deposit right here."
4. **Approval tap.** Abraham opens the Keiki **Handoffs** queue: "APPROVE QUOTE? Team of 25, Jan 19 evening, from $1,875 + GST". He approves and replies in the thread with the deposit link (placeholder `https://pay.example.invalid/deposit/DEMO`; no real payment in the demo).

## 3. Human approval steps (15 s)
- The agent never books, confirms, invoices or sends a payment link. Every quote, booking, refund, buyer sample and outbound text goes to Abraham through Keiki's Handoffs queue.
- Quotes are "from" prices copied from the rate-card table, never calculated. A 50% deposit holds the date only after Abraham approves.

## 4. Failure handling (15 s)
- Date taken: says so and offers two open slots.
- Under 10 people, over 40, chef-at-home dinner or an odd request: no guess, no price, hands off.
- Allergies: "I can't advise on allergies," then hands off.
- Handoff can't be filed or a link is down: says so honestly and gives hello@bowtoplates.com.
- Off-topic: one friendly line, then back to cooking.
- Guards: no venue or address, no deposit dollar amounts, "Hong Kong-style" wording.

Closing line: behind the same number, specialist skills fill under-booked classes (drafts that wait for APPROVE SEND), answer "what's unpaid?" from back-office data (demo), and qualify Nourvo frozen siu mai buyers. Built with Keiki (agent, skills group, iMessage), Devin (tools server, PR #2), Codex (web app and PR review) and Vercel (hosting).
