import { COST_PARTS, INVISIBLE, type CostMode, type CostPart, type Currency, type Money } from './model.ts';

const RATE_SCALE = 10_000;

/** Parses typed text into a whole number of the smallest unit. Returns null when it is not a valid number.
 *  A comma is accepted only with `thousands`, and only where a thousands separator can be: "3,5" and "0,305" are rejected,
 *  because someone who types a comma for a decimal point would otherwise save a number 1,000 times too big. */
export function parseDecimal(text: string, decimals: number, thousands = false): number | null {
  let t = text.replace(INVISIBLE, '').trim();
  if (thousands && /^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replaceAll(',', '');
  const m = /^(\d{0,12})(?:\.(\d*))?$/.exec(t);
  if (!m || (!m[1] && !m[2])) return null;
  const fraction = m[2] ?? '';
  if (fraction.length > decimals) return null;
  return Number((m[1] || '0') + fraction.padEnd(decimals, '0'));
}

/** Turns a whole number back into text for an input field, for example 420 -> "4.20". */
export function toDecimalText(value: number, decimals: number, minDecimals = 0): string {
  const s = String(Math.abs(value)).padStart(decimals + 1, '0');
  const whole = s.slice(0, s.length - decimals);
  let fraction = s.slice(s.length - decimals);
  while (fraction.length > minDecimals && fraction.endsWith('0')) fraction = fraction.slice(0, -1);
  return (value < 0 ? '-' : '') + whole + (fraction ? `.${fraction}` : '');
}

export function formatMoney(amount: number, currency: Currency): string {
  const text = toDecimalText(Math.abs(amount), 2, amount % 100 === 0 ? 0 : 2).replace(/\B(?=(\d{3})+(?!\d)(\.|$))/g, ',');
  const sign = amount < 0 ? '-' : '';
  return currency === 'USD' ? `${sign}$${text}` : `${sign}${text} ₪`;
}

export interface CostSource extends Record<CostPart, Money | null> {
  price: Money;
  costMode: CostMode;
  totalCost: Money | null;
  usdRate: number;
}

export interface Totals {
  price: number;
  cost: number;
  profit: number;
}

/** Things worth checking that do not block saving. `profit` is null when it cannot be calculated yet. */
export function warnings(d: CostSource & { stones: unknown[] }, profit: number | null): string[] {
  const found: string[] = [];
  if (d.price?.amount > 0 && profit !== null && profit < 0) found.push('העלות גבוהה מהמחיר, ולכן יש הפסד.');
  if (d.costMode === 'breakdown' && COST_PARTS.some((p) => d[p])) {
    const missing = [!d.goldCost && 'עלות הזהב', d.stones.length > 0 && !d.stonesCost && 'עלות האבנים'].filter(Boolean);
    if (missing.length) found.push(`לא הוזנה ${missing.join(' ולא הוזנה ')}. הרווח עלול להיראות גבוה מדי.`);
  }
  return found;
}

/** Sums are kept exact (agorot x 10,000) and rounded only once, at the end. */
export function totals(deal: CostSource, currency: Currency): Totals {
  const exact = (m: Money | null) => (m ? m.amount * (m.currency === 'USD' ? deal.usdRate : RATE_SCALE) : 0);
  const price = exact(deal.price);
  const cost = deal.costMode === 'total' ? exact(deal.totalCost) : COST_PARTS.reduce((sum, part) => sum + exact(deal[part]), 0);
  const divisor = currency === 'USD' ? deal.usdRate : RATE_SCALE;
  const round = (v: number) => (v < 0 ? -1 : 1) * Math.round(Math.abs(v) / divisor) || 0;
  return { price: round(price), cost: round(cost), profit: round(price - cost) };
}
