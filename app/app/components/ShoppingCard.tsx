'use client';
import { useEffect, useState } from 'react';
import { aisleOf, detectServings, parseItems, scaleLine, searchName } from './listParse';

const aisles = ['Produce', 'Meat & Fish', 'Dairy & Eggs', 'Bakery', 'Pantry', 'Frozen', 'Other'];
export default function ShoppingCard({ text }: { text: string }) {
  const items = parseItems(text);
  const original = detectServings(text);
  const [servings, setServings] = useState(original);
  const [checked, setChecked] = useState<number[]>([]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  if (!items.length) return null;
  const scaled = items.map(item => scaleLine(item, servings, original));
  async function copy() {
    try { await navigator.clipboard.writeText(scaled.join('\n')); setCopied(true); } catch { setCopied(false); }
  }
  return <section className="shopping-card" aria-label="Shopping list">
    <div className="shopping-header"><strong>Shopping list</strong><div className="servings" aria-label="Servings">
      <button type="button" aria-label="Fewer servings" disabled={servings <= 1} onClick={() => setServings(n => n - 1)}>−</button>
      <span>Serves {servings}</span>
      <button type="button" aria-label="More servings" disabled={servings >= 20} onClick={() => setServings(n => n + 1)}>+</button>
    </div></div>
    {aisles.map(aisle => {
      const indexes = items.map((item, i) => aisleOf(item) === aisle ? i : -1).filter(i => i >= 0);
      return indexes.length ? <div key={aisle} className="shopping-aisle"><h3>{aisle}</h3>{indexes.map(i => <div className="shopping-item" key={i}>
        <label className={checked.includes(i) ? 'checked' : ''}><input type="checkbox" checked={checked.includes(i)} onChange={() => setChecked(current => current.includes(i) ? current.filter(n => n !== i) : [...current, i])} /><span>{scaled[i]}</span></label>
        <a href={'https://www.instacart.ca/store/s?k=' + encodeURIComponent(searchName(items[i]))} target="_blank" rel="noreferrer">Find on Instacart</a>
      </div>)}</div> : null;
    })}
    <button className="copy-list" type="button" onClick={copy}>{copied ? 'Copied' : 'Copy list'}</button>
    <a className="shopping-sms" href="sms:+17796251378">Or text it to yourself: +1 779 625 1378</a>
  </section>;
}
