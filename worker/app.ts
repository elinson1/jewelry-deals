import { Hono } from 'hono';
import { cleanName, LIST_KINDS, MAX_LIST_NAME, MAX_PHOTOS, type DealInput, type ListKind } from '../shared/model.ts';
import { cleanDeal, isRealDate, todayInIsrael, validateDeal } from '../shared/validate.ts';
import { lastBackup, markBackup, readBackup } from './backup.ts';
import { deleteDeal, getDeal, listDeals, listTrash, restoreDeal, saveDeal } from './deals.ts';
import type { Env } from './index.ts';
import { addListValue, changeListValue, checkListValues, getLists } from './lists.ts';
import { addPhoto, deletePhoto, orderPhotos, readPhoto } from './photos.ts';
import { fetchRate } from './rate.ts';

const NOT_FOUND = { error: 'העסקה לא נמצאה. ייתכן שהיא נמחקה.' };
const INVALID = 'יש שדות שצריך לתקן';
const MAX_BODY = 200_000;
const MAX_PHOTO = 6_000_000;
const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const isJpeg = (b: ArrayBuffer) => { const [x, y, z] = new Uint8Array(b, 0, Math.min(3, b.byteLength)); return x === 0xff && y === 0xd8 && z === 0xff; };

export function createApp(getRate = fetchRate) {
  const app = new Hono<{ Bindings: Env }>().basePath('/api');

  app.use('*', async (c, next) => {
    // Until the login check is built (stage 14), only the local setup is allowed in.
    // The address check stops a website from reaching this computer under its own name (DNS rebinding).
    const isLocal = c.env.LOCAL_DEV === '1' && ['127.0.0.1', 'localhost'].includes(new URL(c.req.url).hostname);
    // Browsers send this header, and other websites cannot change it. Keep this check in the cloud too.
    const from = c.req.header('Sec-Fetch-Site');
    if (!isLocal || (from && from !== 'same-origin' && from !== 'none')) return c.json({ error: 'אין הרשאת כניסה' }, 403);
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  });

  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/lists', async (c) => c.json(await getLists(c.env.DB)));
  const isKind = (kind: string): kind is ListKind => LIST_KINDS.includes(kind as ListKind);
  const badName = (name: unknown) => typeof name !== 'string' || !cleanName(name) || cleanName(name).length > MAX_LIST_NAME;
  const BAD_NAME = { error: `צריך לכתוב שם, עד ${MAX_LIST_NAME} תווים` };

  app.post('/lists/:kind', async (c) => {
    const kind = c.req.param('kind');
    const body = await c.req.json<{ name?: string } | null>().catch(() => null);
    if (!isKind(kind)) return c.notFound();
    if (badName(body?.name)) return c.json(BAD_NAME, 400);
    const id = await addListValue(c.env.DB, kind, body!.name!);
    return c.json({ id, lists: await getLists(c.env.DB) });
  });

  app.patch('/lists/:kind/:id', async (c) => {
    const kind = c.req.param('kind');
    const body = await c.req.json<{ name?: string; isHidden?: boolean } | null>().catch(() => null);
    if (!isKind(kind)) return c.notFound();
    if (!body || (body.name !== undefined && badName(body.name))) return c.json(BAD_NAME, 400);
    if (body.isHidden !== undefined && typeof body.isHidden !== 'boolean') return c.json({ error: INVALID }, 400);
    const result = await changeListValue(c.env.DB, kind, c.req.param('id'), body);
    if (result === 'missing') return c.json({ error: 'הערך לא נמצא' }, 404);
    if (result === 'fixed') return c.json({ error: 'זה ערך קבוע, ואי אפשר לשנות אותו' }, 409);
    if (result === 'taken') return c.json({ error: 'השם כבר קיים ברשימה' }, 409);
    return c.json(await getLists(c.env.DB));
  });

  app.get('/rate', async (c) => {
    const date = c.req.query('date');
    if (!isRealDate(date) || date > todayInIsrael()) return c.json({ error: 'התאריך אינו תקין' }, 400);
    const rate = await getRate(date);
    return rate ? c.json(rate) : c.json({ error: 'לא הצלחנו לקבל שער מבנק ישראל. אפשר להקליד אותו ידנית.' }, 502);
  });

  app.get('/deals', async (c) => c.json(await listDeals(c.env.DB)));

  app.get('/deals/:id', async (c) => {
    const deal = await getDeal(c.env.DB, c.req.param('id'));
    return deal ? c.json(deal) : c.json(NOT_FOUND, 404);
  });

  app.put('/deals/:id', async (c) => {
    const id = c.req.param('id');
    if (!isId(id)) return c.json({ error: 'מזהה העסקה אינו תקין' }, 400);
    const body = await c.req.text();
    if (body.length > MAX_BODY) return c.json({ error: 'העסקה גדולה מדי לשמירה' }, 413);
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      return c.json({ error: 'הנתונים שנשלחו אינם תקינים' }, 400);
    }
    const errors = validateDeal(input);
    if (Object.keys(errors).length) return c.json({ error: INVALID, fields: errors }, 422);
    const deal = cleanDeal(input as DealInput);
    const listErrors = checkListValues(deal, await getLists(c.env.DB));
    if (Object.keys(listErrors).length) return c.json({ error: INVALID, fields: listErrors }, 422);
    const result = await saveDeal(c.env.DB, id, deal, c.req.query('base'), c.req.query('partOf'));
    if (result === 'deleted') return c.json({ error: 'העסקה נמחקה, ולכן אי אפשר לשמור אותה. אפשר לשחזר אותה מההגדרות.' }, 409);
    const stored = await getDeal(c.env.DB, id);
    return result === 'changed' ? c.json({ error: 'העסקה כבר נשמרה עם פרטים אחרים', current: stored }, 409) : c.json(stored);
  });

  app.delete('/deals/:id', async (c) => ((await deleteDeal(c.env.DB, c.req.param('id'))) ? c.json({ ok: true }) : c.json(NOT_FOUND, 404)));

  app.post('/deals/:id/photos', async (c) => {
    const tooBig = { error: 'התמונה גדולה מדי' };
    if (Number(c.req.header('Content-Length') ?? 0) > MAX_PHOTO) return c.json(tooBig, 413);
    const form = await c.req.formData().catch(() => null);
    const id = form?.get('id');
    const [file, thumb] = await Promise.all(['file', 'thumb'].map(async (k) => {
      const v = form?.get(k) as unknown;
      return v instanceof Blob ? v.arrayBuffer() : null;
    }));
    if (!isId(id) || !file || !thumb || !isJpeg(file) || !isJpeg(thumb)) return c.json({ error: 'קובץ התמונה אינו תקין' }, 400);
    if (file.byteLength + thumb.byteLength > MAX_PHOTO) return c.json(tooBig, 413);
    const result = await addPhoto(c.env, c.req.param('id'), id, file, thumb);
    if (result === 'no-deal') return c.json(NOT_FOUND, 404);
    if (result === 'full') return c.json({ error: `אפשר לשמור עד ${MAX_PHOTOS} תמונות לתכשיט` }, 409);
    return c.json({ ok: true });
  });

  app.put('/deals/:id/photos/order', async (c) => {
    const ids = await c.req.json<unknown>().catch(() => null);
    if (!Array.isArray(ids) || ids.length > MAX_PHOTOS || !ids.every(isId) || new Set(ids).size !== ids.length) return c.json({ error: 'סדר התמונות אינו תקין' }, 400);
    return (await orderPhotos(c.env, c.req.param('id'), ids)) ? c.json({ ok: true }) : c.json(NOT_FOUND, 404);
  });

  app.get('/photos/:id', async (c) => {
    const photo = await readPhoto(c.env, c.req.param('id'), c.req.query('size') === 'small');
    if (!photo) return c.json({ error: 'התמונה לא נמצאה' }, 404);
    // A photo never changes after it is saved, so this device may keep it.
    return c.body(photo.body as unknown as ReadableStream, 200, {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=2592000, immutable',
    });
  });

  app.delete('/photos/:id', async (c) => {
    await deletePhoto(c.env, c.req.param('id'));
    return c.json({ ok: true });
  });

  app.get('/trash', async (c) => c.json(await listTrash(c.env.DB)));
  app.post('/deals/:id/restore', async (c) => ((await restoreDeal(c.env.DB, c.req.param('id')))
    ? c.json({ ok: true }) : c.json({ error: 'העסקה כבר לא נמצאת בפח המחזור' }, 404)));

  app.get('/backup', async (c) => c.json(await readBackup(c.env.DB)));
  app.get('/backup/last', async (c) => c.json({ at: await lastBackup(c.env.DB) }));
  app.post('/backup/last', async (c) => { // sent after the file was created in the browser
    await markBackup(c.env.DB);
    return c.json({ at: await lastBackup(c.env.DB) });
  });

  app.notFound((c) => c.json({ error: 'הכתובת לא נמצאה' }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'אירעה תקלה בשרת. אפשר לנסות שוב.' }, 500);
  });
  return app;
}
