import { hasVenue } from '../blocked';
export function deskGuard(text: string, allowedAmounts: number[] = []): string[] {
  const problems: string[] = [];
  if (/cantonese/i.test(text)) problems.push('forbidden language');
  if (/all-inclusive|all-in\b|GST included/i.test(text)) problems.push('forbidden price wording');
  if (hasVenue(text)) problems.push('venue or address');
  if (/http|www\./i.test(text)) problems.push('link in text');
  for (const m of text.matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)) if (!allowedAmounts.includes(Number(m[1].replaceAll(',', '')))) problems.push('disallowed price');
  return [...new Set(problems)];
}
