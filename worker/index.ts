import type { D1Database, ExecutionContext, R2Bucket } from '@cloudflare/workers-types';
import { createApp } from './app.ts';
import { purgeTrash } from './deals.ts';

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  /** Set only by scripts/dev.mjs. Never define it in the cloud. */
  LOCAL_DEV?: string;
}

const app = createApp();
export default {
  fetch: app.fetch,
  /** Once a day, see "triggers" in wrangler.jsonc. Runs only in the cloud. */
  scheduled: (_event: unknown, env: Env, ctx: ExecutionContext) => ctx.waitUntil(purgeTrash(env)),
};
