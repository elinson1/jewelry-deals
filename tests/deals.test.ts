import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { sampleDeal } from './sample.ts';
import { startServer } from './server.ts';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { s = await startServer(); });
afterAll(() => s.stop());
beforeEach(async () => { await s.db.prepare('DELETE FROM deals').run(); });
const ID = 'a1b2c3d4-0000-4000-8000-000000000001', ID2 = 'a1b2c3d4-0000-4000-8000-000000000002';

it('עסקה עם שתי קבוצות אבנים נשמרת ונשלפת בשלמותה', async () => {
  expect((await s.call('PUT', `/deals/${ID}`, sampleDeal())).status).toBe(200);
  const { body } = await s.call('GET', `/deals/${ID}`);
  expect(body).toMatchObject({ id: ID, ...sampleDeal() });
  expect((await s.call('GET', '/deals')).body).toEqual([body]);
});
it('שליחה חוזרת לא יוצרת כפילות', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  const { body } = await s.call('GET', '/deals');
  expect(body).toHaveLength(1);
  expect(body[0].stones).toHaveLength(2);
});
it('עדכון מחליף את הפרטים והאבנים ושומר את מועד היצירה', async () => {
  const first = (await s.call('PUT', `/deals/${ID}`, sampleDeal())).body;
  const change = sampleDeal({ customerName: 'דניאל כהן', costMode: 'total', totalCost: { amount: 5, currency: 'ILS' }, stones: sampleDeal().stones.slice(1) });
  const { body } = await s.call('PUT', `/deals/${ID}?base=${first.updatedAt}`, change);
  expect(body).toMatchObject({ customerName: 'דניאל כהן', goldCost: null, totalCost: { amount: 5, currency: 'ILS' }, createdAt: first.createdAt });
  // In the total mode the stone groups have no cost of their own.
  expect(body.stones).toEqual(sampleDeal().stones.slice(1).map((st) => ({ ...st, cost: null, costBasis: 'total' })));
});
it('עריכה מגרסה ישנה לא דורסת שינוי ממכשיר אחר', async () => {
  const first = (await s.call('PUT', `/deals/${ID}`, sampleDeal())).body;
  const other = (await s.call('PUT', `/deals/${ID}?base=${first.updatedAt}`, sampleDeal({ notes: 'מהטלפון' }))).body;
  const r = await s.call('PUT', `/deals/${ID}?base=${first.updatedAt}`, sampleDeal({ notes: 'מהמחשב' }));
  expect([r.status, r.body.current]).toEqual([409, other]);
  expect((await s.call('GET', `/deals/${ID}`)).body.notes).toBe('מהטלפון');
  expect((await s.call('PUT', `/deals/${ID}?base=${first.updatedAt}`, sampleDeal({ notes: 'מהטלפון' }))).status).toBe(200); // a retry of the same content
  expect((await s.call('PUT', `/deals/${ID}?base=${other.updatedAt}`, sampleDeal({ notes: 'מהמחשב' }))).body.notes).toBe('מהמחשב');
});
it('עסקה חדשה עם מזהה שכבר קיים לא דורסת אותו', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  expect((await s.call('PUT', `/deals/${ID}`, sampleDeal({ customerName: 'לקוח אחר' }))).status).toBe(409);
  expect((await s.call('GET', `/deals/${ID}`)).body.customerName).toBe('נועה לוי');
});
it('50 שורות אבנים נשמרות לפי הסדר', async () => {
  const stones = Array.from({ length: 50 }, (_, i) => ({ ...sampleDeal().stones[0]!, weight: i + 1 }));
  expect((await s.call('PUT', `/deals/${ID}`, sampleDeal({ stones }))).body.stones).toEqual(stones);
});
it('אתר אחר לא יכול לקרוא או לשנות', async () => {
  for (const init of [{ headers: { 'Sec-Fetch-Site': 'cross-site' } }, { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-site' }, body: '{"name":"x"}' }]) {
    expect((await s.raw('/lists/shape', init)).status).toBe(403);
  }
  expect((await s.raw('/deals', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status).toBe(200);
  expect((await s.app.request('http://evil.example/api/deals', {}, s.env)).status).toBe(403);
});
it('עסקה לא תקינה לא נשמרת, ומוחזר השדה הבעייתי', async () => {
  const r = await s.call('PUT', `/deals/${ID}`, sampleDeal({ customerName: '' }));
  expect([r.status, Object.keys(r.body.fields)]).toEqual([422, ['customerName']]);
  const list = await s.call('PUT', `/deals/${ID}`, sampleDeal({ jewelryTypeId: 'shape-round' }));
  expect([list.status, Object.keys(list.body.fields)]).toEqual([422, ['jewelryTypeId']]);
  expect((await s.call('PUT', `/deals/${ID}`, '{bad')).status).toBe(400);
  expect((await s.call('PUT', '/deals/abc', sampleDeal())).status).toBe(400);
  expect((await s.call('GET', '/deals')).body).toEqual([]);
});
it('הכול או כלום: תקלה באבן מבטלת את כל השמירה', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  const { updatedAt } = (await s.call('GET', `/deals/${ID}`)).body;
  await s.db.prepare("CREATE TRIGGER fail_stone BEFORE INSERT ON stones WHEN NEW.position = 1 BEGIN SELECT RAISE(ABORT, 'test'); END").run();
  try {
    expect((await s.call('PUT', `/deals/${ID}?base=${updatedAt}`, sampleDeal({ customerName: 'אחר' }))).status).toBe(500);
  } finally {
    await s.db.prepare('DROP TRIGGER fail_stone').run();
  }
  expect((await s.call('GET', `/deals/${ID}`)).body).toMatchObject({ customerName: 'נועה לוי', stones: sampleDeal().stones });
});
it('מחיקה מסירה מהרשימה, שומרת את הנתונים וחוסמת עריכה', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  expect((await s.call('DELETE', `/deals/${ID}`)).status).toBe(200);
  expect((await s.call('DELETE', `/deals/${ID}`)).status).toBe(404);
  expect((await s.call('GET', `/deals/${ID}`)).status).toBe(404);
  expect((await s.call('GET', '/deals')).body).toEqual([]);
  expect((await s.call('PUT', `/deals/${ID}`, sampleDeal())).status).toBe(409);
  expect(await s.db.prepare('SELECT count(*) AS n FROM stones').first('n')).toBe(2);
});
it('תכשיט נוסף מאותה עסקה מסמן גם את התכשיט הראשון', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  await s.call('PUT', `/deals/${ID2}?partOf=${ID}`, sampleDeal({ isPartOfLargerDeal: true }));
  expect((await s.call('GET', '/deals')).body.map((d: any) => d.isPartOfLargerDeal)).toEqual([true, true]);
});
it('הרשימה מסודרת מהחדש לישן', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal({ dealDate: '2026-12-01' }));
  await s.call('PUT', `/deals/${ID2}`, sampleDeal({ dealDate: '2026-12-10' }));
  expect((await s.call('GET', '/deals')).body.map((d: any) => d.id)).toEqual([ID2, ID]);
});
it('טקסט שנראה כמו פקודה נשמר כטקסט', async () => {
  const customerName = `x'); DROP TABLE deals;-- <b>`;
  expect((await s.call('PUT', `/deals/${ID}`, sampleDeal({ customerName }))).body.customerName).toBe(customerName);
});
it('הרשימות ההתחלתיות קיימות', async () => {
  const { body } = await s.call('GET', '/lists');
  expect(body.jewelry_type.map((v: any) => v.name)).toEqual(['טבעת', 'שרשרת', 'עגילים', 'צמיד']);
  expect([body.stone_type.length, body.shape.length, body.stone_type[0].isSystem]).toEqual([4, 10, true]);
});
it('בלי ההגדרה המקומית השרת מסרב לכל בקשה', async () => {
  for (const path of ['/deals', '/lists', '/nope']) expect((await s.call('GET', path, undefined, { ...s.env, LOCAL_DEV: undefined })).status).toBe(403);
});

it('קבוצת אבנים שנשקלה יחד נשמרת כך', async () => {
  const id = 'a1b2c3d4-0000-4000-8000-0000000000aa';
  const stones = [{ ...sampleDeal().stones[1]!, quantity: 3, weight: 100, weightFor: 'group' as const }];
  expect((await s.call('PUT', `/deals/${id}`, sampleDeal({ stones }))).body.stones).toEqual(stones);
});
