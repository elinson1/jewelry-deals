import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { TRASH_DAYS } from '../shared/model.ts';
import { cleanDeal } from '../shared/validate.ts';
import type { Currency, Deal, DealInput, DeletedDeal, Money, StoneInput } from '../shared/model.ts';
import { referralFromDeal, type ReferralChoice } from './customers.ts';
import type { Env } from './index.ts';

export type Row = Record<string, string | number | null>;

const money = (row: Row, name: string): Money | null =>
  row[`${name}_amount`] === null ? null : { amount: row[`${name}_amount`] as number, currency: row[`${name}_currency`] as Currency };

const toStone = (row: Row) => ({
  stoneTypeId: row.stone_type_id, quantity: row.quantity, weight: row.weight, weightFor: row.weight_for, origin: row.origin,
  shapeId: row.shape_id, color: row.color, clarity: row.clarity, cut: row.cut,
  cost: money(row, 'cost'), costBasis: row.cost_basis,
  hasCertificate: row.has_certificate === 1, certificateTypeId: row.certificate_type_id ?? '', certificateNumber: row.certificate_number,
}) as StoneInput;

const toDeal = (row: Row, stones: Row[] = [], photos: Row[] = []) => ({
  id: row.id, dealDate: row.deal_date, customerId: row.customer_id, customerName: row.customer_name, notes: row.notes,
  isPartOfLargerDeal: row.is_part_of_larger_deal === 1,
  price: money(row, 'price'), costMode: row.cost_mode, totalCost: money(row, 'total_cost'),
  goldCost: money(row, 'gold_cost'), goldCostBasis: row.gold_cost_basis, extraCost: money(row, 'extra_cost'), extraCostDetails: row.extra_cost_details,
  referralBasis: row.referral_basis, referralCost: money(row, 'referral_cost'), referralPercent: row.referral_percent, referrerId: row.referrer_id ?? '', referrerName: row.referrer_name ?? '',
  usdRate: row.usd_rate, usdRateDate: row.usd_rate_date, usdRateSource: row.usd_rate_source,
  jewelryTypeId: row.jewelry_type_id, description: row.description,
  goldWeight: row.gold_weight, goldKarat: row.gold_karat, goldColor: row.gold_color,
  hasCertificate: row.has_certificate === 1, certificateTypeId: row.certificate_type_id ?? '', certificateNumber: row.certificate_number,
  stones: stones.map(toStone), photos: photos.map((p) => p.id), createdAt: row.created_at, updatedAt: row.updated_at,
  ...(row.deleted_at && { deletedAt: row.deleted_at }),
}) as Deal;

const toColumns = (d: DealInput): Row => {
  const pair = (name: string, m: Money | null) => ({ [`${name}_amount`]: m?.amount ?? null, [`${name}_currency`]: m?.currency ?? null });
  return {
    deal_date: d.dealDate, customer_id: d.customerId!, notes: d.notes, is_part_of_larger_deal: d.isPartOfLargerDeal ? 1 : 0,
    ...pair('price', d.price), cost_mode: d.costMode, ...pair('total_cost', d.totalCost),
    ...pair('gold_cost', d.goldCost), gold_cost_basis: d.goldCostBasis, ...pair('extra_cost', d.extraCost), extra_cost_details: d.extraCostDetails,
    referral_basis: d.referralBasis, ...pair('referral_cost', d.referralCost), referral_percent: d.referralPercent, referrer_id: d.referrerId || null,
    usd_rate: d.usdRate, usd_rate_date: d.usdRateDate, usd_rate_source: d.usdRateSource,
    jewelry_type_id: d.jewelryTypeId, description: d.description,
    gold_weight: d.goldWeight, gold_karat: d.goldKarat, gold_color: d.goldColor,
    has_certificate: d.hasCertificate ? 1 : 0, certificate_type_id: d.certificateTypeId || null, certificate_number: d.certificateNumber,
  };
};

/** The names always come from the cards, so correcting one shows in every deal. */
const DEALS = `SELECT *, (SELECT name FROM customers WHERE customers.id = deals.customer_id) AS customer_name,
  (SELECT name FROM customers WHERE customers.id = deals.referrer_id) AS referrer_name FROM deals`;

export const listDeals = (db: D1Database): Promise<Deal[]> => readDeals(db, 'deleted_at IS NULL', 'deal_date DESC, created_at DESC');

const trashLimit = () => new Date(Date.now() - TRASH_DAYS * 86_400_000).toISOString();
export const listTrash = async (db: D1Database) => (await readDeals(db, 'deleted_at >= ?', 'deleted_at DESC', trashLimit())) as DeletedDeal[];

async function readDeals(db: D1Database, where: string, order: string, ...values: string[]): Promise<Deal[]> {
  const [deals, stones, photos] = await db.batch<Row>([
    db.prepare(`${DEALS} WHERE ${where} ORDER BY ${order}`).bind(...values),
    db.prepare(`SELECT * FROM stones WHERE deal_id IN (SELECT id FROM deals WHERE ${where}) ORDER BY deal_id, position`).bind(...values),
    db.prepare(`SELECT id, deal_id FROM photos WHERE deal_id IN (SELECT id FROM deals WHERE ${where}) ORDER BY deal_id, position`).bind(...values),
  ]);
  const [stonesOf, photosOf] = [stones, photos].map((r) => Map.groupBy(r!.results, (x) => x.deal_id!));
  return deals!.results.map((row) => toDeal(row, stonesOf!.get(row.id!), photosOf!.get(row.id!)));
}

