import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { restoreBackup } from '../scripts/restore.ts';
import { backupDue, type Deal } from '../shared/model.ts';
import { buildBackup } from '../src/backup.ts';
import { purgeTrash } from '../worker/deals.ts';
import { sampleDeal } from './sample.ts';
import { startServer } from './server.ts';

type Server = Awaited<ReturnType<typeof startServer>>;
let s: Server;
beforeAll(async () => { s = await startServer(); });
afterAll(() => s.stop());
beforeEach(async () => { for (const t of ['deals', 'customers']) await s.db.prepare(`DELETE FROM ${t}`).run(); });
const ID = 'a1b2c3d4-0000-4000-8000-000000000001', ID2 = 'a1b2c3d4-0000-4000-8000-000000000002';
const PHOTO = 'b1b2c3d4-0000-4000-8000-000000000001', PHOTO2 = 'b1b2c3d4-0000-4000-8000-000000000002';
const jpeg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, n]);
async function addPhoto(deal: string, id: string, n: number) {
  const body = new FormData();
  body.set('id', id);
  body.set('file', new Blob([jpeg(n)]));
  body.set('thumb', new Blob([jpeg(n + 1)]));
  expect((await s.raw(`/deals/${deal}/photos`, { method: 'POST', body })).status).toBe(200);
}
const deletedDaysAgo = (id: string, days: number) =>
  s.db.prepare('UPDATE deals SET deleted_at = ? WHERE id = ?').bind(new Date(Date.now() - days * 86_400_000).toISOString(), id).run();
const get = (server: Server) => (url: string) => server.raw(url.replace('/api', ''));
const join = (parts: Uint8Array<ArrayBuffer>[]) => new Blob(parts).arrayBuffer().then((b) => new Uint8Array(b));

