import { strFromU8, unzipSync } from 'fflate';
import { expect, it } from 'vitest';
import type { Customer, Deal, Lists } from '../shared/model.ts';
import { customersWorkbook, dealsWorkbook } from '../src/excel.ts';
import { sampleDeal } from './sample.ts';

const value = (id: string, name: string) => ({ id, name, isHidden: false, isSystem: false });
const lists: Lists = { jewelry_type: [value('type-ring', 'טבעת')], stone_type: [value('stone-diamond', 'יהלום')], shape: [value('shape-round', 'עגול')], certificate_type: [value('cert-gia', 'GIA')], customer_source: [value('source-google', 'גוגל')] };
const deal = (change = {}): Deal => ({ customerId: 'c1', referrerId: '', ...sampleDeal(change), id: 'x1', photos: ['p'], createdAt: '', updatedAt: '' });

/** Reads a sheet back as title -> value for each row. */
function read(file: Uint8Array, n: number) {
  const xml = strFromU8(unzipSync(file)[`xl/worksheets/sheet${n}.xml`]!);
  const rows = [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((r) => Object.fromEntries([...r[1]!.matchAll(/<c r="([A-Z]+)\d+"[^>]*>(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)<\/c>/gs)]
    .map((c) => [c[1]!, c[2] === undefined ? c[3]!.replaceAll('&quot;', '"') : Number(c[2])])));
  return { xml, rows: rows.slice(1).map((r) => Object.fromEntries(Object.entries(rows[0]!).map(([col, title]) => [title, r[col]]))) };
}

it('הסכומים בקובץ זהים לאלה שבמסך', () => {
  const { rows: [row], xml } = read(dealsWorkbook([deal()], lists), 1);
  expect(row).toMatchObject({
    'לקוח': 'נועה לוי', 'סוג תכשיט': 'טבעת', 'מחיר בשקלים (לפני מע"מ)': 10_000, 'עלות בשקלים (לפני מע"מ)': 6179, 'רווח בשקלים (לפני מע"מ)': 3821, 'רווח בדולרים (לפני מע"מ)': 1130.81,
    'שיעור רווח': 0.3821, 'עלות האבנים בשקלים': 3379, 'עלות הזהב שהוזנה': 2000, 'עלות הזהב הוזנה': 'עלות כוללת', 'סוג תעודה': 'GIA',
    'משקל אבנים לפי סוג': 'יהלום 1.20 קראט', 'עלות כוללת שהוזנה': undefined, 'שער יציג': 3.379, 'משקל זהב (גרם)': 4.2, 'תאריך': 46372, 'מזהה עסקה': 'x1',
  });
  expect(xml).toContain('rightToLeft="1"');
});
it('גיליון אבנים: שורה לכל אבן, עם מזהה העסקה', () => {
  const { rows } = read(dealsWorkbook([deal(), deal({ stones: [] })], lists), 2);
  expect(rows).toHaveLength(2);
  expect(rows[1]).toMatchObject({ 'המשקל הוזן': 'לאבן' });
  expect(rows[1]).toMatchObject({ 'סוג אבן': 'יהלום', 'כמות': 4, 'משקל לאבן (קראט)': 0.05, 'משקל כולל (קראט)': 0.2, 'מקור': 'מעבדה', 'מזהה עסקה': 'x1' });
  expect(rows[0]).toMatchObject({ 'עלות שהוזנה': 800, 'מטבע - עלות שהוזנה': 'דולר', 'העלות הוזנה': 'לקבוצה', 'עלות הקבוצה בשקלים': 2703.2, 'תעודה': 'כן', 'סוג תעודה': 'GIA', 'מספר תעודה': '2141' });
  expect(rows[1]).toMatchObject({ 'תעודה': 'לא' });
});
it('טקסט עם סימנים מיוחדים לא שובר את הקובץ ולא הופך לנוסחה', () => {
  const { xml } = read(dealsWorkbook([deal({ customerName: '=1+1 <a> & "b"\u0001', notes: 'שורה\nשנייה' })], lists), 1);
  expect(xml).toContain('=1+1 &lt;a&gt; &amp; &quot;b&quot;</t>');
  expect(xml).not.toContain('<f>');
});
it('קבוצה שנשקלה יחד: המשקל הכולל כפי שהוזן, ולאבן ממוצע מעוגל', () => {
  const stones = [{ ...sampleDeal().stones[1]!, quantity: 3, weight: 100, weightFor: 'group' as const }];
  const { rows } = read(dealsWorkbook([deal({ stones })], lists), 2);
  expect(rows[0]).toMatchObject({ 'כמות': 3, 'משקל לאבן (קראט)': 0.033, 'משקל כולל (קראט)': 0.1, 'המשקל הוזן': 'לכל הקבוצה' });
});
it('מי שהביא את הלקוח, באחוז מהמחיר', () => {
  const { rows: [row] } = read(dealsWorkbook([deal({ referrerName: 'רינה', referralBasis: 'percent', referralPercent: 500 })], lists), 1);
  expect(row).toMatchObject({ 'מי שהביא את הלקוח': 'רינה', 'העלות למפנה הוזנה': 'אחוז מהמחיר', 'אחוז למפנה': 0.05, 'עלות למפנה בשקלים': 500, 'עלות בשקלים (לפני מע"מ)': 6679 });
});
it('קובץ הלקוחות: פרטים, הפניות וסיכום העסקאות של כל לקוח', () => {
  const customer = (id: string, name: string, change: Partial<Customer> = {}): Customer => ({ id, name, phone: '', email: '', address: '', sourceId: '', detailsWaived: false, referrerIds: [], createdAt: '', updatedAt: '', ...change });
  const all = [customer('c1', 'נועה לוי', { phone: '050-1234567', sourceId: 'source-google', referrerIds: ['c2', 'c3'] }), customer('c2', 'רינה'), customer('c3', '=דנה')];
  const { rows } = read(customersWorkbook(all.slice(0, 2), all, [deal(), deal({ dealDate: '2026-12-01' })], lists), 1);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ 'שם': 'נועה לוי', 'טלפון': '050-1234567', 'איך הגיע': 'גוגל', 'מי הפנה': 'רינה, =דנה', 'מספר עסקאות': 2, 'עסקה אחרונה': 46372, 'סה"כ מחיר בשקלים (לפני מע"מ)': 20_000, 'סה"כ רווח בשקלים (לפני מע"מ)': 7642 });
  expect(rows[1]).toMatchObject({ 'שם': 'רינה', 'את מי הפנה': 'נועה לוי', 'מספר עסקאות': 0, 'עסקה אחרונה': undefined });
});
