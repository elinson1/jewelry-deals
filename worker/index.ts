import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { createApp } from './app.ts';

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  /** Set only by scripts/dev.mjs. Never define it in the cloud. */
  LOCAL_DEV?: string;
}

export default createApp();
