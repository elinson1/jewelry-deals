import {
  COST_PARTS, DECIMALS, DIAMOND_ID,
  type CostMode, type CostPart, type Currency, type Deal, type DealInput, type Money, type RateSource, type StoneInput,
} from '../shared/model.ts';
import { parseDecimal, toDecimalText, totals, type Totals } from '../shared/money.ts';
import { todayInIsrael } from '../shared/validate.ts';

/** While typing, every number is kept as text, so nothing the user typed is lost or changed. */
export interface MoneyText {
  text: string;
  currency: Currency;
}
export interface StoneForm {
  key: string;
  stoneTypeId: string;
  quantity: string;
  weightEach: string;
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
  key: crypto.randomUUID(), stoneTypeId: DIAMOND_ID, quantity: '1', weightEach: '', origin: '', shapeId: '', color: '', clarity: '', cut: '',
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
    stones: d.stones.map((s) => ({ ...s, key: crypto.randomUUID(), quantity: String(s.quantity), weightEach: toDecimalText(s.weightEach, DECIMALS.carat) })),
  };
}

/** Empty text becomes null ("missing"); text that is not a number becomes NaN, which the shared rules reject. */
const number = (text: string, decimals: number) => (text.trim() ? (parseDecimal(text, decimals) ?? NaN) : null);
const money = (m: MoneyText): Money | null => {
  const amount = number(m.text, DECIMALS.money);
  return amount === null ? null : { amount, currency: m.currency };
};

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
      stoneTypeId: s.stoneTypeId, quantity: number(s.quantity, 0) as number, weightEach: number(s.weightEach, DECIMALS.carat) as number,
      origin: s.origin as StoneInput['origin'], shapeId: s.shapeId, color: s.color, clarity: s.clarity, cut: s.cut,
    })),
  };
}

/** Cost and profit while typing. Null when a dollar amount cannot be converted because the rate is missing. */
export function liveTotals(f: FormState): Totals | null {
  const d = toInput(f);
  const usable = (m: Money | null): Money | null => (m && Number.isFinite(m.amount) ? m : null);
  const parts = Object.fromEntries(COST_PARTS.map((p) => [p, usable(d[p])])) as Record<CostPart, Money | null>;
  const price = usable(d.price) ?? { amount: 0, currency: 'ILS' };
  const totalCost = usable(d.totalCost);
  const used = [price, ...(d.costMode === 'total' ? [totalCost] : Object.values(parts))];
  if (!(d.usdRate > 0) && used.some((m) => m?.currency === 'USD' && m.amount > 0)) return null;
  return totals({ ...parts, price, costMode: d.costMode, totalCost, usdRate: d.usdRate > 0 ? d.usdRate : 1 }, 'ILS');
}

export function totalCarats(s: StoneForm): string | null {
  const quantity = number(s.quantity, 0), weight = number(s.weightEach, DECIMALS.carat);
  return quantity && weight ? toDecimalText(quantity * weight, DECIMALS.carat, 2) : null;
}
