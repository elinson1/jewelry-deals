import { expect, it } from 'vitest';
import type { Customer, Deal } from '../shared/model.ts';
import { cardOf, missingPhone, newIds, referrerFields } from '../src/customers.ts';

const customer = (id: string, name: string, change: Partial<Customer> = {}): Customer => ({ id, name, phone: '', email: '', address: '', sourceId: '', detailsWaived: false, referrerIds: [], createdAt: '', updatedAt: '', ...change });
const all = [customer('1', 'נועה לוי'), customer('2', 'דנה כהן'), customer('3', 'דנה כהן'), customer('4', 'רינה', { referrerIds: ['1'] }), customer('5', 'גל', { referrerIds: ['1', '2'] })];

it('שם שהוקלד מתאים לכרטיס רק כשיש אחד כזה', () => {
  expect(cardOf(all, { id: '', name: '  נועה   לוי ' })?.id).toBe('1');
  expect(cardOf(all, { id: '', name: 'דנה כהן' })).toBeUndefined();
  expect(cardOf(all, { id: '3', name: 'דנה כהן' })?.id).toBe('3');
  expect(cardOf(all, { id: '', name: '' })).toBeUndefined();
});
it('חסר טלפון: רק מי שיש לו עסקה, אין לו טלפון ולא סומן להשאיר בלי פרטים', () => {
  const deals = ['a', 'b', 'c'].map((customerId) => ({ customerId, referrerId: 'd' }) as Deal);
  const list = [customer('a', 'א'), customer('b', 'ב', { phone: '050' }), customer('c', 'ג', { detailsWaived: true }), customer('d', 'ד')];
  expect(missingPhone(list, deals).map((c) => c.id)).toEqual(['a']);
});
it('המפנה מתמלא מהכרטיס רק כשיש אחד', () => {
  expect(referrerFields(all, all[3])).toEqual({ referrerId: '1', referrerName: 'נועה לוי', referrerIsNew: false, referrerAuto: true });
  for (const c of [all[4], all[0], undefined]) expect(referrerFields(all, c)).toMatchObject({ referrerId: '', referrerName: '', referrerAuto: false });
});
it('רק לקוחות חדשים עם שם קיים נשלחים כחדשים', () => {
  expect(newIds({ id: 'x', name: 'דנה כהן', isNew: true }, { id: '1', name: 'נועה לוי' }, { id: '', name: 'חדשה', isNew: true })).toEqual(['x']);
});
