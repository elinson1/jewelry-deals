import { expect, it } from 'vitest';
import { filterDeals, isFiltered, NO_FILTER, type Filter } from '../shared/filter.ts';
import type { Deal, Lists } from '../shared/model.ts';
import { sampleDeal } from './sample.ts';

const type = (id: string, name: string) => ({ id, name, isHidden: false, isSystem: false });
const lists: Lists = { jewelry_type: [type('r', 'טבעת'), type('w', 'טבעת נישואין'), type('e', 'עגילים')], stone_type: [], shape: [], certificate_type: [], customer_source: [] };
const deals = [
  ['1', 'נועה כהן', 'r', '2026-12-10', 'סוליטר קלאסי', ''],
  ['2', 'Dana Cohen', 'w', '2026-11-30', '', 'ביקשה אריזת מתנה'],
  ['3', 'משה כהן', 'e', '2026-12-01', 'עגילי טיפה', 'לבדוק סגירה'],
  ['4', 'יעל לוי', 'r', '2026-12-31', 'טבעת עם סוליטר', ''],
].map(([id, customerName, jewelryTypeId, dealDate, description, notes]) => ({ ...sampleDeal({ customerName, jewelryTypeId, dealDate, description, notes, referrerName: id === '3' ? 'רינה גולד' : '' }), id })) as Deal[];
const ids = (f: Partial<Filter>) => filterDeals(deals, lists, { ...NO_FILTER, ...f }).map((d) => d.id).join('');

it.each<[string, Partial<Filter>, string]>([
  ['בלי סינון', {}, '1234'],
  ['חלק משם הלקוח', { text: 'כהן' }, '13'],
  ['אותיות גדולות וקטנות ורווחים', { text: '  dana  COHEN ' }, '2'],
  ['סימנים סמויים שהגיעו מהעתקה', { text: '‏כהן‎' }, '13'],
  ['מילים בסדר אחר', { text: 'כהן נועה' }, '1'],
  ['בתיאור', { text: 'סוליטר' }, '14'],
  ['בהערות', { text: 'אריזת' }, '2'],
  ['בשם מי שהביא את הלקוח', { text: 'רינה' }, '3'],
  ['מילה בשם ומילה בתיאור', { text: 'משה טיפה' }, '3'],
  ['כל המילים צריכות להופיע', { text: 'נועה טיפה' }, ''],
  ['סוג אחד, מדויק', { types: ['r'] }, '14'],
  ['כמה סוגים', { types: ['w', 'e'] }, '23'],
  ['סוג בלי עסקאות', { types: ['x'] }, ''],
  ['מתאריך, כולל', { from: '2026-12-10' }, '14'],
  ['עד תאריך, כולל', { to: '2026-12-01' }, '23'],
  ['טווח', { from: '2026-12-01', to: '2026-12-10' }, '13'],
  ['הכול יחד', { text: 'כהן', types: ['r', 'e'], from: '2026-12-05', to: '2026-12-31' }, '1'],
])('%s', (_, f, expected) => expect(ids(f)).toBe(expected));

it('לקוח שנבחר מהרשימה: רק העסקאות שלו, גם כשיש שם דומה', () => {
  const own = deals.map((d) => ({ ...d, customerId: d.id === '3' ? 'c3' : 'c1' }));
  const found = (f: Partial<Filter>) => filterDeals(own, lists, { ...NO_FILTER, ...f }).map((d) => d.id).join('');
  expect(found({ customerId: 'c3' })).toBe('3');
  expect(found({ customerId: 'c1', types: ['r'] })).toBe('14');
  expect(isFiltered({ ...NO_FILTER, customerId: 'c1' })).toBe(true);
});

it('יודע מתי יש סינון', () => {
  expect(isFiltered(NO_FILTER)).toBe(false);
  expect(isFiltered({ ...NO_FILTER, text: '  ' })).toBe(false);
  expect(isFiltered({ ...NO_FILTER, types: ['r'] })).toBe(true);
});
