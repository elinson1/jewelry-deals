import { describe, expect, it } from 'vitest';
import { stoneWeights, type DealInput } from '../shared/model.ts';
import { formatMoney, parseDecimal, toDecimalText, totals, warnings } from '../shared/money.ts';
import { cleanDeal, todayInIsrael, validateDeal } from '../shared/validate.ts';
import { sampleDeal } from './sample.ts';

const ils = (amount: number) => ({ amount, currency: 'ILS' as const });
const usd = (amount: number) => ({ amount, currency: 'USD' as const });
const TODAY = '2026-12-17';
const errorsOf = (change: Partial<Record<keyof DealInput, unknown>>) => Object.keys(validateDeal({ ...sampleDeal(), ...change }, TODAY));
const stone = (change: object) => ({ stones: [{ ...sampleDeal().stones[0], ...change }] });

describe('חישובים', () => {
  it('הדוגמה מפרק 4 באיפיון', () => {
    expect(totals(sampleDeal(), 'ILS')).toEqual({ price: 1_000_000, cost: 617_900, profit: 382_100 });
    expect(totals(sampleDeal(), 'USD').profit).toBe(113_081);
  });
  it('סכום כולל בלבד מתעלם מהפירוט', () => {
    expect(totals(sampleDeal({ costMode: 'total', totalCost: usd(100_000) }), 'ILS').cost).toBe(337_900);
  });
  it('מעגל פעם אחת, בסוף', () => {
    // 3 parts of $0.01 at 3.3333 = 9.9999 agorot. Rounding each part first would give 9.
    const d = sampleDeal({ usdRate: 33_333, goldCost: usd(1), stonesCost: usd(1), laborCost: usd(1) });
    expect(totals(d, 'ILS').cost).toBe(10);
  });
  it('הפסד הוא מספר שלילי, ואפס אינו שלילי', () => {
    expect(totals(sampleDeal({ price: ils(100) }), 'ILS').profit).toBe(-617_800);
    expect(Object.is(totals(sampleDeal({ price: ils(617_900) }), 'ILS').profit, 0)).toBe(true);
  });
  it('מדויק גם בסכומים ובשער הגבוהים ביותר', () => {
    const max = usd(1_000_000_000);
    const d = sampleDeal({ usdRate: 1_000_000, price: max, goldCost: max, stonesCost: max, laborCost: max, extraCost: max });
    expect(Number.isSafeInteger(4 * max.amount * d.usdRate)).toBe(true);
    expect(totals(d, 'USD')).toEqual({ price: 1_000_000_000, cost: 4_000_000_000, profit: -3_000_000_000 });
  });
});

describe('אזהרות', () => {
  const of = (change: Partial<DealInput>) => { const d = sampleDeal(change); return warnings(d, totals(d, 'ILS').profit); };
  it('אין אזהרה בעסקה מלאה, וגם לא כשהוזנה עלות 0', () => {
    expect(of({})).toEqual([]);
    expect(of({ goldCost: ils(0) })).toEqual([]);
    expect(of({ stonesCost: null, stones: [] })).toEqual([]);
  });
  it('הפסד', () => expect(of({ price: ils(100) })).toEqual(['העלות גבוהה מהמחיר, ולכן יש הפסד.']));
  it('עלות חסרה, רק במצב פירוט', () => {
    expect(of({ stonesCost: null })).toEqual(['לא הוזנה עלות האבנים. הרווח עלול להיראות גבוה מדי.']);
    expect(of({ stonesCost: null, goldCost: null })).toEqual(['לא הוזנה עלות הזהב ולא הוזנה עלות האבנים. הרווח עלול להיראות גבוה מדי.']);
    expect(of({ costMode: 'total', totalCost: ils(5), stonesCost: null, goldCost: null })).toEqual([]);
  });
});

describe('קריאה והצגה של מספרים', () => {
  it.each([['10,000', 2, 1_000_000], ['4.2', 2, 420], [' 3.379 ', 4, 33_790], ['.5', 2, 50], ['0', 2, 0], ['1,234,567.89', 2, 123_456_789], ['1.15', 2, 115]])('%s', (text, decimals, expected) => {
    expect(parseDecimal(text, decimals, true)).toBe(expected);
  });
  it.each(['0,305', '0,500', '1,25', '01,250'])('פסיק שאינו מפריד אלפים נדחה: %s', (text) => expect(parseDecimal(text, 3, true)).toBeNull());
  it('במשקל אין פסיקים בכלל, כי 1,250 יכול להיות גם 1.250', () => expect(parseDecimal('1,250', 3)).toBeNull());
  it('סימני כיוון סמויים מהעתקה לא מפריעים', () => expect(parseDecimal('\u200f1500\u200e', 2)).toBe(150_000));
  it.each(['', '.', 'abc', '-5', '3,5', '1.234', '10,00', '1e3', '5 5'])('דוחה "%s"', (text) => expect(parseDecimal(text, 2)).toBeNull());
  it('מציג סכומים', () => {
    expect(formatMoney(1_000_000, 'ILS')).toBe('10,000 ₪');
    expect(formatMoney(113_081, 'USD')).toBe('$1,130.81');
    expect(formatMoney(-15_050, 'ILS')).toBe('-150.50 ₪');
    expect(formatMoney(123_456_700, 'ILS')).toBe('1,234,567 ₪');
    expect(formatMoney(5, 'USD')).toBe('$0.05');
  });
  it('חוזר לאותו מספר אחרי עריכה', () => {
    for (const n of [0, 1, 50, 420, 33_790, 999_999]) for (const d of [2, 3, 4]) expect(parseDecimal(toDecimalText(n, d), d)).toBe(n);
  });
});

