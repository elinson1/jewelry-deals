import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { sampleDeal } from './sample.ts';
import { startServer } from './server.ts';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { s = await startServer(); });
afterAll(() => s.stop());
const DEAL = 'a1b2c3d4-0000-4000-8000-000000000001';
const photoId = (n: number) => `b1b2c3d4-0000-4000-8000-${String(n).padStart(12, '0')}`;
const jpeg = (n: number, size = 50) => new Uint8Array([0xff, 0xd8, 0xff, ...Array(size).fill(n)]);
const upload = (id: string, file = jpeg(1), thumb = jpeg(2), deal = DEAL) => {
  const body = new FormData();
  body.set('id', id);
  body.set('file', new Blob([file]), 'a.jpg');
  body.set('thumb', new Blob([thumb]), 'b.jpg');
  return s.raw(`/deals/${deal}/photos`, { method: 'POST', body });
};
const photos = async () => (await s.call('GET', `/deals/${DEAL}`)).body.photos;
beforeEach(async () => {
  await s.db.prepare('DELETE FROM deals').run();
  await s.call('PUT', `/deals/${DEAL}`, sampleDeal());
});

it('שלוש תמונות נשמרות לפי הסדר ומוחזרות כמו שנשלחו', async () => {
  for (const n of [1, 2, 3]) expect((await upload(photoId(n), jpeg(n), jpeg(n + 10))).status).toBe(200);
  expect(await photos()).toEqual([1, 2, 3].map(photoId));
  expect((await s.call('GET', '/deals')).body[0].photos).toEqual([1, 2, 3].map(photoId));
  const full = await s.raw(`/photos/${photoId(2)}`);
  expect([full.headers.get('Content-Type'), full.headers.get('Cache-Control')]).toEqual(['image/jpeg', 'private, max-age=2592000, immutable']);
  expect(new Uint8Array(await full.arrayBuffer())).toEqual(jpeg(2));
  expect(new Uint8Array(await (await s.raw(`/photos/${photoId(2)}?size=small`)).arrayBuffer())).toEqual(jpeg(12));
});
it('שליחה חוזרת של אותה תמונה לא יוצרת כפילות', async () => {
  await upload(photoId(1));
  expect((await upload(photoId(1))).status).toBe(200);
  expect(await photos()).toEqual([photoId(1)]);
});
it('שמירת העסקה מחדש לא פוגעת בתמונות', async () => {
  await upload(photoId(1));
  const { updatedAt } = (await s.call('GET', `/deals/${DEAL}`)).body;
  expect((await s.call('PUT', `/deals/${DEAL}?base=${updatedAt}`, sampleDeal({ notes: 'שונה' }))).body.photos).toEqual([photoId(1)]);
});
it('מחיקת תמונה מוחקת גם את הקבצים', async () => {
  await upload(photoId(1));
  await upload(photoId(2));
  expect((await s.call('DELETE', `/photos/${photoId(1)}`)).status).toBe(200);
  expect(await photos()).toEqual([photoId(2)]);
  expect((await s.raw(`/photos/${photoId(1)}`)).status).toBe(404);
  expect((await s.env.PHOTOS.list({ prefix: `${DEAL}/${photoId(1)}` })).objects).toEqual([]);
});
it('עד 10 תמונות לתכשיט', async () => {
  for (let n = 1; n <= 10; n++) await upload(photoId(n));
  expect((await upload(photoId(11))).status).toBe(409);
  expect(await photos()).toHaveLength(10);
});
it('קובץ שאינו תמונה, קובץ גדול מדי ועסקה שלא קיימת נדחים', async () => {
  expect((await upload(photoId(1), new TextEncoder().encode('<svg onload=alert(1)>'))).status).toBe(400);
  expect((await upload('../x')).status).toBe(400);
  expect((await upload(photoId(1), jpeg(1, 6_000_001))).status).toBe(413);
  expect((await upload(photoId(1), jpeg(1), jpeg(2), DEAL.replace('a1', 'ff'))).status).toBe(404);
  expect((await s.raw(`/deals/${DEAL}/photos`, { method: 'POST', body: 'x' })).status).toBe(400);
  expect(await photos()).toEqual([]);
});
it('בלי הרשאה אין גישה לתמונה', async () => {
  await upload(photoId(1));
  expect((await s.call('GET', `/photos/${photoId(1)}`, undefined, { ...s.env, LOCAL_DEV: undefined })).status).toBe(403);
});

it('בחירת תמונה ראשית משנה את הסדר, ותמונה שלא נשלחה נשארת בסוף', async () => {
  for (const n of [1, 2, 3, 4]) await upload(photoId(n));
  const order = (ids: string[]) => s.call('PUT', `/deals/${DEAL}/photos/order`, ids);
  expect((await order([3, 1, 2, 4].map(photoId))).status).toBe(200);
  expect(await photos()).toEqual([3, 1, 2, 4].map(photoId));
  // Photo 4 was added from another device meanwhile, so this form does not know it.
  expect((await order([2, 3, 1].map(photoId))).status).toBe(200);
  expect(await photos()).toEqual([2, 3, 1, 4].map(photoId));
  await upload(photoId(5));
  expect(await photos()).toEqual([2, 3, 1, 4, 5].map(photoId));
});
it('סדר תמונות לא תקין או לעסקה שלא קיימת נדחה', async () => {
  await upload(photoId(1));
  const order = (body: unknown, deal = DEAL) => s.call('PUT', `/deals/${deal}/photos/order`, body);
  expect((await order('x')).status).toBe(400);
  expect((await order(['../x'])).status).toBe(400);
  expect((await order([photoId(1), photoId(1)])).status).toBe(400);
  expect((await order([photoId(1)], DEAL.replace('a1', 'ff'))).status).toBe(404);
  expect(await photos()).toEqual([photoId(1)]);
});
