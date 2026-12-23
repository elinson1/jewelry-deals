import {
  cleanName, CUTS, DIAMOND_CLARITIES, DIAMOND_COLORS, DIAMOND_ID, GOLD_COLORS, GOLD_COST_BASIS, GOLD_KARATS, REFERRAL_BASIS, STONE_COST_BASIS, STONE_ORIGINS, WEIGHT_FOR,
  type CustomerInput, type DealInput, type FieldErrors, type Money, type StoneInput,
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
  const money = (key: string, min: number, required: boolean, obj: Obj = d, path = key) => {
    const v = obj[key];
    if (v === null || v === undefined) {
      if (required) errors[path] = REQUIRED;
    } else if (!isObj(v) || !isInt(v.amount, 0, Number.MAX_SAFE_INTEGER) || (v.currency !== 'ILS' && v.currency !== 'USD')) {
      errors[path] = 'צריך להזין סכום במספרים, עד שתי ספרות אחרי נקודה, למשל 1,500.50';
    } else if (v.amount < min) errors[path] = 'הסכום צריך להיות גדול מ-0';
    else if (v.amount > MAX_MONEY) errors[path] = 'הסכום גבוה מדי. אפשר עד 10 מיליון';
  };
  const certificate = (obj: Obj, at: (key: string) => string) => {
    if (typeof obj.hasCertificate !== 'boolean') errors[at('hasCertificate')] = CHOOSE;
    if (!obj.hasCertificate) return;
    if (typeof obj.certificateTypeId !== 'string') errors[at('certificateTypeId')] = CHOOSE;
    text(obj, 'certificateNumber', 100, at('certificateNumber'));
  };

  if (!d.dealDate) errors.dealDate = REQUIRED;
  else if (!isRealDate(d.dealDate) || d.dealDate < '2000-01-01') errors.dealDate = 'התאריך אינו תקין';
  else if (d.dealDate > today) errors.dealDate = 'אי אפשר לבחור תאריך עתידי';
  text(d, 'customerName', 100, 'customerName', true);
  for (const [key, path] of [['customerId', 'customerName'], ['referrerId', 'referrerName']] as const) {
    if (d[key] !== undefined && (typeof d[key] !== 'string' || d[key].length > 50)) errors[path] = CHOOSE;
  }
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
    money('goldCost', 0, false);
    if (!has(GOLD_COST_BASIS, d.goldCostBasis)) errors.goldCost ??= CHOOSE;
    money('extraCost', 0, false);
    const stoneCosts = Array.isArray(d.stones) && d.stones.some((s) => isObj(s) && s.cost !== null && s.cost !== undefined);
    if ((d.goldCost === null || d.goldCost === undefined) && (d.extraCost === null || d.extraCost === undefined) && !stoneCosts) errors.goldCost = NEED_COST;
    if (isObj(d.extraCost) && Number(d.extraCost.amount) > 0) text(d, 'extraCostDetails', 500, 'extraCostDetails', true);
  } else errors.costMode = CHOOSE;
  if (d.referralBasis === 'percent') {
    const v = d.referralPercent;
    if (v !== null && v !== undefined && !isInt(v, 0, 10_000)) errors.referralPercent = 'צריך להזין אחוז בין 0 ל-100, עד 2 ספרות אחרי נקודה, למשל 10 או 7.5';
  } else if (d.referralBasis === 'amount') money('referralCost', 0, false);
  else errors.referralBasis = CHOOSE;
  if (!errors.referrerName) text(d, 'referrerName', 100);

  if (typeof d.jewelryTypeId !== 'string' || !d.jewelryTypeId) errors.jewelryTypeId = CHOOSE;
  text(d, 'description', 2000);
  if (d.goldWeight === null || d.goldWeight === undefined) errors.goldWeight = REQUIRED;
  else if (!isInt(d.goldWeight, 1, 1_000_000)) errors.goldWeight = 'צריך להזין משקל גדול מ-0 ועד 10,000, עד שתי ספרות אחרי נקודה: 0.5 ולא 0,5';
  if (!GOLD_KARATS.includes(d.goldKarat as never)) errors.goldKarat = CHOOSE;
  if (!has(GOLD_COLORS, d.goldColor)) errors.goldColor = CHOOSE;
  certificate(d, (key) => key);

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
    if (d.costMode === 'breakdown') money('cost', 0, false, s, at('cost'));
    if (!has(STONE_COST_BASIS, s.costBasis)) errors[at('cost')] ??= CHOOSE;
    certificate(s, at);
  });
  return errors;
}

