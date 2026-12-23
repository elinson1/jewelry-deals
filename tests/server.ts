import { readdirSync, readFileSync } from 'node:fs';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { getPlatformProxy } from 'wrangler';
import { createApp } from '../worker/app.ts';
import type { Env } from '../worker/index.ts';

/** The real server code on an empty temporary database, built from the same migration files as the cloud.
 *  `upTo` stops before a migration, to check it on data written by the version before it. */
export async function startServer(upTo = '9999') {
  const proxy = await getPlatformProxy<{ DB: D1Database; PHOTOS: R2Bucket }>({ persist: false });
  const migrate = async (from: string, to: string) => {
    for (const file of readdirSync('migrations').sort().filter((f) => f > from && f < to)) await run(file);
  };
  const run = async (file: string) => {
    const sql = readFileSync(`migrations/${file}`, 'utf8').replace(/^--.*$/gm, '');
    await proxy.env.DB.batch(sql.split(/;\s*$/m).filter((s) => s.trim()).map((s) => proxy.env.DB.prepare(s)));
  };
  await migrate('', upTo);
  const app = createApp();
  const env: Env = { ...proxy.env, LOCAL_DEV: '1' };
  const call = async (method: string, path: string, body?: unknown, as: Env = env) => {
    const res = await app.request(`/api${path}`, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }, as);
    return { status: res.status, body: (await res.json()) as any };
  };
  /** For requests and answers that are not JSON, such as photos. */
  const raw = async (path: string, init: RequestInit = {}) => app.request(`/api${path}`, init, env);
  return { call, raw, migrate, app, db: proxy.env.DB, env, stop: () => proxy.dispose() };
}
