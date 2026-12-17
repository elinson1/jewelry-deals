import {
  COST_PARTS, DECIMALS, DIAMOND_ID, INVISIBLE,
  stoneWeights, type CostMode, type CostPart, type Currency, type Deal, type DealInput, type Money, type RateSource, type StoneInput,
  type WeightFor,
} from '../shared/model.ts';
import { parseDecimal, toDecimalText, totals } from '../shared/money.ts';
import { todayInIsrael } from '../shared/validate.ts';
import { caratText } from './format.ts';

/** While typing, every number is kept as text, so nothing the user typed is lost or changed. */
export interface MoneyText {
  text: string;
  currency: Currency;
}
export interface StoneForm {
  key: string;
  stoneTypeId: string;
  quantity: string;
  weight: string;
  weightFor: WeightFor;
  origin: string;
  shapeId: string;
  color: string;
  clarity: string;
  cut: string;
}
export interface FormState extends Record<CostPart, MoneyText> {
  dealDate: string;
  customerName: string;
  notes: string;
  isPartOfLargerDeal: boolean;
  price: MoneyText;
  costMode: CostMode;
  totalCost: MoneyText;
  extraCostDetails: string;
  usdRate: string;
  usdRateDate: string | null;
  usdRateSource: RateSource;
  jewelryTypeId: string;
  description: string;
  goldWeight: string;
  goldKarat: string;
  goldColor: string;
  hasCertificate: boolean;
  certificateNumber: string;
  stones: StoneForm[];
}

const noMoney = (): MoneyText => ({ text: '', currency: 'ILS' });

export const newStone = (): StoneForm => ({
  key: crypto.randomUUID(), stoneTypeId: DIAMOND_ID, quantity: '1', weight: '', weightFor: 'each', origin: '', shapeId: '', color: '', clarity: '', cut: '',
});

export const newForm = (): FormState => ({
  dealDate: todayInIsrael(), customerName: '', notes: '', isPartOfLargerDeal: false,
  price: noMoney(), costMode: 'breakdown', totalCost: noMoney(),
  goldCost: noMoney(), stonesCost: noMoney(), laborCost: noMoney(), extraCost: noMoney(), extraCostDetails: '',
  usdRate: '', usdRateDate: null, usdRateSource: 'boi',
  jewelryTypeId: '', description: '', goldWeight: '', goldKarat: '', goldColor: '',
  hasCertificate: false, certificateNumber: '', stones: [],
});

export function formFromDeal(d: Deal): FormState {
  const money = (m: Money | null): MoneyText => (m ? { text: toDecimalText(m.amount, 2, m.amount % 100 ? 2 : 0), currency: m.currency } : noMoney());
  return {
    ...d,
    price: money(d.price), totalCost: money(d.totalCost),
    goldCost: money(d.goldCost), stonesCost: money(d.stonesCost), laborCost: money(d.laborCost), extraCost: money(d.extraCost),
    usdRate: toDecimalText(d.usdRate, DECIMALS.rate),
    goldWeight: toDecimalText(d.goldWeight, DECIMALS.gold), goldKarat: String(d.goldKarat),
    stones: d.stones.map((s) => ({ ...s, key: crypto.randomUUID(), quantity: String(s.quantity), weight: toDecimalText(s.weight, DECIMALS.carat) })),
  };
}

/** Empty text becomes null ("missing"); text that is not a number becomes NaN, which the shared rules reject. */
const number = (text: string, decimals: number, thousands = false) => (text.trim() ? (parseDecimal(text, decimals, thousands) ?? NaN) : null);
const SIGNS: Record<Currency, string> = { ILS: '₪', USD: '$' };
export const money = (m: MoneyText): Money | null => {
  // A pasted sign is accepted only when it matches the chosen currency; "$200" in a shekel field stays an error.
  const text = m.text.replace(INVISIBLE, '').trim();
  const sign = SIGNS[m.currency];
  const amount = number(text.startsWith(sign) ? text.slice(1) : text.endsWith(sign) ? text.slice(0, -1) : text, DECIMALS.money, true);
  return amount === null ? null : { amount, currency: m.currency };
};

/** Nothing worth keeping as a draft. The date and the rate are filled in by the system. */
export function isBlank(f: FormState): boolean {
  const typed = ({ dealDate, usdRate, usdRateDate, usdRateSource, ...rest }: FormState) => JSON.stringify([rest, usdRateSource]);
  return typed(f) === typed(newForm());
}

/** The result may still be invalid. It must pass validateDeal before it is sent. */
export function toInput(f: FormState): DealInput {
  return {
    dealDate: f.dealDate, customerName: f.customerName, notes: f.notes, isPartOfLargerDeal: f.isPartOfLargerDeal,
    price: money(f.price) as Money, costMode: f.costMode, totalCost: money(f.totalCost),
    goldCost: money(f.goldCost), stonesCost: money(f.stonesCost), laborCost: money(f.laborCost), extraCost: money(f.extraCost),
    extraCostDetails: f.extraCostDetails,
    usdRate: number(f.usdRate, DECIMALS.rate) as number, usdRateDate: f.usdRateDate, usdRateSource: f.usdRateSource,
    jewelryTypeId: f.jewelryTypeId, description: f.description,
    goldWeight: number(f.goldWeight, DECIMALS.gold) as number, goldKarat: Number(f.goldKarat), goldColor: f.goldColor as DealInput['goldColor'],
    hasCertificate: f.hasCertificate, certificateNumber: f.certificateNumber,
    stones: f.stones.map((s): StoneInput => ({
      stoneTypeId: s.stoneTypeId, quantity: number(s.quantity, 0) as number, weight: number(s.weight, DECIMALS.carat) as number, weightFor: s.weightFor,
      origin: s.origin as StoneInput['origin'], shapeId: s.shapeId, color: s.color, clarity: s.clarity, cut: s.cut,
    })),
  };
}

/** Cost and profit in shekels while typing. Null when a number is missing, cannot be read or cannot be converted,
 *  so a figure that looks final is never based on part of the data. */
export function liveTotals(f: FormState): { cost: number | null; profit: number | null } {
  const d = toInput(f);
  const ready = (amounts: Money[]) => amounts.length > 0 && amounts.every((m) => Number.isFinite(m.amount) && (m.currency === 'ILS' || m.amount === 0 || d.usdRate > 0));
  const costs = (d.costMode === 'total' ? [d.totalCost] : COST_PARTS.map((p) => d[p])).filter((m) => m !== null);
  if (!ready(costs)) return { cost: null, profit: null };
  const hasPrice = !!d.price && ready([d.price]);
  const t = totals({ ...d, price: hasPrice ? d.price : { amount: 0, currency: 'ILS' }, usdRate: d.usdRate > 0 ? d.usdRate : 1 }, 'ILS');
  return { cost: t.cost, profit: hasPrice ? t.profit : null };
}

/** The weight that was not typed: the group's total, or about how much one stone of the group weighs. */
export function stoneWeightNote(s: StoneForm): string | null {
  const quantity = number(s.quantity, 0), weight = number(s.weight, DECIMALS.carat);
  if (!quantity || !weight || !Number.isInteger(quantity) || !Number.isFinite(weight)) return null;
  const w = stoneWeights({ quantity, weight, weightFor: s.weightFor });
  return s.weightFor === 'group' && quantity > 1 ? `בערך ${caratText(w.each)} קראט לאבן` : `משקל כולל: ${caratText(w.total)} קראט`;
}

