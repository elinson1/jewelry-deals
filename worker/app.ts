import { Hono } from 'hono';
import type { Env } from './index.ts';

export function createApp() {
  const app = new Hono<{ Bindings: Env }>().basePath('/api');

  app.use('*', async (c, next) => {
    // Until the login check is built (stage 14), only the local setup is allowed in.
    if (c.env.LOCAL_DEV !== '1') return c.json({ error: 'אין הרשאת כניסה' }, 403);
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.get('/health', (c) => c.json({ ok: true }));
  app.notFound((c) => c.json({ error: 'הכתובת לא נמצאה' }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'אירעה תקלה בשרת. אפשר לנסות שוב.' }, 500);
  });
  return app;
}