describe('כללי השדות', () => {
  it('עסקה תקינה עוברת, גם בלי אבנים', () => {
    expect(errorsOf({})).toEqual([]);
    expect(errorsOf({ stones: [] })).toEqual([]);
  });
  it.each<[string, object, string[]]>([
    ['תאריך חסר', { dealDate: '' }, ['dealDate']],
    ['תאריך עתידי', { dealDate: '2026-12-18' }, ['dealDate']],
    ['תאריך שלא קיים', { dealDate: '2026-02-30' }, ['dealDate']],
    ['לקוח ריק', { customerName: '  ' }, ['customerName']],
    ['לקוח ארוך', { customerName: 'א'.repeat(101) }, ['customerName']],
    ['לקוח מסימנים סמויים בלבד', { customerName: '\u200f\u200e' }, ['customerName']],
    ['תאריך שער מאוחר מהעסקה', { usdRateDate: '2026-12-17' }, ['usdRate']],
    ['מחיר אפס', { price: ils(0) }, ['price']],
    ['מחיר חסר', { price: null }, ['price']],
    ['מחיר לא שלם', { price: ils(1.5) }, ['price']],
    ['מטבע לא מוכר', { price: { amount: 5, currency: 'EUR' } }, ['price']],
    ['שער אפס', { usdRate: 0 }, ['usdRate']],
    ['שער חסר גם כשהכול בשקלים', { usdRate: null, stonesCost: ils(1) }, ['usdRate']],
    ['פירוט ריק', { goldCost: null, stonesCost: null, laborCost: null }, ['goldCost']],
    ['סכום כולל חסר', { costMode: 'total' }, ['totalCost']],
    ['עלויות נוספות בלי פירוט', { extraCost: ils(100) }, ['extraCostDetails']],
    ['סוג תכשיט', { jewelryTypeId: '' }, ['jewelryTypeId']],
    ['משקל זהב', { goldWeight: 0 }, ['goldWeight']],
    ['קראט', { goldKarat: 10 }, ['goldKarat']],
    ['צבע זהב', { goldColor: 'toString' }, ['goldColor']],
    ['הערות ארוכות', { notes: 'א'.repeat(2001) }, ['notes']],
    ['כמות אבנים', stone({ quantity: 0 }), ['stones.0.quantity']],
    ['משקל אבן', stone({ weight: null }), ['stones.0.weight']],
    ['למי המשקל שייך', stone({ weightFor: 'x' }), ['stones.0.weightFor']],
    ['מקור אבן', stone({ origin: '' }), ['stones.0.origin']],
    ['צורה', stone({ shapeId: '' }), ['stones.0.shapeId']],
    ['צבע יהלום', stone({ color: 'ירוק' }), ['stones.0.color']],
    ['ניקיון יהלום', stone({ clarity: 'XX' }), ['stones.0.clarity']],
    ['ליטוש', stone({ cut: 'Super' }), ['stones.0.cut']],
  ])('%s', (_name, change, expected) => expect(errorsOf(change)).toEqual(expected));
  it('עלות אפס, צבע Fancy וטקסט חופשי באבן אחרת מותרים', () => {
    expect(errorsOf({ costMode: 'total', totalCost: ils(0) })).toEqual([]);
    expect(errorsOf(stone({ color: 'Fancy' }))).toEqual([]);
    expect(errorsOf(stone({ stoneTypeId: 'stone-sapphire', color: 'כחול עמוק', clarity: 'נקי לעין' }))).toEqual([]);
  });
  it('קלט משובש לא מפיל את הבדיקה', () => {
    for (const bad of [null, 5, [], {}, { stones: [null] }, { price: 'x', stones: 'x' }]) expect(Object.keys(validateDeal(bad)).length).toBeGreaterThan(0);
  });
  it('ניקוי מרוקן שדות שלא חלים', () => {
    const c = cleanDeal({ ...sampleDeal({ costMode: 'total', totalCost: ils(5), extraCost: ils(9), extraCostDetails: 'x', hasCertificate: false, customerName: ' נועה   לוי ' }), junk: 1 } as DealInput);
    expect(c).toMatchObject({ goldCost: null, stonesCost: null, extraCost: null, extraCostDetails: '', certificateNumber: '', customerName: 'נועה לוי' });
    expect(c).not.toHaveProperty('junk');
    expect(cleanDeal(sampleDeal({ totalCost: ils(5) })).totalCost).toBeNull();
  });
  it('אבן אחת נשקלת תמיד לבד, וקבוצה אפשר לשקול יחד', () => {
    const [one, group] = cleanDeal(sampleDeal({ stones: [
      { ...sampleDeal().stones[0]!, quantity: 1, weightFor: 'group' },
      { ...sampleDeal().stones[1]!, quantity: 3, weight: 100, weightFor: 'group' },
    ] })).stones;
    expect([one!.weightFor, group!.weightFor]).toEqual(['each', 'group']);
    expect(stoneWeights(group!)).toEqual({ each: 100 / 3, total: 100 });
    expect(stoneWeights({ quantity: 4, weight: 50, weightFor: 'each' })).toEqual({ each: 50, total: 200 });
  });
  it('"היום" הוא לפי שעון ישראל', () => expect(todayInIsrael(new Date('2026-12-16T22:30:00Z'))).toBe('2026-12-17'));
});
