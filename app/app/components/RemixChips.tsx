'use client';
const options = ['Make it Mexican', 'Vegetarian', 'Kid-friendly', 'Less spicy', 'Uses only what I have'];
export default function RemixChips({ onSend }: { onSend: (text: string) => void }) {
  return <div className="remix" aria-label="Remix ideas">{options.map(option => <button type="button" key={option} onClick={() => onSend(option)}>{option}</button>)}</div>;
}