export async function getDeal(db: D1Database, id: string): Promise<Deal | null> {
  const [deal, stones, photos] = await db.batch<Row>([
    db.prepare(`${DEALS} WHERE id = ? AND deleted_at IS NULL`).bind(id),
    db.prepare('SELECT * FROM stones WHERE deal_id = ? ORDER BY position').bind(id),
    db.prepare('SELECT id FROM photos WHERE deal_id = ? ORDER BY position').bind(id),
  ]);
  const row = deal!.results[0];
  return row ? toDeal(row, stones!.results, photos!.results) : null;
}

/** Saves the deal and its stones together: everything or nothing. Sending the same deal twice changes nothing.
 *  `base` is the updatedAt of the version the user was editing, and is missing for a new deal. When the stored deal is another version,
 *  nothing is saved and 'changed' is returned, so work done on another device or in another tab is never overwritten silently.
 *  `partOf` is the first item of the same sale, which is marked together with this one.
 *  `cards` adds the new customer cards that resolveDealPeople found, together with the deal. `referral` is what to do with the referrer in the card. */
export async function saveDeal(db: D1Database, id: string, input: DealInput, { base, partOf, cards = [], referral }: { base?: string; partOf?: string; cards?: D1PreparedStatement[]; referral?: ReferralChoice } = {}): Promise<'saved' | 'deleted' | 'changed'> {
  const existing = await db.prepare('SELECT deleted_at, updated_at, customer_id, referrer_id FROM deals WHERE id = ?').bind(id).first<Row>();
  if (existing?.deleted_at || (!existing && base)) return 'deleted';
  if (existing && existing.updated_at !== base) {
    const stored = await getDeal(db, id);
    // The same content again is a retry after the answer was lost on the way.
    return stored && JSON.stringify(cleanDeal(stored)) === JSON.stringify(input) ? 'saved' : 'changed';
  }
  // Always later than the stored version, also when the clock has not moved.
  const now = new Date(Math.max(Date.now(), existing ? Date.parse(existing.updated_at as string) + 1 : 0)).toISOString();
  const columns = toColumns(input);
  const row = { id, ...columns, created_at: now, updated_at: now };
  const updates = [...Object.keys(columns), 'updated_at'].map((c) => `${c} = excluded.${c}`).join(', ');
  // The card follows the deal only when this save changed who is involved. Otherwise, a referral that was removed from the card would come back.
  const people = !existing || existing.customer_id !== input.customerId || (existing.referrer_id ?? '') !== input.referrerId;
  await db.batch([
    ...cards,
    ...(people ? referralFromDeal(db, input, referral) : []),
    db.prepare(`INSERT INTO deals (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')}) ON CONFLICT (id) DO UPDATE SET ${updates}`)
      .bind(...Object.values(row)),
    ...(partOf ? [db.prepare('UPDATE deals SET is_part_of_larger_deal = 1 WHERE id = ?').bind(partOf)] : []),
    db.prepare('DELETE FROM stones WHERE deal_id = ?').bind(id),
    // One statement for all the stones: the free plan of D1 limits how many statements a request may run.
    db.prepare(`INSERT INTO stones (id, deal_id, position, stone_type_id, quantity, weight, weight_for, origin, shape_id, color, clarity, cut,
        cost_amount, cost_currency, cost_basis, has_certificate, certificate_type_id, certificate_number)
      SELECT value->>'id', ?1, key, value->>'stoneTypeId', value->>'quantity', value->>'weight', value->>'weightFor', value->>'origin', value->>'shapeId', value->>'color', value->>'clarity', value->>'cut',
        value->>'$.cost.amount', value->>'$.cost.currency', value->>'costBasis', value->>'hasCertificate', nullif(value->>'certificateTypeId', ''), value->>'certificateNumber'
      FROM json_each(?2)`).bind(id, JSON.stringify(input.stones.map((s) => ({ ...s, id: crypto.randomUUID(), hasCertificate: s.hasCertificate ? 1 : 0 })))),
  ]);
  return 'saved';
}

/** Moves the deal to the recycle bin. Its data and photos stay until purgeTrash removes them. */
export async function deleteDeal(db: D1Database, id: string): Promise<boolean> {
  const r = await db.prepare('UPDATE deals SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(new Date().toISOString(), id).run();
  return r.meta.changes > 0;
}

export async function restoreDeal(db: D1Database, id: string): Promise<boolean> {
  const r = await db.prepare('UPDATE deals SET deleted_at = NULL WHERE id = ? AND deleted_at >= ?').bind(id, trashLimit()).run();
  return r.meta.changes > 0;
}

/** Permanently removes deals that were deleted over 30 days ago. Runs once a day in the cloud. */
export async function purgeTrash({ DB, PHOTOS }: Env): Promise<number> {
  const { results } = await DB.prepare('SELECT id FROM deals WHERE deleted_at < ? LIMIT 20').bind(trashLimit()).all<Row>();
  for (const { id } of results) {
    const photos = await DB.prepare('SELECT file_key, thumb_key FROM photos WHERE deal_id = ?').bind(id!).all<Row>();
    // Files first: if this fails, the deal is still here and the next run tries again.
    if (photos.results.length) await PHOTOS.delete(photos.results.flatMap((p) => [p.file_key as string, p.thumb_key as string]));
    await DB.prepare('DELETE FROM deals WHERE id = ?').bind(id!).run(); // its stones and photo rows go with it
  }
  return results.length;
}
