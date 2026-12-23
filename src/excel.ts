import { strToU8, zipSync } from 'fflate';
import {
  GOLD_COLORS, GOLD_COST_BASIS, REFERRAL_BASIS, STONE_COST_BASIS, STONE_ORIGINS, stoneWeights, weightsByType, WEIGHT_FOR,
  type Currency, type Customer, type Deal, type Lists, type Money,
} from '../shared/model.ts';
import { costParts, margin, totals } from '../shared/money.ts';
import { byIds, referredBy } from './customers.ts';
import { caratText, nameOf } from './format.ts';

type Style = 'text' | 'head' | 'date' | 'money' | 'rate' | 'gold' | 'carat' | 'whole' | 'percent';
type Value = string | number | null;
interface Column<T> {
  title: string;
  width: number;
  style?: Style;
  value: (row: T) => Value;
}

// The position of each style here is its number in the file.
const STYLES: Style[] = ['text', 'head', 'date', 'money', 'rate', 'gold', 'carat', 'whole', 'percent'];
const FORMATS: Partial<Record<Style, string>> = {
  date: 'dd/mm/yyyy', money: '#,##0.00;[Red]-#,##0.00', rate: '0.0000', gold: '0.00', carat: '0.000', whole: '0', percent: '0.0%;[Red]-0.0%',
};

const dateValue = (iso: string | null) => (iso ? Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000) : null);
const CURRENCY: Record<Currency, string> = { ILS: 'שקל', USD: 'דולר' };

const amount = (title: string, of: (d: Deal) => Money | null): Column<Deal>[] => [
  { title, width: 14, style: 'money', value: (d) => { const m = of(d); return m && m.amount / 100; } },
  { title: `מטבע - ${title}`, width: 12, value: (d) => { const m = of(d); return m && CURRENCY[m.currency]; } },
];
const summary = (currency: Currency): Column<Deal>[] => {
  const name = currency === 'ILS' ? 'בשקלים' : 'בדולרים';
  return [
    { title: `מחיר ${name} (לפני מע"מ)`, width: 25, style: 'money', value: (d) => totals(d, currency).price / 100 },
    { title: `עלות ${name} (לפני מע"מ)`, width: 25, style: 'money', value: (d) => totals(d, currency).cost / 100 },
    { title: `רווח ${name} (לפני מע"מ)`, width: 25, style: 'money', value: (d) => totals(d, currency).profit / 100 },
  ];
};

const dealColumns = (lists: Lists): Column<Deal>[] => [
  { title: 'תאריך', width: 12, style: 'date', value: (d) => dateValue(d.dealDate) },
  { title: 'לקוח', width: 22, value: (d) => d.customerName },
  { title: 'סוג תכשיט', width: 14, value: (d) => nameOf(lists, 'jewelry_type', d.jewelryTypeId) },
  ...summary('ILS'),
  ...summary('USD'),
  // Profit out of the price: the same in both currencies.
  { title: 'שיעור רווח', width: 11, style: 'percent', value: (d) => margin(totals(d, 'ILS')) },
  ...amount('מחיר ששולם', (d) => d.price),
  { title: 'אופן הזנת העלות', width: 16, value: (d) => (d.costMode === 'total' ? 'סכום כולל' : 'פירוט') },
  ...amount('עלות כוללת שהוזנה', (d) => d.totalCost),
  ...amount('עלות הזהב שהוזנה', (d) => d.goldCost),
  { title: 'עלות הזהב הוזנה', width: 15, value: (d) => d.goldCost && GOLD_COST_BASIS[d.goldCostBasis] },
  { title: 'עלות הזהב בשקלים', width: 16, style: 'money', value: (d) => (d.goldCost ? costParts(d, 'ILS').gold / 100 : null) },
  { title: 'עלות האבנים בשקלים', width: 17, style: 'money', value: (d) => (d.stones.some((s) => s.cost) ? costParts(d, 'ILS').stones / 100 : null) },
  ...amount('עלויות נוספות', (d) => d.extraCost),
  { title: 'פירוט עלויות נוספות', width: 24, value: (d) => d.extraCostDetails },
  { title: 'מי שהביא את הלקוח', width: 20, value: (d) => d.referrerName },
  { title: 'העלות למפנה הוזנה', width: 16, value: (d) => (d.referralCost || d.referralPercent !== null ? REFERRAL_BASIS[d.referralBasis] : null) },
  ...amount('עלות למפנה שהוזנה', (d) => d.referralCost),
  { title: 'אחוז למפנה', width: 11, style: 'percent', value: (d) => (d.referralPercent === null ? null : d.referralPercent / 10_000) },
  { title: 'עלות למפנה בשקלים', width: 16, style: 'money', value: (d) => (d.referralCost || d.referralPercent !== null ? costParts(d, 'ILS').referral / 100 : null) },
  { title: 'שער יציג', width: 10, style: 'rate', value: (d) => d.usdRate / 10_000 },
  { title: 'תאריך השער', width: 12, style: 'date', value: (d) => dateValue(d.usdRateDate) },
  { title: 'מקור השער', width: 13, value: (d) => (d.usdRateSource === 'boi' ? 'בנק ישראל' : 'ידני') },
  { title: 'משקל זהב (גרם)', width: 14, style: 'gold', value: (d) => d.goldWeight / 100 },
  { title: 'קראט זהב', width: 10, style: 'whole', value: (d) => d.goldKarat },
  { title: 'צבע זהב', width: 10, value: (d) => GOLD_COLORS[d.goldColor] },
  { title: 'תעודה', width: 8, value: (d) => (d.hasCertificate ? 'כן' : 'לא') },
  { title: 'סוג תעודה', width: 11, value: (d) => nameOf(lists, 'certificate_type', d.certificateTypeId) },
  { title: 'מספר תעודה', width: 16, value: (d) => d.certificateNumber },
  { title: 'משקל אבנים לפי סוג', width: 30, value: (d) => weightsByType(d.stones).map((w) => `${nameOf(lists, 'stone_type', w.stoneTypeId)} ${caratText(w.total)} קראט`).join(', ') },
  { title: 'חלק מעסקה עם כמה תכשיטים', width: 25, value: (d) => (d.isPartOfLargerDeal ? 'כן' : 'לא') },
  { title: 'תיאור', width: 36, value: (d) => d.description },
  { title: 'הערות', width: 36, value: (d) => d.notes },
  { title: 'מספר תמונות', width: 12, style: 'whole', value: (d) => d.photos.length },
  { title: 'מזהה עסקה', width: 38, value: (d) => d.id },
];

