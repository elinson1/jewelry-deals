import { readdirSync, readFileSync } from 'node:fs';
import type { D1Database } from '@cloudflare/workers-types';
import { getPlatformProxy } from 'wrangler';
import { createApp } from '../worker/app.ts';
import type { Env } from '../worker/index.ts';

/** The real server code on an empty temporary database, built from the same migration files as the cloud. */
export async function startServer() {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: false });
  for (const file of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${file}`, 'utf8').replace(/^--.*$/gm, '');
    await proxy.env.DB.batch(sql.split(/;\s*$/m).filter((s) => s.trim()).map((s) => proxy.env.DB.prepare(s)));
  }
  const app = createApp();
  const env: Env = { ...proxy.env, LOCAL_DEV: '1' };
  const call = async (method: string, path: string, body?: unknown, as: Env = env) => {
    const res = await app.request(`/api${path}`, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }, as);
    return { status: res.status, body: (await res.json()) as any };
  };
  return { call, db: proxy.env.DB, env, stop: () => proxy.dispose() };
}
