import {
  DECIMALS, DIAMOND_ID, INVISIBLE,
  stoneWeights, weightsByType, type CostMode, type Currency, type Deal, type DealInput, type GoldCostBasis, type Money, type RateSource,
  type ReferralBasis, type StoneCostBasis, type StoneInput, type WeightFor,
} from '../shared/model.ts';
import { costParts, parseDecimal, toDecimalText, totals } from '../shared/money.ts';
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
  cost: MoneyText;
  costBasis: StoneCostBasis;
  hasCertificate: boolean;
  certificateTypeId: string;
  certificateNumber: string;
}
export interface FormState {
  dealDate: string;
  /** The chosen card. Empty while there is only a typed name. */
  customerId: string;
  customerName: string;
  /** customerId was made here, for another customer with the same name. */
  customerIsNew: boolean;
  notes: string;
  isPartOfLargerDeal: boolean;
  price: MoneyText;
  costMode: CostMode;
  totalCost: MoneyText;
  goldCost: MoneyText;
  goldCostBasis: GoldCostBasis;
  extraCost: MoneyText;
  extraCostDetails: string;
  referralBasis: ReferralBasis;
  referralCost: MoneyText;
  referralPercent: string;
  referrerId: string;
  referrerName: string;
  referrerIsNew: boolean;
  /** The name came from the customer's card, so choosing another customer replaces it. */
  referrerAuto: boolean;
  usdRate: string;
  usdRateDate: string | null;
  usdRateSource: RateSource;
  jewelryTypeId: string;
  description: string;
  goldWeight: string;
  goldKarat: string;
  goldColor: string;
  hasCertificate: boolean;
  certificateTypeId: string;
  certificateNumber: string;
  stones: StoneForm[];
}

const noMoney = (): MoneyText => ({ text: '', currency: 'ILS' });

export const newStone = (): StoneForm => ({
  key: crypto.randomUUID(), stoneTypeId: DIAMOND_ID, quantity: '1', weight: '', weightFor: 'each', origin: '', shapeId: '', color: '', clarity: '', cut: '',
  cost: noMoney(), costBasis: 'total', hasCertificate: false, certificateTypeId: '', certificateNumber: '',
});

export const newForm = (): FormState => ({
  dealDate: todayInIsrael(), customerId: '', customerName: '', customerIsNew: false, notes: '', isPartOfLargerDeal: false,
  price: noMoney(), costMode: 'breakdown', totalCost: noMoney(),
  goldCost: noMoney(), goldCostBasis: 'total', extraCost: noMoney(), extraCostDetails: '',
  referralBasis: 'amount', referralCost: noMoney(), referralPercent: '', referrerId: '', referrerName: '', referrerIsNew: false, referrerAuto: false,
  usdRate: '', usdRateDate: null, usdRateSource: 'boi',
  jewelryTypeId: '', description: '', goldWeight: '', goldKarat: '14', goldColor: 'white',
  hasCertificate: false, certificateTypeId: '', certificateNumber: '', stones: [],
});