type StoneRow = { deal: Deal; stone: Deal['stones'][number] };
const stoneColumns = (lists: Lists): Column<StoneRow>[] => [
  { title: 'תאריך', width: 12, style: 'date', value: ({ deal }) => dateValue(deal.dealDate) },
  { title: 'לקוח', width: 22, value: ({ deal }) => deal.customerName },
  { title: 'סוג תכשיט', width: 14, value: ({ deal }) => nameOf(lists, 'jewelry_type', deal.jewelryTypeId) },
  { title: 'סוג אבן', width: 14, value: ({ stone }) => nameOf(lists, 'stone_type', stone.stoneTypeId) },
  { title: 'כמות', width: 8, style: 'whole', value: ({ stone }) => stone.quantity },
  // A group weighed together has an average weight per stone, rounded to 1/1000 carat.
  { title: 'משקל לאבן (קראט)', width: 17, style: 'carat', value: ({ stone }) => Math.round(stoneWeights(stone).each) / 1000 },
  { title: 'משקל כולל (קראט)', width: 17, style: 'carat', value: ({ stone }) => stoneWeights(stone).total / 1000 },
  { title: 'המשקל הוזן', width: 13, value: ({ stone }) => (stone.quantity > 1 ? WEIGHT_FOR[stone.weightFor] : WEIGHT_FOR.each) },
  { title: 'מקור', width: 10, value: ({ stone }) => STONE_ORIGINS[stone.origin] },
  { title: 'צורה', width: 12, value: ({ stone }) => nameOf(lists, 'shape', stone.shapeId) },
  { title: 'צבע', width: 12, value: ({ stone }) => stone.color },
  { title: 'ניקיון', width: 12, value: ({ stone }) => stone.clarity },
  { title: 'ליטוש', width: 12, value: ({ stone }) => stone.cut },
  { title: 'עלות שהוזנה', width: 13, style: 'money', value: ({ stone }) => stone.cost && stone.cost.amount / 100 },
  { title: 'מטבע - עלות שהוזנה', width: 12, value: ({ stone }) => stone.cost && CURRENCY[stone.cost.currency] },
  { title: 'העלות הוזנה', width: 12, value: ({ stone }) => stone.cost && STONE_COST_BASIS[stone.costBasis] },
  { title: 'עלות הקבוצה בשקלים', width: 17, style: 'money', value: ({ deal, stone }) => (stone.cost ? costParts(deal, 'ILS').stoneGroups[deal.stones.indexOf(stone)]! / 100 : null) },
  { title: 'תעודה', width: 8, value: ({ stone }) => (stone.hasCertificate ? 'כן' : 'לא') },
  { title: 'סוג תעודה', width: 11, value: ({ stone }) => nameOf(lists, 'certificate_type', stone.certificateTypeId) },
  { title: 'מספר תעודה', width: 16, value: ({ stone }) => stone.certificateNumber },
  { title: 'מזהה עסקה', width: 38, value: ({ deal }) => deal.id },
];

