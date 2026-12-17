import type { Row } from './deals.ts';
import type { Env } from './index.ts';
import { MAX_PHOTOS } from '../shared/model.ts';

const JPEG = { httpMetadata: { contentType: 'image/jpeg' } };

export type AddResult = 'saved' | 'no-deal' | 'full';

/** Sending the same photo again (same id) changes nothing, so a retry after a network failure is safe. */
export async function addPhoto({ DB, PHOTOS }: Env, dealId: string, id: string, file: ArrayBuffer, thumb: ArrayBuffer): Promise<AddResult> {
  const now = new Date().toISOString();
  const state = await DB.prepare(`SELECT (SELECT count(*) FROM deals WHERE id = ?1 AND deleted_at IS NULL) AS deal,
    (SELECT count(*) FROM photos WHERE deal_id = ?1) AS photos, (SELECT deal_id FROM photos WHERE id = ?2) AS owner`).bind(dealId, id).first<Row>();
  if (!state?.deal) return 'no-deal';
  if (state.owner) return state.owner === dealId ? 'saved' : 'no-deal';
  if ((state.photos as number) >= MAX_PHOTOS) return 'full';
  const keys = [`${dealId}/${id}.jpg`, `${dealId}/${id}-small.jpg`] as const;
  await Promise.all([PHOTOS.put(keys[0], file, JPEG), PHOTOS.put(keys[1], thumb, JPEG)]);
  try {
    await DB.prepare(`INSERT INTO photos (id, deal_id, position, file_key, thumb_key, created_at)
      VALUES (?1, ?2, (SELECT coalesce(max(position) + 1, 0) FROM photos WHERE deal_id = ?2), ?3, ?4, ?5) ON CONFLICT (id) DO NOTHING`)
      .bind(id, dealId, ...keys, now).run();
  } catch (e) {
    await PHOTOS.delete([...keys]);
    throw e;
  }
  return 'saved';
}

export async function readPhoto({ DB, PHOTOS }: Env, id: string, small: boolean) {
  const row = await DB.prepare('SELECT file_key, thumb_key FROM photos WHERE id = ?').bind(id).first<Row>();
  return row ? PHOTOS.get((small ? row.thumb_key : row.file_key) as string) : null;
}

export async function deletePhoto({ DB, PHOTOS }: Env, id: string): Promise<void> {
  const row = await DB.prepare('DELETE FROM photos WHERE id = ? RETURNING file_key, thumb_key').bind(id).first<Row>();
  if (row) await PHOTOS.delete([row.file_key as string, row.thumb_key as string]);
}

/**
 * Puts the deal's photos in the given order; the first one is the main photo.
 * Photos that are not listed (added meanwhile from another device) keep their order after the listed ones.
 */
export async function orderPhotos({ DB }: Env, dealId: string, ids: string[]): Promise<boolean> {
  const deal = await DB.prepare('SELECT 1 FROM deals WHERE id = ? AND deleted_at IS NULL').bind(dealId).first();
  if (!deal) return false;
  await DB.prepare(`UPDATE photos SET position = r.n FROM (
      SELECT p.id, row_number() OVER (ORDER BY coalesce((SELECT key FROM json_each(?2) WHERE value = p.id), 1000 + p.position)) - 1 AS n
      FROM photos p WHERE p.deal_id = ?1) AS r
    WHERE photos.id = r.id`).bind(dealId, JSON.stringify(ids)).run();
  return true;
}
