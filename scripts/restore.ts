// Restores a backup file into an empty system on this computer. The system must not be running.
// Usage: node scripts/restore.ts <backup.zip> [data folder, default .wrangler/state]
// Restoring straight to the cloud is added and tested in stage 14.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import type { Backup } from '../shared/model.ts';

const ORDER = ['list_values', 'deals', 'stones', 'photos'] as const; // each table refers only to earlier ones

export async function restoreBackup(zip: Uint8Array, { DB, PHOTOS }: { DB: D1Database; PHOTOS: R2Bucket }) {
  const files = unzipSync(zip);
  if (!files['data.json']) throw new Error('This is not a backup file: data.json is missing');
  const { format, tables } = JSON.parse(strFromU8(files['data.json'])) as Backup;
  if (format !== 1) throw new Error(`Unknown backup format: ${format}`);
  if (await DB.prepare('SELECT count(*) AS n FROM deals').first('n')) throw new Error('The system already has deals. A backup is restored only into an empty system.');

  const photos = tables.photos.filter((p) => files[`photos/${p.file_key}`] && files[`photos/${p.thumb_key}`]);
  for (const key of photos.flatMap((p) => [p.file_key, p.thumb_key] as string[])) {
    await PHOTOS.put(key, files[`photos/${key}`]!, { httpMetadata: { contentType: 'image/jpeg' } });
  }
  // All the data goes in one batch after the files. If anything fails the system stays empty, and it is safe to run again.
  const rows = { ...tables, photos };
  await DB.batch([DB.prepare('DELETE FROM list_values'), ...ORDER.flatMap((table) => rows[table].map((row) => {
    const columns = Object.keys(row);
    if (columns.some((c) => !/^[a-z_]+$/.test(c))) throw new Error(`Unexpected column in ${table}`);
    return DB.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).bind(...Object.values(row));
  }))]);
  return { deals: rows.deals.length, stones: rows.stones.length, photos: photos.length, missingPhotos: tables.photos.length - photos.length };
}

if (import.meta.main) {
  const [file, folder = '.wrangler/state'] = process.argv.slice(2);
  if (!file) {
    console.error('Usage: node scripts/restore.ts <backup.zip> [data folder]');
    process.exit(1);
  }
  const zip = readFileSync(file);
  const data = resolve(folder);
  process.chdir(fileURLToPath(new URL('..', import.meta.url)));
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };
  const db = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', data], { stdio: ['ignore', 'ignore', 'inherit'], env });
  if (db.status !== 0) process.exit(db.status ?? 1);
  const { getPlatformProxy } = await import('wrangler');
  const proxy = await getPlatformProxy<{ DB: D1Database; PHOTOS: R2Bucket }>({ persist: { path: join(data, 'v3') } });
  try {
    console.log('Restored:', JSON.stringify(await restoreBackup(zip, proxy.env)));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    await proxy.dispose();
  }
}