/** A two-sheet Excel file: one row per item, and one row per stone. */
export function dealsWorkbook(deals: Deal[], lists: Lists): Uint8Array<ArrayBuffer> {
  return workbook([
    ['עסקאות', sheet(dealColumns(lists), deals)],
    ['אבנים', sheet(stoneColumns(lists), deals.flatMap((deal) => deal.stones.map((stone) => ({ deal, stone }))))],
  ]);
}

/** One row per customer: the only file with contact details. `all` is needed for the names of referrers who are not in the rows. */
export function customersWorkbook(rows: Customer[], all: Customer[], deals: Deal[], lists: Lists): Uint8Array<ArrayBuffer> {
  const own = (c: Customer) => deals.filter((d) => d.customerId === c.id);
  const sum = (c: Customer, of: 'price' | 'profit') => own(c).reduce((n, d) => n + totals(d, 'ILS')[of], 0) / 100;
  const names = (list: Customer[]) => list.map((c) => c.name).join(', ');
  return workbook([['לקוחות', sheet<Customer>([
    { title: 'שם', width: 24, value: (c) => c.name },
    { title: 'טלפון', width: 18, value: (c) => c.phone },
    { title: 'מייל', width: 28, value: (c) => c.email },
    { title: 'כתובת', width: 32, value: (c) => c.address },
    { title: 'איך הגיע', width: 16, value: (c) => nameOf(lists, 'customer_source', c.sourceId) },
    { title: 'מי הפנה', width: 24, value: (c) => names(byIds(all, c.referrerIds)) },
    { title: 'את מי הפנה', width: 30, value: (c) => names(referredBy(all, c.id)) },
    { title: 'מספר עסקאות', width: 13, style: 'whole', value: (c) => own(c).length },
    { title: 'עסקה אחרונה', width: 13, style: 'date', value: (c) => dateValue(own(c).map((d) => d.dealDate).sort().at(-1) ?? null) },
    { title: 'סה"כ מחיר בשקלים (לפני מע"מ)', width: 28, style: 'money', value: (c) => sum(c, 'price') },
    { title: 'סה"כ רווח בשקלים (לפני מע"מ)', width: 28, style: 'money', value: (c) => sum(c, 'profit') },
    { title: 'מזהה לקוח', width: 38, value: (c) => c.id },
  ], rows)]]);
}

/** Also drops control characters, which are not allowed in the file and would make Excel refuse it. */
const escape = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').toWellFormed()
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letters = (i: number): string => (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

function cell(value: Value, style: Style, at: string): string {
  if (value === null || value === '') return '';
  const s = STYLES.indexOf(style);
  // Text is always stored as text, so a name that starts with "=" never runs as a formula.
  return typeof value === 'number' ? `<c r="${at}" s="${s}"><v>${value}</v></c>` : `<c r="${at}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}
function sheet<T>(columns: Column<T>[], rows: T[]): string {
  const line = (n: number, cells: string[]) => `<row r="${n}">${cells.join('')}</row>`;
  const area = `A1:${letters(columns.length - 1)}${rows.length + 1}`;
  return `${XML}<worksheet ${MAIN}><dimension ref="${area}"/><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${line(1, columns.map((c, i) => cell(c.title, 'head', `${letters(i)}1`)))}`
    + rows.map((row, r) => line(r + 2, columns.map((c, i) => cell(c.value(row), c.style ?? 'text', `${letters(i)}${r + 2}`)))).join('')
    + `</sheetData><autoFilter ref="${area}"/></worksheet>`;
}
function workbook(sheets: [name: string, xml: string][]): Uint8Array<ArrayBuffer> {
  const formats = STYLES.filter((s) => FORMATS[s]);
  const styles = `${XML}<styleSheet ${MAIN}><numFmts count="${formats.length}">${formats.map((s, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escape(FORMATS[s]!)}"/>`).join('')}</numFmts>`
    + '<fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE4EEEB"/></patternFill></fill></fills>'
    + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
    + `<cellXfs count="${STYLES.length}">${STYLES.map((s) => (s === 'head' ? '<xf fontId="1" fillId="2" applyFont="1" applyFill="1"/>' : FORMATS[s] ? `<xf numFmtId="${164 + formats.indexOf(s)}" applyNumberFormat="1"/>` : '<xf/>')).join('')}</cellXfs></styleSheet>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TYPE}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook ${MAIN} xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${sheets.map(([name], i) => `<sheet name="${escape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styles,
    ...Object.fromEntries(sheets.map(([, xml], i) => [`xl/worksheets/sheet${i + 1}.xml`, xml])),
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
}