it('עסקה שנמחקה מופיעה בפח וחוזרת עם האבנים והתמונות', async () => {
  const before = (await s.call('PUT', `/deals/${ID}`, sampleDeal())).body;
  await addPhoto(ID, PHOTO, 1);
  expect((await s.call('GET', '/trash')).body).toEqual([]);
  await s.call('DELETE', `/deals/${ID}`);
  expect((await s.call('GET', '/trash')).body).toMatchObject([{ id: ID, photos: [PHOTO], deletedAt: expect.any(String) }]);
  expect((await s.call('POST', `/deals/${ID}/restore`)).status).toBe(200);
  expect((await s.call('GET', `/deals/${ID}`)).body).toEqual({ ...before, photos: [PHOTO] });
  expect((await s.call('GET', '/trash')).body).toEqual([]);
  expect((await s.call('POST', `/deals/${ID}/restore`)).status).toBe(404);
});
it('אחרי 30 יום העסקה נמחקת לצמיתות עם התמונות, ורק היא', async () => {
  for (const id of [ID, ID2]) await s.call('PUT', `/deals/${id}`, sampleDeal());
  await addPhoto(ID, PHOTO, 1);
  await addPhoto(ID2, PHOTO2, 1);
  await deletedDaysAgo(ID, 31);
  await deletedDaysAgo(ID2, 29);
  expect((await s.call('GET', '/trash')).body.map((d: Deal) => d.id)).toEqual([ID2]);
  expect((await s.call('POST', `/deals/${ID}/restore`)).status).toBe(404);
  expect(await purgeTrash(s.env)).toBe(1);
  expect((await s.env.PHOTOS.list({ prefix: ID })).objects).toEqual([]);
  expect((await s.env.PHOTOS.list({ prefix: ID2 })).objects).toHaveLength(2);
  expect(await s.db.prepare('SELECT count(*) AS n FROM stones WHERE deal_id = ?').bind(ID).first('n')).toBe(0);
  expect(await purgeTrash(s.env)).toBe(0);
  expect((await s.call('POST', `/deals/${ID2}/restore`)).status).toBe(200);
});
it('שחזור גיבוי למערכת ריקה מחזיר את כל הנתונים והתמונות', async () => {
  const type = (await s.call('POST', '/lists/jewelry_type', { name: 'סיכה' })).body.id;
  await s.call('PATCH', '/lists/shape/shape-heart', { isHidden: true });
  await s.call('PUT', `/deals/${ID}`, sampleDeal({ jewelryTypeId: type, referrerName: 'רינה', notes: 'שורה\n"שנייה" 😀' }));
  await addPhoto(ID, PHOTO, 1);
  await addPhoto(ID, PHOTO2, 7);
  await s.call('PUT', `/deals/${ID2}`, sampleDeal());
  await s.call('DELETE', `/deals/${ID2}`);
  const { parts, missing } = await buildBackup((await s.call('GET', '/backup')).body, undefined, get(s));
  expect(missing).toBe(0);
  const zip = await join(parts);

  const empty = await startServer();
  try {
    expect(await restoreBackup(zip, empty.env)).toEqual({ deals: 2, stones: 4, photos: 2, missingPhotos: 0 });
    for (const path of ['/deals', '/lists', '/trash', '/customers']) expect((await empty.call('GET', path)).body).toEqual((await s.call('GET', path)).body);
    for (const path of [PHOTO, PHOTO2, `${PHOTO2}?size=small`]) {
      expect(await (await empty.raw(`/photos/${path}`)).arrayBuffer()).toEqual(await (await s.raw(`/photos/${path}`)).arrayBuffer());
    }
    await expect(restoreBackup(zip, empty.env)).rejects.toThrow('already has deals');
  } finally {
    await empty.stop();
  }
});
it('גיבוי ישן, מלפני 2026-12-23, משוחזר כמו שמסד הנתונים עודכן', async () => {
  // Saved without certificates, so the rows below look like the ones an old version wrote.
  const plain = (change = {}) => sampleDeal({ hasCertificate: false, certificateTypeId: '', certificateNumber: '', stones: sampleDeal().stones.map((st) => ({ ...st, hasCertificate: false, certificateTypeId: '', certificateNumber: '' })), ...change });
  const NO_STONES = '7c0f3a52-1d2e-4b6a-9f80-3e5d4c2b1a09';
  await s.call('PUT', `/deals/${ID}`, plain());
  await s.call('PUT', `/deals/${NO_STONES}`, plain({ stones: [], extraCost: { amount: 10_000, currency: 'ILS' } }));
  const backup = (await s.call('GET', '/backup')).body;
  // Format 1: weight_each, a stones cost and a labor cost for the whole deal, and none of the columns added since.
  backup.format = 1;
  for (const t of ['certificate_types', 'customers', 'customer_sources', 'customer_referrals']) delete backup.tables[t];
  backup.tables.deals = backup.tables.deals.map(({ certificate_type_id, gold_cost_basis, referral_basis, referral_cost_amount, referral_cost_currency, referral_percent, referrer_id, customer_id, ...row }: Record<string, unknown>) =>
    ({ ...row, customer_name: 'נועה לוי', stones_cost_amount: 100_000, stones_cost_currency: 'USD', labor_cost_amount: 30_000, labor_cost_currency: 'ILS' }));
  backup.tables.stones = backup.tables.stones.map(({ weight, weight_for, cost_amount, cost_currency, cost_basis, has_certificate, certificate_type_id, certificate_number, ...row }: Record<string, unknown>) => ({ ...row, weight_each: weight }));
  const { parts } = await buildBackup(backup, undefined, get(s));
  const empty = await startServer();
  try {
    await restoreBackup(await join(parts), empty.env);
    const withStones = (await empty.call('GET', `/deals/${ID}`)).body;
    expect(withStones.stones.map((st: { cost: unknown }) => st.cost)).toEqual([{ amount: 100_000, currency: 'USD' }, null]);
    expect(withStones.stones.map((st: { weight: number }) => st.weight)).toEqual([1000, 50]);
    // $1,000 at 3.379 joins the extra costs of 100 ₪. The labor cost is gone.
    expect((await empty.call('GET', `/deals/${NO_STONES}`)).body).toMatchObject({ extraCost: { amount: 347_900, currency: 'ILS' }, extraCostDetails: 'תעודה ואריזה, עלות אבנים' });
    expect((await empty.call('GET', '/lists')).body.certificate_type.map((v: { name: string }) => v.name)).toEqual(['GIA', 'IGI', 'HRD', 'GRS']);
  } finally {
    await empty.stop();
  }
});
it('גיבוי מלפני כרטיסי הלקוח מקבל כרטיסים בשחזור', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal({ referrerName: 'רינה' }));
  await s.call('PUT', `/deals/${ID2}`, sampleDeal({ customerName: 'רינה' }));
  const before = (await s.call('GET', '/deals')).body;
  const backup = (await s.call('GET', '/backup')).body;
  backup.format = 2;
  for (const t of ['customers', 'customer_sources', 'customer_referrals']) delete backup.tables[t];
  const name = (id: string) => before.find((d: Deal) => d.id === id);
  backup.tables.deals = backup.tables.deals.map(({ customer_id, referrer_id, ...row }: Record<string, string>) => ({ ...row, customer_name: name(row.id!).customerName, referrer_name: name(row.id!).referrerName }));
  const { parts } = await buildBackup(backup, undefined, get(s));
  const empty = await startServer();
  try {
    await restoreBackup(await join(parts), empty.env);
    const cards = (await empty.call('GET', '/customers')).body;
    expect(cards.map((c: { name: string }) => c.name)).toEqual(['נועה לוי', 'רינה']);
    expect(cards[0]).toMatchObject({ referrerIds: [cards[1].id], sourceId: 'source-referral' });
    const after = (await empty.call('GET', `/deals/${ID}`)).body;
    expect(after).toEqual({ ...name(ID), customerId: cards[0].id, referrerId: cards[1].id });
    expect((await empty.call('GET', '/lists')).body.customer_source).toHaveLength(6);
  } finally {
    await empty.stop();
  }
});
it('גיבוי פגום נדחה, ושום דבר לא נכתב', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  await addPhoto(ID, PHOTO, 1);
  const { parts } = await buildBackup((await s.call('GET', '/backup')).body, undefined, get(s));
  const good = await join(parts);
  const empty = await startServer();
  try {
    const flip = (at: number) => good.map((b, i) => (i === at ? b ^ 1 : b));
    const photoAt = good.findIndex((_, i) => good[i] === 0xff && good[i + 1] === 0xd8 && good[i + 2] === 0xff);
    for (const zip of [flip(200), flip(photoAt + 3), good.slice(0, -300), good.slice(0, 500)]) await expect(restoreBackup(zip, empty.env)).rejects.toThrow();
    expect((await empty.call('GET', '/deals')).body).toEqual([]);
    expect((await restoreBackup(good, empty.env)).deals).toBe(1);
  } finally {
    await empty.stop();
  }
});
it('תקלה בתמונה עוצרת את הגיבוי, ותמונה שלא קיימת נספרת', async () => {
  await s.call('PUT', `/deals/${ID}`, sampleDeal());
  await addPhoto(ID, PHOTO, 1);
  const data = (await s.call('GET', '/backup')).body;
  await expect(buildBackup(data, undefined, async () => new Response('', { status: 500 }))).rejects.toThrow('לא ירדה');
  expect((await buildBackup(data, undefined, async () => new Response('', { status: 404 }))).missing).toBe(1);
});
it('תאריך הגיבוי האחרון נשמר', async () => {
  expect((await s.call('GET', '/backup/last')).body.at).toBeNull();
  const { at } = (await s.call('POST', '/backup/last')).body;
  expect((await s.call('GET', '/backup/last')).body.at).toBe(at);
});
it('תזכורת אחרי 30 יום', () => {
  const now = Date.parse('2026-12-31T00:00:00Z');
  const deals = ['2026-12-20', '2026-11-01'].map((d) => ({ createdAt: `${d}T00:00:00Z` })) as Deal[];
  expect(backupDue(null, [], now)).toBeNull();
  expect(backupDue(null, deals, now)).toBe(60);
  expect(backupDue(null, deals.slice(0, 1), now)).toBeNull();
  expect(backupDue('2026-12-02T00:00:00Z', deals, now)).toBeNull();
  expect(backupDue('2026-12-01T00:00:00Z', deals, now)).toBe(30);
});
it('בלי הרשאה אין גישה לגיבוי ולפח', async () => {
  for (const path of ['/backup', '/trash']) expect((await s.call('GET', path, undefined, { ...s.env, LOCAL_DEV: undefined })).status).toBe(403);
});
