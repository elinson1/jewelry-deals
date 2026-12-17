import type { D1Database } from '@cloudflare/workers-types';
import { createApp } from './app.ts';

export interface Env {
  DB: D1Database;
  /** Set only by scripts/dev.mjs. Never define it in the cloud. */
  LOCAL_DEV?: string;
}

export default createApp();
