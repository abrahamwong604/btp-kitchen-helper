export type DemoMessage = { role: 'customer' | 'agent'; text: string; label?: string; photo?: string } | { role: 'owner'; text: string };

export const quote = { base: 'Abraham’s team will send the quote' } as const;
export const chefOnCall: DemoMessage[] = [
  { role: 'customer', text: 'my dumpling wrappers keep tearing' },
  { role: 'agent', text: "I'm Abraham's AI kitchen helper. Tearing usually means the wrappers are drying out or the filling is too much. Keep the stack under a damp towel, dab a little water on the edge, and use about a teaspoon less filling. Roll the edges thin but keep the middle a bit thicker. Are they splitting while you fold, or while they cook?" },
  { role: 'customer', text: "while folding. here's a pic", photo: 'photo of dumplings' },
  { role: 'agent', text: 'Nice pleats! The seam on the left one is open at the top, so pinch it firmly with a wet fingertip. Boil until they float, then 2 to 3 more minutes. Pork filling is safe at 71°C / 160°F, or cut one open: no pink, juices clear.' },
  { role: 'agent', text: 'Loved cooking with you. Siu Mai, Three Ways is on Sun Jan 17 if you want to level up.' },
];
export const followUp: DemoMessage[] = [{ role: 'agent', label: 'DAY AFTER CLASS', text: 'Hi Mei! How did your dumplings turn out at home? Send me a photo 📸' }];
export const quoteFlow: DemoMessage[] = [
  { role: 'customer', text: 'Can you help with a team cooking party?' },
  { role: 'agent', text: 'Abraham’s team will send the quote. How many people are coming?' },
  { role: 'owner', text: 'Draft for Maya to review.' },
];
export const specialists = [
  { name: 'Seat Filler', text: '“OWNER DEMO: fill Jan 18 dumplings” → drafts a seats-left text for opted-in past students, waits for APPROVE SEND.' },
  { name: 'Owner Back Office', text: '“OWNER DEMO: what’s unpaid?” → answers from labelled DEMO data.' },
  { name: 'Nourvo Buyer Desk', text: 'Grocery buyers ask about frozen siu mai samples → qualifies the lead, no prices, no health claims, hands off.' },
];