export function formFromDeal(d: Deal): FormState {
  const money = (m: Money | null): MoneyText => (m ? { text: toDecimalText(m.amount, 2, m.amount % 100 ? 2 : 0), currency: m.currency } : noMoney());
  return {
    ...d, customerIsNew: false, referrerIsNew: false, referrerAuto: false,
    price: money(d.price), totalCost: money(d.totalCost),
    goldCost: money(d.goldCost), extraCost: money(d.extraCost), referralCost: money(d.referralCost),
    referralPercent: d.referralPercent === null ? '' : toDecimalText(d.referralPercent, DECIMALS.percent),
    usdRate: toDecimalText(d.usdRate, DECIMALS.rate),
    goldWeight: toDecimalText(d.goldWeight, DECIMALS.gold), goldKarat: String(d.goldKarat),
    stones: d.stones.map((s) => ({ ...s, key: crypto.randomUUID(), quantity: String(s.quantity), weight: toDecimalText(s.weight, DECIMALS.carat), cost: money(s.cost) })),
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
    dealDate: f.dealDate, customerId: f.customerId, customerName: f.customerName, notes: f.notes, isPartOfLargerDeal: f.isPartOfLargerDeal,
    price: money(f.price) as Money, costMode: f.costMode, totalCost: money(f.totalCost),
    goldCost: money(f.goldCost), goldCostBasis: f.goldCostBasis, extraCost: money(f.extraCost), extraCostDetails: f.extraCostDetails,
    referralBasis: f.referralBasis, referralCost: money(f.referralCost), referralPercent: number(f.referralPercent, DECIMALS.percent), referrerId: f.referrerId, referrerName: f.referrerName,
    usdRate: number(f.usdRate, DECIMALS.rate) as number, usdRateDate: f.usdRateDate, usdRateSource: f.usdRateSource,
    jewelryTypeId: f.jewelryTypeId, description: f.description,
    goldWeight: number(f.goldWeight, DECIMALS.gold) as number, goldKarat: Number(f.goldKarat), goldColor: f.goldColor as DealInput['goldColor'],
    hasCertificate: f.hasCertificate, certificateTypeId: f.certificateTypeId, certificateNumber: f.certificateNumber,
    stones: f.stones.map((s): StoneInput => ({
      stoneTypeId: s.stoneTypeId, quantity: number(s.quantity, 0) as number, weight: number(s.weight, DECIMALS.carat) as number, weightFor: s.weightFor,
      origin: s.origin as StoneInput['origin'], shapeId: s.shapeId, color: s.color, clarity: s.clarity, cut: s.cut,
      cost: money(s.cost), costBasis: s.costBasis, hasCertificate: s.hasCertificate, certificateTypeId: s.certificateTypeId, certificateNumber: s.certificateNumber,
    })),
  };
}

const readable = (n: number | null) => n !== null && Number.isFinite(n);

/** Cost, profit and each part of the cost in shekels while typing. A figure is null when a number it needs is missing,
 *  cannot be read or cannot be converted, so a figure that looks final is never based on part of the data. */
export function liveTotals(f: FormState) {
  const d = toInput(f);
  const ready = (amounts: Money[]) => amounts.every((m) => Number.isFinite(m.amount) && (m.currency === 'ILS' || m.amount === 0 || d.usdRate > 0));
  const breakdown = d.costMode === 'breakdown';
  const used = breakdown ? [d.goldCost, d.extraCost, ...d.stones.map((s) => s.cost)] : [d.totalCost];
  const costs = used.filter((m) => m !== null);
  const hasPrice = !!d.price && ready([d.price]);
  const percent = d.referralBasis === 'percent';
  const referralReady = percent ? d.referralPercent === null || (readable(d.referralPercent) && hasPrice) : !d.referralCost || ready([d.referralCost]);
  // A cost per gram or per carat needs the weight it is multiplied by.
  const weighed = !breakdown || ((!d.goldCost || d.goldCostBasis === 'total' || readable(d.goldWeight))
    && d.stones.every((s) => !s.cost || s.costBasis === 'total' || (readable(s.weight) && readable(s.quantity))));
  const input = { ...d, price: hasPrice ? d.price : { amount: 0, currency: 'ILS' as const }, usdRate: d.usdRate > 0 ? d.usdRate : 1 };
  const parts = weighed && ready(costs) ? costParts(input, 'ILS') : null;
  if (!costs.length || !parts || !referralReady) return { cost: null, profit: null, price: null, parts };
  const t = totals(input, 'ILS');
  return { cost: t.cost, profit: hasPrice ? t.profit : null, price: hasPrice ? t.price : null, parts };
}

/** The total weight of each stone type, from the rows whose numbers can be read. */
export function liveWeights(f: FormState) {
  return weightsByType(f.stones.flatMap((s) => {
    const quantity = number(s.quantity, 0), weight = number(s.weight, DECIMALS.carat);
    return quantity && weight && Number.isInteger(quantity) && Number.isFinite(weight) ? [{ ...s, quantity, weight }] : [];
  }));
}

/** The weight that was not typed: the group's total, or about how much one stone of the group weighs. */
export function stoneWeightNote(s: StoneForm): string | null {
  const quantity = number(s.quantity, 0), weight = number(s.weight, DECIMALS.carat);
  if (!quantity || !weight || !Number.isInteger(quantity) || !Number.isFinite(weight)) return null;
  const w = stoneWeights({ quantity, weight, weightFor: s.weightFor });
  return s.weightFor === 'group' && quantity > 1 ? `בערך ${caratText(w.each)} קראט לאבן` : `משקל כולל: ${caratText(w.total)} קראט`;
}

