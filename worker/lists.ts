import type { D1Database } from '@cloudflare/workers-types';
import { cleanName, normalizeName, type DealInput, type FieldErrors, type ListKind, type Lists } from '../shared/model.ts';
import type { Row } from './deals.ts';

export async function getLists(db: D1Database): Promise<Lists> {
  const { results } = await db.prepare('SELECT * FROM list_values ORDER BY position, created_at').all<Row>();
  const of = (kind: ListKind) => results.filter((r) => r.kind === kind)
    .map((r) => ({ id: r.id as string, name: r.name as string, isHidden: r.is_hidden === 1, isSystem: r.is_system === 1 }));
  return { jewelry_type: of('jewelry_type'), stone_type: of('stone_type'), shape: of('shape') };
}

/** Adds a value, or brings back the existing one with the same name. Returns its id. */
export async function addListValue(db: D1Database, kind: ListKind, name: string): Promise<string> {
  const row = await db.prepare(`INSERT INTO list_values (id, kind, name, normalized_name, position)
    VALUES (?1, ?2, ?3, ?4, (SELECT coalesce(max(position) + 1, 0) FROM list_values WHERE kind = ?2))
    ON CONFLICT (kind, normalized_name) DO UPDATE SET is_hidden = 0 RETURNING id`)
    .bind(crypto.randomUUID(), kind, cleanName(name), normalizeName(name)).first<Row>();
  return row!.id as string;
}

export type ChangeResult = 'saved' | 'missing' | 'fixed' | 'taken';

export async function changeListValue(db: D1Database, kind: ListKind, id: string, change: { name?: string; isHidden?: boolean }): Promise<ChangeResult> {
  const row = await db.prepare('SELECT * FROM list_values WHERE kind = ? AND id = ?').bind(kind, id).first<Row>();
  if (!row) return 'missing';
  if (row.is_system) return 'fixed';
  const name = cleanName(change.name ?? (row.name as string));
  const taken = await db.prepare('SELECT 1 FROM list_values WHERE kind = ? AND normalized_name = ? AND id <> ?').bind(kind, normalizeName(name), id).first();
  if (taken) return 'taken';
  await db.prepare('UPDATE list_values SET name = ?, normalized_name = ?, is_hidden = ? WHERE id = ?')
    .bind(name, normalizeName(name), change.isHidden === undefined ? row.is_hidden! : change.isHidden ? 1 : 0, id).run();
  return 'saved';
}

/** Field rules cannot see the lists, so the chosen values are checked against the database here. */
export function checkListValues(d: DealInput, lists: Lists): FieldErrors {
  const errors: FieldErrors = {};
  const check = (kind: ListKind, id: string, path: string) => {
    if (!lists[kind].some((v) => v.id === id)) errors[path] = 'הערך לא קיים ברשימה. צריך לבחור שוב';
  };
  check('jewelry_type', d.jewelryTypeId, 'jewelryTypeId');
  d.stones.forEach((s, i) => {
    check('stone_type', s.stoneTypeId, `stones.${i}.stoneTypeId`);
    check('shape', s.shapeId, `stones.${i}.shapeId`);
  });
  return errors;
}
