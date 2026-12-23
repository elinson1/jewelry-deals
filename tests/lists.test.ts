import { afterAll, beforeAll, expect, it } from 'vitest';
import { sampleDeal } from './sample.ts';
import { startServer } from './server.ts';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { s = await startServer(); });
afterAll(() => s.stop());
const DEAL = 'a1b2c3d4-0000-4000-8000-000000000001';
const types = async () => (await s.call('GET', '/lists')).body.jewelry_type as { id: string; name: string; isHidden: boolean }[];

it('ערך חדש נוסף בסוף, ואותו שם ברווחים או באותיות אחרות לא נוסף שוב', async () => {
  const first = await s.call('POST', '/lists/jewelry_type', { name: '  Tennis   bracelet ' });
  expect(first.status).toBe(200);
  expect((await types()).at(-1)).toMatchObject({ id: first.body.id, name: 'Tennis bracelet' });
  expect((await s.call('POST', '/lists/jewelry_type', { name: 'TENNIS BRACELET' })).body.id).toBe(first.body.id);
  expect((await types()).filter((v) => /tennis/i.test(v.name))).toHaveLength(1);
});
it('גרש מכל מקלדת וסימנים סמויים נחשבים אותו שם', async () => {
  const { id } = (await s.call('POST', '/lists/jewelry_type', { name: "צ'ארם" })).body;
  for (const name of ['צ׳ארם', 'צ’ארם', '\u200fצ\'ארם\u200e']) expect((await s.call('POST', '/lists/jewelry_type', { name })).body.id).toBe(id);
});
it('אותו שם מותר ברשימות שונות', async () => {
  const r = await s.call('POST', '/lists/stone_type', { name: 'טיפה' });
  expect(r.body.id).not.toBe('shape-pear');
});
it('תיקון שם מופיע בעסקה קיימת, כי היא שומרת הפניה לערך', async () => {
  await s.call('PUT', `/deals/${DEAL}`, sampleDeal({ jewelryTypeId: 'type-necklace' }));
  expect((await s.call('PATCH', '/lists/jewelry_type/type-necklace', { name: 'תליון' })).status).toBe(200);
  expect((await s.call('GET', `/deals/${DEAL}`)).body.jewelryTypeId).toBe('type-necklace');
  expect((await types()).find((v) => v.id === 'type-necklace')!.name).toBe('תליון');
});
it('אי אפשר לתת שם שכבר קיים, גם אם הוא מוסתר', async () => {
  await s.call('PATCH', '/lists/jewelry_type/type-earrings', { isHidden: true });
  expect((await s.call('PATCH', '/lists/jewelry_type/type-bracelet', { name: ' עגילים' })).status).toBe(409);
});
it('ערך מוסתר נשאר תקין בעסקאות, והוספה שלו מחזירה אותו', async () => {
  await s.call('PATCH', '/lists/jewelry_type/type-bracelet', { isHidden: true });
  expect((await types()).find((v) => v.id === 'type-bracelet')!.isHidden).toBe(true);
  const deal = DEAL.replace('a1', 'a2');
  expect((await s.call('PUT', `/deals/${deal}`, sampleDeal({ jewelryTypeId: 'type-bracelet' }))).status).toBe(200);
  expect((await s.call('POST', '/lists/jewelry_type', { name: 'צמיד' })).body.id).toBe('type-bracelet');
  expect((await types()).find((v) => v.id === 'type-bracelet')!.isHidden).toBe(false);
});
it('יהלום קבוע', async () => {
  expect((await s.call('PATCH', '/lists/stone_type/stone-diamond', { name: 'אחר' })).status).toBe(409);
  expect((await s.call('PATCH', '/lists/stone_type/stone-diamond', { isHidden: true })).status).toBe(409);
});
it('בקשות לא תקינות נדחות', async () => {
  expect((await s.call('POST', '/lists/shape', { name: '  ' })).status).toBe(400);
  expect((await s.call('POST', '/lists/shape', { name: 'א'.repeat(51) })).status).toBe(400);
  expect((await s.call('POST', '/lists/shape', 'x')).status).toBe(400);
  expect((await s.call('POST', '/lists/deals', { name: 'א' })).status).toBe(404);
  expect((await s.call('PATCH', '/lists/shape/type-ring', { name: 'א' })).status).toBe(404);
  expect((await s.call('PATCH', '/lists/shape/shape-oval', { isHidden: 'כן' })).status).toBe(400);
});
it('סוגי תעודה: רשימה כמו האחרות, ונבדקים בשמירת עסקה', async () => {
  const certificates = async () => (await s.call('GET', '/lists')).body.certificate_type as { id: string; name: string; isHidden: boolean }[];
  expect((await certificates()).map((v) => v.name)).toEqual(['GIA', 'IGI', 'HRD', 'GRS']);
  const { id } = (await s.call('POST', '/lists/certificate_type', { name: 'AGL' })).body;
  expect((await s.call('POST', '/lists/certificate_type', { name: 'agl' })).body.id).toBe(id);
  expect((await s.call('PATCH', `/lists/certificate_type/${id}`, { name: 'AGL Lab' })).status).toBe(200);
  expect((await s.call('PATCH', `/lists/certificate_type/${id}`, { isHidden: true })).status).toBe(200);
  expect((await certificates()).find((v) => v.id === id)).toMatchObject({ name: 'AGL Lab', isHidden: true });
  // Kept apart from the other lists, which may have a value with the same name.
  expect((await s.call('POST', '/lists/jewelry_type', { name: 'GIA' })).body.id).not.toBe('cert-gia');

  const ID = 'a1b2c3d4-0000-4000-8000-0000000000c1';
  const stone = { ...sampleDeal().stones[0]!, hasCertificate: true, certificateTypeId: id, certificateNumber: '77' };
  const saved = await s.call('PUT', `/deals/${ID}`, sampleDeal({ certificateTypeId: 'cert-igi', stones: [stone] }));
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject({ certificateTypeId: 'cert-igi', stones: [{ certificateTypeId: id, certificateNumber: '77' }] });
  const bad = await s.call('PUT', '/deals/a1b2c3d4-0000-4000-8000-0000000000c2', sampleDeal({ certificateTypeId: 'cert-none', stones: [{ ...stone, certificateTypeId: 'type-ring' }] }));
  expect([bad.status, Object.keys(bad.body.fields)]).toEqual([422, ['certificateTypeId', 'stones.0.certificateTypeId']]);
});
