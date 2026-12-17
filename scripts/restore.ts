// Restores a backup file into an empty system on this computer. The system must not be running.
// Usage: node scripts/restore.ts <backup.zip> [data folder, default .wrangler/state]
// Restoring straight to the cloud is added and tested in stage 14.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { strFromU8, unzipSync } from 'fflate';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import type { Backup } from '../shared/model.ts';

const ORDER = ['list_values', 'deals', 'stones', 'photos'] as const; // each table refers only to earlier ones

/** Compares every file with the checksum written in the zip. The unzip library does not, so a damaged backup could restore wrong amounts. */
function checkFiles(zip: Uint8Array, files: Record<string, Uint8Array>) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not a backup file');
  let at = view.getUint32(end + 16, true);
  const count = view.getUint16(end + 10, true);
  if (count !== Object.keys(files).length) throw new Error('The backup file is damaged');
  for (let i = 0; i < count; i++) {
    const nameLength = view.getUint16(at + 28, true);
    const name = strFromU8(zip.subarray(at + 46, at + 46 + nameLength));
    if (!files[name] || crc32(files[name]) !== view.getUint32(at + 16, true)) throw new Error(`The backup file is damaged: ${name}`);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
}

export async function restoreBackup(zip: Uint8Array, { DB, PHOTOS }: { DB: D1Database; PHOTOS: R2Bucket }) {
  const files = unzipSync(zip);
  if (!files['data.json']) throw new Error('This is not a backup file: data.json is missing');
  checkFiles(zip, files);
  const { format, tables } = JSON.parse(strFromU8(files['data.json'])) as Backup;
  if (format !== 1) throw new Error(`Unknown backup format: ${format}`);
  if (await DB.prepare('SELECT count(*) AS n FROM deals').first('n')) throw new Error('The system already has deals. A backup is restored only into an empty system.');

  const photos = tables.photos.filter((p) => files[`photos/${p.file_key}`] && files[`photos/${p.thumb_key}`]);
  for (const key of photos.flatMap((p) => [p.file_key, p.thumb_key] as string[])) {
    await PHOTOS.put(key, files[`photos/${key}`]!, { httpMetadata: { contentType: 'image/jpeg' } });
  }
  // All the data goes in one batch after the files. If anything fails the system stays empty, and it is safe to run again.
  // Backups made before a group of stones could be weighed together call the weight of one stone weight_each.
  const stones = tables.stones.map(({ weight_each, ...row }) => (weight_each === undefined ? row : { ...row, weight: weight_each }));
  const rows = { ...tables, stones, photos };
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
    const result = await restoreBackup(zip, proxy.env);
    console.log('Restored:', JSON.stringify(result));
    if (result.missingPhotos) console.warn(`WARNING: ${result.missingPhotos} photos are not in the backup file and were not restored.`);
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    await proxy.dispose();
  }
}
