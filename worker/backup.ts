import type { D1Database } from '@cloudflare/workers-types';
import type { Backup } from '../shared/model.ts';
import type { Row } from './deals.ts';

const TABLES = ['list_values', 'deals', 'stones', 'photos'] as const;

/** Everything in the database, including the recycle bin. The browser adds the photo files. */
export async function readBackup(db: D1Database): Promise<Backup> {
  const results = await db.batch<Row>(TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`))); // one batch, so the tables match each other
  return { format: 1, createdAt: new Date().toISOString(), tables: Object.fromEntries(TABLES.map((t, i) => [t, results[i]!.results])) as Backup['tables'] };
}

export const lastBackup = (db: D1Database) => db.prepare("SELECT value FROM settings WHERE key = 'last_backup_at'").first<string>('value');
export const markBackup = (db: D1Database) =>
  db.prepare("INSERT INTO settings (key, value) VALUES ('last_backup_at', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(new Date().toISOString()).run();
