import { INVISIBLE, stoneWeights, type Currency, type DealInput, type Money, type StoneInput } from './model.ts';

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

export type CostSource = Pick<DealInput,
  'price' | 'costMode' | 'totalCost' | 'goldCost' | 'goldCostBasis' | 'goldWeight' | 'extraCost' | 'referralBasis' | 'referralCost' | 'referralPercent' | 'usdRate'
> & { stones: Pick<StoneInput, 'cost' | 'costBasis' | 'quantity' | 'weight' | 'weightFor'>[] };

export interface Totals {
  price: number;
  cost: number;
  profit: number;
}

/** True when any cost of the breakdown was entered: gold, a stone group or extra. The referral is not part of it. */
export const hasBreakdownCost = (d: Pick<CostSource, 'goldCost' | 'extraCost' | 'stones'>) => !!d.goldCost || !!d.extraCost || d.stones.some((s) => s.cost);

/** Things worth checking that do not block saving. `profit` is null when it cannot be calculated yet. */
export function warnings(d: CostSource, profit: number | null): string[] {
  const found: string[] = [];
  if (d.price?.amount > 0 && profit !== null && profit < 0) found.push('העלות גבוהה מהמחיר, ולכן יש הפסד.');
  if (d.costMode === 'breakdown' && hasBreakdownCost(d)) {
    const stones = d.stones.some((s) => !s.cost) && (d.stones.every((s) => !s.cost) ? 'עלות האבנים' : 'עלות לכל קבוצות האבנים');
    const missing = [!d.goldCost && 'עלות הזהב', stones].filter(Boolean);
    if (missing.length) found.push(`לא הוזנה ${missing.join(' ולא הוזנה ')}. הרווח עלול להיראות גבוה מדי.`);
  }
  return found;
}

/** Each cost, exact: agorot x 10,000, so nothing is rounded before the end. Gold per gram and stones per carat are multiplied by the weight. */
function exactCosts(deal: CostSource) {
  const exact = (m: Money | null) => (m ? m.amount * (m.currency === 'USD' ? deal.usdRate : RATE_SCALE) : 0);
  const price = exact(deal.price);
  const referral = deal.referralBasis === 'percent' ? (price * (deal.referralPercent ?? 0)) / 10_000 : exact(deal.referralCost);
  if (deal.costMode === 'total') return { price, total: exact(deal.totalCost), gold: 0, stones: [] as number[], extra: 0, referral };
  const gold = exact(deal.goldCost) * (deal.goldCostBasis === 'per_gram' ? deal.goldWeight / 100 : 1);
  const stones = deal.stones.map((s) => exact(s.cost) * (s.costBasis === 'per_carat' ? stoneWeights(s).total / 1000 : 1));
  const extra = exact(deal.extraCost);
  return { price, total: gold + stones.reduce((a, b) => a + b, 0) + extra, gold, stones, extra, referral };
}

const rounder = (deal: CostSource, currency: Currency) => {
  const divisor = currency === 'USD' ? deal.usdRate : RATE_SCALE;
  return (v: number) => (v < 0 ? -1 : 1) * Math.round(Math.abs(v) / divisor) || 0;
};

/** Sums are kept exact and rounded only once, at the end. The referral is added in both ways of entering the cost. */
export function totals(deal: CostSource, currency: Currency): Totals {
  const c = exactCosts(deal);
  const round = rounder(deal, currency);
  return { price: round(c.price), cost: round(c.total + c.referral), profit: round(c.price - c.total - c.referral) };
}

/** Each part of the cost as it is calculated, for showing next to what was entered. */
export function costParts(deal: CostSource, currency: Currency) {
  const c = exactCosts(deal);
  const round = rounder(deal, currency);
  return { gold: round(c.gold), stones: round(c.stones.reduce((a, b) => a + b, 0)), stoneGroups: c.stones.map(round), extra: round(c.extra), referral: round(c.referral) };
}

/** Profit out of the price. Null when there is no price to divide by. */
export const margin = (t: Pick<Totals, 'price' | 'profit'>) => (t.price > 0 ? t.profit / t.price : null);

/** 0.4 -> "40%", 0.3543 -> "35.4%". A dash when there is nothing to show. */
export function formatPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '-';
  const tenths = Math.round(ratio * 1000);
  return `${tenths < 0 ? '-' : ''}${toDecimalText(Math.abs(tenths), 1)}%`;
}
