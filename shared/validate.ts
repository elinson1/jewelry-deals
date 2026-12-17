import {
  cleanName, COST_PARTS, CUTS, DIAMOND_CLARITIES, DIAMOND_COLORS, DIAMOND_ID, GOLD_COLORS, GOLD_KARATS, STONE_ORIGINS, WEIGHT_FOR,
  type DealInput, type FieldErrors, type Money, type StoneInput,
} from './model.ts';

// 10 million per amount and a rate of up to 100 keep every calculation exact.
const MAX_MONEY = 1_000_000_000;
const MAX_RATE = 1_000_000;
const MAX_STONES = 50;

export function todayInIsrael(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function isRealDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Shown on the first cost field when none was filled in. */
export const NEED_COST = 'צריך להזין לפחות עלות אחת, או לעבור לסכום כולל';
const REQUIRED = 'צריך למלא את השדה הזה';
const CHOOSE = 'צריך לבחור ערך';
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
const has = (map: object, key: unknown) => typeof key === 'string' && Object.hasOwn(map, key);

/** Checks every rule in chapter 3 of the spec. An empty result means the deal is valid. */
export function validateDeal(value: unknown, today = todayInIsrael()): FieldErrors {
  const errors: FieldErrors = {};
  if (!isObj(value)) return { form: 'הנתונים שנשלחו אינם תקינים' };
  const d = value;
  const text = (obj: Obj, key: string, max: number, path = key, required = false) => {
    const v = obj[key];
    if (typeof v !== 'string') errors[path] = REQUIRED;
    else if (required && !cleanName(v)) errors[path] = REQUIRED;
    else if (v.trim().length > max) errors[path] = `אפשר לכתוב עד ${max.toLocaleString('en-US')} תווים`;
  };
  const money = (key: string, min: number, required: boolean) => {
    const v = d[key];
    if (v === null || v === undefined) {
      if (required) errors[key] = REQUIRED;
    } else if (!isObj(v) || !isInt(v.amount, 0, Number.MAX_SAFE_INTEGER) || (v.currency !== 'ILS' && v.currency !== 'USD')) {
      errors[key] = 'צריך להזין סכום במספרים, עד שתי ספרות אחרי נקודה, למשל 1,500.50';
    } else if (v.amount < min) errors[key] = 'הסכום צריך להיות גדול מ-0';
    else if (v.amount > MAX_MONEY) errors[key] = 'הסכום גבוה מדי. אפשר עד 10 מיליון';
  };

  if (!d.dealDate) errors.dealDate = REQUIRED;
  else if (!isRealDate(d.dealDate) || d.dealDate < '2000-01-01') errors.dealDate = 'התאריך אינו תקין';
  else if (d.dealDate > today) errors.dealDate = 'אי אפשר לבחור תאריך עתידי';
  text(d, 'customerName', 100, 'customerName', true);
  text(d, 'notes', 2000);
  if (typeof d.isPartOfLargerDeal !== 'boolean') errors.isPartOfLargerDeal = CHOOSE;

  if (d.usdRate === null || d.usdRate === undefined) errors.usdRate = REQUIRED;
  else if (!isInt(d.usdRate, 1, MAX_RATE)) errors.usdRate = 'צריך להזין שער גדול מ-0 ועד 100, עד 4 ספרות אחרי נקודה, למשל 3.379';
  if (d.usdRateSource !== 'boi' && d.usdRateSource !== 'manual') errors.usdRate ??= REQUIRED;
  if (d.usdRateSource === 'boi' && !isRealDate(d.usdRateDate)) errors.usdRate ??= REQUIRED;
  else if (d.usdRateSource === 'boi' && isRealDate(d.dealDate) && (d.usdRateDate as string) > d.dealDate) errors.usdRate ??= 'תאריך השער מאוחר מתאריך העסקה';

  money('price', 1, true);
  if (d.costMode === 'total') money('totalCost', 0, true);
  else if (d.costMode === 'breakdown') {
    for (const part of COST_PARTS) money(part, 0, false);
    if (COST_PARTS.every((part) => d[part] === null || d[part] === undefined)) errors.goldCost = NEED_COST;
    if (isObj(d.extraCost) && Number(d.extraCost.amount) > 0) text(d, 'extraCostDetails', 500, 'extraCostDetails', true);
  } else errors.costMode = CHOOSE;

  if (typeof d.jewelryTypeId !== 'string' || !d.jewelryTypeId) errors.jewelryTypeId = CHOOSE;
  text(d, 'description', 2000);
  if (d.goldWeight === null || d.goldWeight === undefined) errors.goldWeight = REQUIRED;
  else if (!isInt(d.goldWeight, 1, 1_000_000)) errors.goldWeight = 'צריך להזין משקל גדול מ-0 ועד 10,000, עד שתי ספרות אחרי נקודה: 0.5 ולא 0,5';
  if (!GOLD_KARATS.includes(d.goldKarat as never)) errors.goldKarat = CHOOSE;
  if (!has(GOLD_COLORS, d.goldColor)) errors.goldColor = CHOOSE;
  if (typeof d.hasCertificate !== 'boolean') errors.hasCertificate = CHOOSE;
  if (d.hasCertificate) text(d, 'certificateNumber', 100);

  if (!Array.isArray(d.stones)) errors.stones = 'רשימת האבנים אינה תקינה';
  else if (d.stones.length > MAX_STONES) errors.stones = `אפשר להוסיף עד ${MAX_STONES} שורות אבנים`;
  else d.stones.forEach((s: unknown, i) => {
    const at = (key: string) => `stones.${i}.${key}`;
    if (!isObj(s)) { errors[at('stoneTypeId')] = CHOOSE; return; }
    if (typeof s.stoneTypeId !== 'string' || !s.stoneTypeId) errors[at('stoneTypeId')] = CHOOSE;
    if (!isInt(s.quantity, 1, 10_000)) errors[at('quantity')] = 'צריך להזין מספר שלם, בין 1 ל-10,000';
    if (s.weight === null || s.weight === undefined) errors[at('weight')] = REQUIRED;
    else if (!isInt(s.weight, 1, 1_000_000)) errors[at('weight')] = 'צריך להזין משקל גדול מ-0 ועד 1,000, עד 3 ספרות אחרי נקודה: 0.5 ולא 0,5';
    if (!has(WEIGHT_FOR, s.weightFor)) errors[at('weightFor')] = CHOOSE;
    if (!has(STONE_ORIGINS, s.origin)) errors[at('origin')] = CHOOSE;
    if (typeof s.shapeId !== 'string' || !s.shapeId) errors[at('shapeId')] = CHOOSE;
    const diamond = s.stoneTypeId === DIAMOND_ID;
    text(s, 'color', 50, at('color'));
    text(s, 'clarity', 50, at('clarity'));
    if (diamond && s.color && !DIAMOND_COLORS.includes(s.color as string)) errors[at('color')] = CHOOSE;
    if (diamond && s.clarity && !DIAMOND_CLARITIES.includes(s.clarity as string)) errors[at('clarity')] = CHOOSE;
    if (s.cut !== '' && !CUTS.includes(s.cut as string)) errors[at('cut')] = CHOOSE;
  });
  return errors;
}

/** Keeps only known fields of a valid deal and empties those that do not apply, so no two numbers can contradict. */
export function cleanDeal(d: DealInput): DealInput {
  const money = (m: Money | null | undefined) => (m ? { amount: m.amount, currency: m.currency } : null);
  const parts = d.costMode === 'breakdown';
  const extraCost = parts ? money(d.extraCost) : null;
  return {
    dealDate: d.dealDate,
    customerName: cleanName(d.customerName),
    notes: d.notes.trim(),
    isPartOfLargerDeal: d.isPartOfLargerDeal,
    price: money(d.price)!,
    costMode: d.costMode,
    totalCost: parts ? null : money(d.totalCost),
    goldCost: parts ? money(d.goldCost) : null,
    stonesCost: parts ? money(d.stonesCost) : null,
    laborCost: parts ? money(d.laborCost) : null,
    extraCost,
    extraCostDetails: extraCost?.amount ? d.extraCostDetails.trim() : '',
    usdRate: d.usdRate,
    usdRateDate: d.usdRateSource === 'boi' ? d.usdRateDate : null,
    usdRateSource: d.usdRateSource,
    jewelryTypeId: d.jewelryTypeId,
    description: d.description.trim(),
    goldWeight: d.goldWeight,
    goldKarat: d.goldKarat,
    goldColor: d.goldColor,
    hasCertificate: d.hasCertificate,
    certificateNumber: d.hasCertificate ? d.certificateNumber.trim() : '',
    stones: d.stones.map((s): StoneInput => ({
      stoneTypeId: s.stoneTypeId, quantity: s.quantity, weight: s.weight, weightFor: s.quantity === 1 ? 'each' : s.weightFor, origin: s.origin,
      shapeId: s.shapeId, color: s.color.trim(), clarity: s.clarity.trim(), cut: s.cut,
    })),
  };
}
