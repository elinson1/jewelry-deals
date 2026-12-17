import { Hono } from 'hono';
import type { DealInput } from '../shared/model.ts';
import { cleanDeal, isRealDate, todayInIsrael, validateDeal } from '../shared/validate.ts';
import { checkListValues, deleteDeal, getDeal, getLists, listDeals, saveDeal } from './deals.ts';
import type { Env } from './index.ts';
import { fetchRate } from './rate.ts';

const NOT_FOUND = { error: 'העסקה לא נמצאה. ייתכן שהיא נמחקה.' };
const INVALID = 'יש שדות שצריך לתקן';
const MAX_BODY = 200_000;

export function createApp(getRate = fetchRate) {
  const app = new Hono<{ Bindings: Env }>().basePath('/api');

  app.use('*', async (c, next) => {
    // Until the login check is built (stage 14), only the local setup is allowed in.
    if (c.env.LOCAL_DEV !== '1') return c.json({ error: 'אין הרשאת כניסה' }, 403);
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/lists', async (c) => c.json(await getLists(c.env.DB)));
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
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return c.json({ error: 'מזהה העסקה אינו תקין' }, 400);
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
    if ((await saveDeal(c.env.DB, id, deal)) === 'deleted') return c.json({ error: 'העסקה נמחקה, ולכן אי אפשר לשמור אותה.' }, 409);
    return c.json(await getDeal(c.env.DB, id));
  });

  app.delete('/deals/:id', async (c) => ((await deleteDeal(c.env.DB, c.req.param('id'))) ? c.json({ ok: true }) : c.json(NOT_FOUND, 404)));

  app.notFound((c) => c.json({ error: 'הכתובת לא נמצאה' }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'אירעה תקלה בשרת. אפשר לנסות שוב.' }, 500);
  });
  return app;
}
