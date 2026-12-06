export function parseItems(text: string): string[] {
  const items: string[] = [];
  for (const line of text.split('\n')) {
    const bullet = line.match(/^\s*[-•]\s+(.+?)\s*$/);
    if (bullet) { items.push(bullet[1]); continue; }
    const list = line.match(/(?:^|\b)(?:fresh|pantry|produce|you need|before we start)\s*:\s*(.+)/i)
      || line.match(/^\s*before we start\s*[,—-]\s*(.+)/i);
    if (list) items.push(...list[1].split(/,\s*/).map(item => item.trim()).filter(Boolean));
  }
  return items;
}

export function aisleOf(item: string): string {
  const s = item.toLowerCase();
  if (/\b(frozen|ice cream)\b/.test(s)) return 'Frozen';
  if (/\b(chicken|beef|pork|turkey|fish|salmon|tuna|shrimp|prawn|bacon|sausage|ground meat)\b/.test(s)) return 'Meat & Fish';
  if (/\b(milk|cream|cheese|butter|yogurt|yoghurt|egg|eggs)\b/.test(s)) return 'Dairy & Eggs';
  if (/\b(bread|bun|buns|bagel|tortilla|pita|rolls)\b/.test(s)) return 'Bakery';
  if (/\b(apple|banana|lemon|lime|tomato|onion|garlic|pepper|carrot|potato|lettuce|spinach|broccoli|cucumber|avocado|herb|cilantro|parsley|ginger|mushroom|zucchini|produce|vegetable|fruit|cabbage|celery)\w*\b/.test(s)) return 'Produce';
  if (/\b(rice|pasta|flour|sugar|salt|oil|vinegar|sauce|beans|lentils|spice|cumin|paprika|stock|broth|can|canned|noodles|oats|honey)\w*\b/.test(s)) return 'Pantry';
  return 'Other';
}

export function detectServings(text: string): number {
  const match = text.match(/\b(?:serves?\s+|for\s+)(\d{1,2})\b/i);
  return match ? Math.max(1, Math.min(20, Number(match[1]))) : 4;
}

const quantity = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d*\\.\\d+|\\d+)';
const leading = new RegExp(`^(\\s*)(${quantity})(?:\\s*([-–])\\s*(${quantity}))?(.*)$`);
function numberOf(value: string): number {
  return value.split(/\s+/).reduce((sum, part) => {
    const [a, b] = part.split('/').map(Number);
    return sum + (b ? a / b : a);
  }, 0);
}
export function scaleLine(line: string, servings: number, original: number): string {
  const match = line.match(leading);
  if (!match || servings === original) return line;
  const whole = /^\s*(?:g|grams?|ml|millilit(?:er|re)s?)\b/i.test(match[5]);
  const format = (value: string) => {
    const scaled = numberOf(value) * servings / original;
    return String(whole ? Math.round(scaled) : Math.round(scaled * 10) / 10);
  };
  return match[1] + format(match[2]) + (match[3] ? match[3] + format(match[4]) : '') + match[5];
}
export function searchName(item: string): string {
  return item.replace(leading, (_match, _space, _first, _dash, _second, rest: string) => rest)
    .replace(/^\s*(?:g|kg|grams?|ml|l|millilit(?:er|re)s?|cups?|tbsp|tsp|tablespoons?|teaspoons?|oz|lbs?|pounds?|cans?|packages?|cloves?)\b\s*(?:of\s+)?/i, '').trim() || item;
}
