import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Customer, Deal } from '../shared/model.ts';
import { sampleDeal } from './sample.ts';
import { startServer } from './server.ts';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { s = await startServer(); });
afterAll(() => s.stop());
beforeEach(async () => { for (const t of ['deals', 'customers']) await s.db.prepare(`DELETE FROM ${t}`).run(); });
const id = (n: number) => `a1b2c3d4-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cards = async (): Promise<Customer[]> => (await s.call('GET', '/customers')).body;
const card = async (name: string) => (await cards()).find((c) => c.name === name)!;
const deal = (n: number, change = {}, query = '') => s.call('PUT', `/deals/${id(n)}${query}`, sampleDeal(change));
const details = (change = {}) => ({ name: 'נועה לוי', phone: '', email: '', address: '', sourceId: '', detailsWaived: false, ...change });
const refer = (customer: object, referrer: object, more = {}) => s.call('POST', '/referrals', { customer, referrer, ...more });

it('ההמרה: כרטיס לכל שם, בלי לשנות אף עסקה', async () => {
  const old = await startServer('0007');
  try {
    const add = (n: number, customer: string, referrer: string, date: string, deleted: string | null = null) => old.db.prepare(`INSERT INTO deals
      (id, deal_date, customer_name, referrer_name, price_amount, price_currency, cost_mode, total_cost_amount, total_cost_currency, usd_rate, usd_rate_source, jewelry_type_id, gold_weight, gold_karat, gold_color, created_at, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, 'ILS', 'total', 5, 'ILS', 33790, 'manual', 'type-ring', 1, 14, 'white', ?, 'v1', ?)`).bind(id(n), date, customer, referrer, n * 100, `${date}T10:00:00.000Z`, deleted).run();
    await add(1, 'נועה לוי', 'דנה', '2026-03-01');
    await add(2, 'נועה לוי', 'רינה', '2026-01-01');
    await add(3, 'רינה', '', '2026-02-01', '2026-12-20T00:00:00.000Z');
    await add(4, "ז'אן", '', '2026-02-02');
    await add(5, 'ז׳אן', 'Dana C', '2026-02-03');
    await add(6, 'dana c', 'DANA C', '2026-02-04');
    const count = await old.db.prepare('SELECT count(*) AS n FROM deals').first('n');
    await old.migrate('0006_z', '9999');
    const list = (await old.call('GET', '/customers')).body as Customer[];
    expect(list.map((c) => c.name).sort()).toEqual(['Dana C', "ז'אן", 'דנה', 'נועה לוי', 'רינה'].sort());
    for (const c of list) expect(c.id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    const of = (name: string) => list.find((c) => c.name === name)!;
    // The earliest deal decides. Nobody becomes their own referrer.
    expect(of('נועה לוי')).toMatchObject({ referrerIds: [of('רינה').id], sourceId: 'source-referral' });
    expect(of("ז'אן").referrerIds).toEqual([of('Dana C').id]);
    expect(of('Dana C')).toMatchObject({ referrerIds: [], sourceId: '' });
    const deals = [...(await old.call('GET', '/deals')).body, ...(await old.call('GET', '/trash')).body] as Deal[];
    expect(deals).toHaveLength(count as number);
    expect(Object.fromEntries(deals.map((d) => [d.price.amount, [d.customerName, d.referrerName, d.updatedAt]]))).toEqual({
      100: ['נועה לוי', 'דנה', 'v1'], 200: ['נועה לוי', 'רינה', 'v1'], 300: ['רינה', '', 'v1'], 400: ["ז'אן", '', 'v1'], 500: ["ז'אן", 'Dana C', 'v1'], 600: ['Dana C', 'Dana C', 'v1'],
    });
  } finally {
    await old.stop();
  }
});
it('שם חדש בעסקה יוצר כרטיס אחד, גם כשהשליחה חוזרת, ושם קיים מתחבר אליו', async () => {
  const first = (await deal(1)).body;
  expect((await deal(1)).body).toEqual(first); // the answer was lost and it was sent again
  const second = (await deal(2, { customerName: ' נועה  לוי ' })).body;
  expect(second.customerId).toBe(first.customerId);
  expect(await cards()).toMatchObject([{ id: first.customerId, name: 'נועה לוי', phone: '', referrerIds: [] }]);
});
it('עסקה שלא נשמרה לא משאירה כרטיס', async () => {
  await deal(1);
  expect((await deal(1, { customerName: 'מישהו אחר' })).status).toBe(409);
  expect((await deal(2, { customerName: 'מישהו אחר', jewelryTypeId: 'x' })).status).toBe(422);
  expect((await cards()).map((c) => c.name)).toEqual(['נועה לוי']);
});
it('לקוח אחר עם אותו שם: רק בבחירה מפורשת, ואז צריך לבחור מהרשימה', async () => {
  await deal(1);
  expect((await deal(2, { customerId: id(90) }, `?others=${id(90)}`)).body.customerId).toBe(id(90));
  expect((await deal(2, { customerId: id(90) }, `?others=${id(90)}`)).status).toBe(200);
  expect(await cards()).toHaveLength(2);
  const vague = await deal(3);
  expect([vague.status, Object.keys(vague.body.fields)]).toEqual([422, ['customerName']]);
  expect((await deal(3, { customerId: id(90) })).status).toBe(200);
  // A card that no longer exists is never made again by an old form.
  expect((await deal(4, { customerId: id(91) })).body.fields.customerName).toMatch(/נמחק או אוחד/);
});
it('תיקון שם בכרטיס מופיע בכל העסקאות', async () => {
  await deal(1, { referrerName: 'רינה' });
  const noa = await card('נועה לוי'), rina = await card('רינה');
  expect((await s.call('PUT', `/customers/${noa.id}?base=${noa.updatedAt}`, details({ name: 'נועה לוי-כהן', phone: '050-1234567' }))).status).toBe(200);
  expect((await s.call('PUT', `/customers/${rina.id}?base=${rina.updatedAt}`, details({ name: 'רינה גולד' }))).status).toBe(200);
  expect((await s.call('GET', '/deals')).body).toMatchObject([{ customerName: 'נועה לוי-כהן', referrerName: 'רינה גולד' }]);
});
it('שני מכשירים לא דורסים כרטיס, ושליחה חוזרת מתקבלת', async () => {
  await s.call('PUT', `/customers/${id(50)}`, details());
  const { updatedAt } = await card('נועה לוי');
  expect((await s.call('PUT', `/customers/${id(50)}`, details())).status).toBe(200);
  expect((await s.call('PUT', `/customers/${id(50)}?base=${updatedAt}`, details({ phone: '0501234567' }))).status).toBe(200);
  const r = await s.call('PUT', `/customers/${id(50)}?base=${updatedAt}`, details({ address: 'חיפה' }));
  expect([r.status, r.body.current.phone]).toEqual([409, '0501234567']);
  expect((await s.call('PUT', `/customers/${id(51)}?base=x`, details())).status).toBe(404);
});
it('פרטים לא תקינים נדחים', async () => {
  for (const [change, path] of [[{ name: ' ' }, 'name'], [{ phone: '123' }, 'phone'], [{ phone: 'אין' }, 'phone'], [{ email: 'a@b' }, 'email'], [{ sourceId: 'type-ring' }, 'sourceId'], [{ address: 'א'.repeat(301) }, 'address']] as const) {
    const r = await s.call('PUT', `/customers/${id(50)}`, details(change));
    expect([r.status, Object.keys(r.body.fields)]).toEqual([422, [path]]);
  }
  for (const phone of ['050-1234567', '+972 50 123 4567', '(03) 123-4567']) expect((await s.call('PUT', `/customers/${crypto.randomUUID()}`, details({ phone }))).status).toBe(200);
});
it('מפנה שנרשם בעסקה מופיע בכרטיס, ומפנה נוסף רק באישור', async () => {
  await deal(1, { referrerName: 'רינה' });
  const rina = await card('רינה');
  expect(await card('נועה לוי')).toMatchObject({ referrerIds: [rina.id], sourceId: 'source-referral' });
  await deal(2, { referrerName: 'דנה' }); // no choice: the card stays
  expect((await card('נועה לוי')).referrerIds).toEqual([rina.id]);
  await deal(3, { referrerName: 'דנה' }, '?referral=add');
  const dana = await card('דנה');
  expect((await card('נועה לוי')).referrerIds.sort()).toEqual([rina.id, dana.id].sort());
  await deal(4, { referrerName: 'דנה' }, '?referral=replace');
  expect((await card('נועה לוי')).referrerIds).toEqual([dana.id]);
});
it('הפניה שהוסרה מהכרטיס לא חוזרת בעריכה אחרת של העסקה', async () => {
  const { updatedAt, customerId, referrerId } = (await deal(1, { referrerName: 'רינה' })).body;
  await s.call('DELETE', `/referrals/${customerId}/${referrerId}`);
  await deal(1, { referrerName: 'רינה', notes: 'x' }, `?base=${updatedAt}`);
  expect((await card('נועה לוי')).referrerIds).toEqual([]);
});
it('לקוח לא יכול להפנות את עצמו', async () => {
  expect(Object.keys((await deal(1, { referrerName: 'נועה לוי' })).body.fields)).toEqual(['referrerName']);
  expect((await refer({ name: 'א' }, { name: 'א' })).status).toBe(422);
  expect(await cards()).toEqual([]);
});
it('הפניה מהכרטיס של המפנה: לקוח קיים, שם חדש, ושאלה לפני מפנה שני', async () => {
  await deal(1);
  const noa = await card('נועה לוי');
  expect((await refer({ id: noa.id, name: '' }, { name: 'רינה' })).status).toBe(200);
  const rina = await card('רינה');
  expect((await refer({ name: 'לקוחה חדשה' }, { id: rina.id, name: 'רינה' })).status).toBe(200);
  expect(await card('לקוחה חדשה')).toMatchObject({ referrerIds: [rina.id], sourceId: 'source-referral' });
  const again = await refer({ id: noa.id, name: '' }, { name: 'דנה' });
  expect([again.status, again.body.needsChoice]).toEqual([409, true]);
  expect(await card('דנה')).toBeUndefined();
  await refer({ id: noa.id, name: '' }, { name: 'דנה' }, { choice: 'add' });
  expect((await card('נועה לוי')).referrerIds).toHaveLength(2);
  expect((await refer({ name: '' }, { name: 'דנה' })).status).toBe(400);
});
it('איחוד: עסקאות, פח מחזור והפניות עוברים, ושום דבר לא הולך לאיבוד', async () => {
  await deal(1, { referrerName: 'רינה' });
  const wrong = (await deal(2, { customerName: 'נעה לוי', referrerName: 'דנה' })).body;
  await deal(3, { customerName: 'נעה לוי' });
  await s.call('DELETE', `/deals/${id(3)}`);
  await deal(4, { customerName: 'משה', referrerName: 'נעה לוי' });
  await deal(5, { customerName: 'נעה לוי', referrerName: 'נועה לוי' });
  const [noa, other, rina, dana] = await Promise.all(['נועה לוי', 'נעה לוי', 'רינה', 'דנה'].map(card));
  const merge = (bases = { keep: noa!.updatedAt, other: other!.updatedAt }) => s.call('POST', `/customers/${noa!.id}/merge`, { other: other!.id, details: details({ phone: '0501234567' }), bases });
  expect((await merge({ keep: noa!.updatedAt, other: 'old' })).status).toBe(409);
  expect((await merge()).status).toBe(200);
  expect(await card('נעה לוי')).toBeUndefined();
  expect(await card('נועה לוי')).toMatchObject({ phone: '0501234567' });
  expect((await card('נועה לוי')).referrerIds.sort()).toEqual([rina!.id, dana!.id].sort());
  expect((await card('משה')).referrerIds).toEqual([noa!.id]);
  const deals = [...(await s.call('GET', '/deals')).body, ...(await s.call('GET', '/trash')).body] as Deal[];
  expect(deals.filter((d) => d.customerId === noa!.id)).toHaveLength(4);
  expect(deals.find((d) => d.id === id(4))!.referrerId).toBe(noa!.id);
  expect(deals.find((d) => d.id === id(5))!.referrerId).toBe('');
  // A form that was open on a moved deal finds out.
  expect((await deal(2, { customerName: 'נעה לוי', notes: 'x' }, `?base=${wrong.updatedAt}`)).status).toBe(409);
  expect((await merge()).status).toBe(404);
});
it('מחיקה רק כשאין עסקאות, גם לא בפח, ולא רשום כמפנה', async () => {
  await deal(1, { referrerName: 'רינה' });
  const noa = await card('נועה לוי'), rina = await card('רינה');
  const remove = async (c: Customer) => (await s.call('DELETE', `/customers/${c.id}`)).status;
  await s.call('DELETE', `/deals/${id(1)}`);
  expect([await remove(noa), await remove(rina)]).toEqual([409, 409]);
  await s.db.prepare('DELETE FROM deals').run();
  expect([await remove(rina), await remove(noa), await remove(rina)]).toEqual([409, 200, 200]);
});
it('"הפניה" קבוע, ושאר הערכים של "איך הגיע" ניתנים לעריכה', async () => {
  expect((await s.call('PATCH', '/lists/customer_source/source-referral', { name: 'x' })).status).toBe(409);
  expect((await s.call('PATCH', '/lists/customer_source/source-google', { name: 'חיפוש בגוגל' })).body.customer_source[3].name).toBe('חיפוש בגוגל');
  expect((await s.call('POST', '/lists/customer_source', { name: 'טיקטוק' })).status).toBe(200);
});
it('בלי הרשאה אין גישה ללקוחות', async () => {
  expect((await s.call('GET', '/customers', undefined, { ...s.env, LOCAL_DEV: undefined })).status).toBe(403);
});
