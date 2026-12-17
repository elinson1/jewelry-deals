import { expect, it } from 'vitest';
import { filterDeals, NO_FILTER, type Filter } from '../shared/filter.ts';
import type { Deal, Lists } from '../shared/model.ts';
import { sampleDeal } from './sample.ts';

const type = (id: string, name: string) => ({ id, name, isHidden: false, isSystem: false });
const lists: Lists = { jewelry_type: [type('r', 'טבעת'), type('w', 'טבעת נישואין'), type('e', 'עגילים')], stone_type: [], shape: [] };
const deals = [
  ['1', 'נועה כהן', 'r', '2026-12-10'], ['2', 'Dana Cohen', 'w', '2026-11-30'], ['3', 'משה כהן', 'e', '2026-12-01'], ['4', 'יעל לוי', 'r', '2026-12-31'],
].map(([id, customerName, jewelryTypeId, dealDate]) => ({ ...sampleDeal({ customerName, jewelryTypeId, dealDate }), id })) as Deal[];
const ids = (f: Partial<Filter>) => filterDeals(deals, lists, { ...NO_FILTER, ...f }).map((d) => d.id).join('');

it.each<[string, Partial<Filter>, string]>([
  ['בלי סינון', {}, '1234'],
  ['חלק משם הלקוח', { customer: 'כהן' }, '13'],
  ['אותיות גדולות וקטנות ורווחים', { customer: '  dana  COHEN ' }, '2'],
  ['סימנים סמויים שהגיעו מהעתקה', { customer: '\u200fכהן\u200e' }, '13'],
  ['תחילת שם הסוג', { type: 'טב' }, '124'],
  ['שם מלא של סוג מחזיר רק אותו', { type: 'טבעת' }, '14'],
  ['סוג שלא קיים', { type: 'שעון' }, ''],
  ['הסוג נבדק מתחילת השם', { type: 'נישואין' }, ''],
  ['מתאריך, כולל', { from: '2026-12-10' }, '14'],
  ['עד תאריך, כולל', { to: '2026-12-01' }, '23'],
  ['טווח', { from: '2026-12-01', to: '2026-12-10' }, '13'],
  ['הכול יחד', { customer: 'כהן', type: 'טבעת', from: '2026-12-01', to: '2026-12-31' }, '1'],
])('%s', (_, f, expected) => expect(ids(f)).toBe(expected));