/** Keeps only known fields of a valid deal and empties those that do not apply, so no two numbers can contradict. */
export function cleanDeal(d: DealInput): DealInput {
  const money = (m: Money | null | undefined) => (m ? { amount: m.amount, currency: m.currency } : null);
  const parts = d.costMode === 'breakdown';
  const extraCost = parts ? money(d.extraCost) : null;
  const percent = d.referralBasis === 'percent';
  return {
    dealDate: d.dealDate,
    customerId: d.customerId ?? '',
    customerName: cleanName(d.customerName),
    notes: d.notes.trim(),
    isPartOfLargerDeal: d.isPartOfLargerDeal,
    price: money(d.price)!,
    costMode: d.costMode,
    totalCost: parts ? null : money(d.totalCost),
    goldCost: parts ? money(d.goldCost) : null,
    goldCostBasis: parts && d.goldCost ? d.goldCostBasis : 'total',
    extraCost,
    extraCostDetails: extraCost?.amount ? d.extraCostDetails.trim() : '',
    referralBasis: d.referralBasis,
    referralCost: percent ? null : money(d.referralCost),
    referralPercent: percent ? d.referralPercent ?? null : null,
    referrerId: d.referrerId ?? '',
    referrerName: cleanName(d.referrerName),
    usdRate: d.usdRate,
    usdRateDate: d.usdRateSource === 'boi' ? d.usdRateDate : null,
    usdRateSource: d.usdRateSource,
    jewelryTypeId: d.jewelryTypeId,
    description: d.description.trim(),
    goldWeight: d.goldWeight,
    goldKarat: d.goldKarat,
    goldColor: d.goldColor,
    hasCertificate: d.hasCertificate,
    certificateTypeId: d.hasCertificate ? d.certificateTypeId : '',
    certificateNumber: d.hasCertificate ? d.certificateNumber.trim() : '',
    stones: d.stones.map((s): StoneInput => {
      const cost = parts ? money(s.cost) : null;
      return {
        stoneTypeId: s.stoneTypeId, quantity: s.quantity, weight: s.weight, weightFor: s.quantity === 1 ? 'each' : s.weightFor, origin: s.origin,
        shapeId: s.shapeId, color: s.color.trim(), clarity: s.clarity.trim(), cut: s.cut,
        cost, costBasis: cost ? s.costBasis : 'total',
        hasCertificate: s.hasCertificate, certificateTypeId: s.hasCertificate ? s.certificateTypeId : '', certificateNumber: s.hasCertificate ? s.certificateNumber.trim() : '',
      };
    }),
  };
}

/** The rules of a customer card. Only the name is required. */
export function validateCustomer(value: unknown): FieldErrors {
  const errors: FieldErrors = {};
  if (!isObj(value)) return { form: 'הנתונים שנשלחו אינם תקינים' };
  const long = (key: string, max: number) => {
    const v = value[key];
    if (typeof v !== 'string') errors[key] = REQUIRED;
    else if (v.trim().length > max) errors[key] = `אפשר לכתוב עד ${max} תווים`;
    return errors[key] ? '' : cleanName(v as string);
  };
  if (!long('name', 100) && !errors.name) errors.name = REQUIRED;
  const phone = long('phone', 30), email = long('email', 200);
  if (phone && (!/^[\d\s+().*\-]+$/.test(phone) || phone.replace(/\D/g, '').length < 7)) errors.phone = 'צריך להזין מספר טלפון, למשל 050-1234567';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'צריך להזין כתובת מייל, למשל name@example.com';
  long('address', 300);
  if (typeof value.sourceId !== 'string') errors.sourceId = CHOOSE;
  if (typeof value.detailsWaived !== 'boolean') errors.detailsWaived = CHOOSE;
  return errors;
}
export const cleanCustomer = (c: CustomerInput): CustomerInput => ({
  name: cleanName(c.name), phone: cleanName(c.phone), email: cleanName(c.email), address: cleanName(c.address), sourceId: c.sourceId, detailsWaived: c.detailsWaived,
});
