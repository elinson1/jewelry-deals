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
import { BACKUP_TABLES, normalizeName, REFERRAL_SOURCE_ID, type Backup } from '../shared/model.ts';

type Rows = Backup['tables'];
type Row = Rows['deals'][number];

/** A backup made before 2026-12-23 gets the changes of migration 0006: the stones cost of a deal moves to its first stone group,
 *  or to the extra costs when it has no stones, and the labor cost is dropped. Certificate types keep the ones the system starts with. */
export function upgradeOldBackup(tables: Partial<Rows>): Rows {
  const stones = (tables.stones ?? []).map(({ weight_each, ...row }): Row => (weight_each === undefined ? { ...row } : { ...row, weight: weight_each }));
  const deals = (tables.deals ?? []).map(({ labor_cost_amount, labor_cost_currency, stones_cost_amount, stones_cost_currency, ...row }): Row => {
    if (stones_cost_amount === null || stones_cost_amount === undefined) return row;
    const own = stones.filter((st) => st.deal_id === row.id);
    if (own.length) {
      const first = own.reduce((a, b) => ((b.position as number) < (a.position as number) ? b : a));
      Object.assign(first, { cost_amount: stones_cost_amount, cost_currency: stones_cost_currency });
      return row;
    }
    const amount = stones_cost_amount as number, rate = row.usd_rate as number;
    const extra = row.extra_cost_amount as number | null;
    const added = extra === null || row.extra_cost_currency === stones_cost_currency ? amount
      : stones_cost_currency === 'USD' ? Math.round((amount * rate) / 10_000) : Math.round((amount * 10_000) / rate);
    return {
      ...row, extra_cost_amount: (extra ?? 0) + added, extra_cost_currency: row.extra_cost_currency ?? stones_cost_currency ?? null,
      extra_cost_details: row.extra_cost_details ? `${row.extra_cost_details}, עלות אבנים` : 'עלות אבנים',
    };
  });
  return { ...NO_CUSTOMERS, list_values: tables.list_values ?? [], certificate_types: [], deals, stones, photos: tables.photos ?? [] };
}

const NO_CUSTOMERS = { customer_sources: [], customers: [], customer_referrals: [] };

/** A backup made before customer cards gets the changes of migration 0007: a card for every name, and the referral that the first deal names. */
export function addCustomerCards(tables: Rows): Rows {
  const cards = new Map<string, Row>();
  const card = (name: string, at: Row[string]) => {
    const key = normalizeName(name);
    if (!cards.has(key)) cards.set(key, { id: crypto.randomUUID(), name, source_id: null, created_at: at!, updated_at: at! });
    return cards.get(key)!;
  };
  const referrals = new Map<Row, Row>();
  const byDate = (a: Row, b: Row) => [a.deal_date, a.created_at].join().localeCompare([b.deal_date, b.created_at].join());
  const deals = tables.deals.toSorted(byDate).map(({ customer_name, referrer_name, ...row }): Row => {
    const customer = card(customer_name as string, row.created_at!);
    const referrer = referrer_name ? card(referrer_name as string, row.created_at!) : null;
    if (referrer && referrer !== customer && !referrals.has(customer)) {
      customer.source_id = REFERRAL_SOURCE_ID;
      referrals.set(customer, { customer_id: customer.id!, referrer_id: referrer.id!, created_at: row.created_at! });
    }
    return { ...row, customer_id: customer.id!, referrer_id: referrer?.id ?? null };
  });
  return { ...tables, ...NO_CUSTOMERS, deals, customers: [...cards.values()], customer_referrals: [...referrals.values()] };
}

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
  const { format, tables: stored } = JSON.parse(strFromU8(files['data.json'])) as Backup;
  if (format !== 1 && format !== 2 && format !== 3) throw new Error(`Unknown backup format: ${format}`);
  const tables = format === 3 ? stored : addCustomerCards(format === 1 ? upgradeOldBackup(stored) : stored);
  if (await DB.prepare('SELECT (SELECT count(*) FROM deals) + (SELECT count(*) FROM customers) AS n').first('n')) throw new Error('The system already has deals or customers. A backup is restored only into an empty system.');

  const photos = tables.photos.filter((p) => files[`photos/${p.file_key}`] && files[`photos/${p.thumb_key}`]);
  for (const key of photos.flatMap((p) => [p.file_key, p.thumb_key] as string[])) {
    await PHOTOS.put(key, files[`photos/${key}`]!, { httpMetadata: { contentType: 'image/jpeg' } });
  }
  // All the data goes in one batch after the files. If anything fails the system stays empty, and it is safe to run again.
  const rows = { ...tables, photos };
  // A list that an old backup does not have keeps the values the system starts with.
  const emptied = ['list_values', 'certificate_types', 'customer_sources'].slice(0, format);
  await DB.batch([...emptied.map((t) => DB.prepare(`DELETE FROM ${t}`)), ...BACKUP_TABLES.flatMap((table) => rows[table].map((row) => {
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
