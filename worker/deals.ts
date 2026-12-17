import type { D1Database } from '@cloudflare/workers-types';
import type { Currency, Deal, DealInput, FieldErrors, ListKind, Lists, Money, StoneInput } from '../shared/model.ts';

export type Row = Record<string, string | number | null>;

const money = (row: Row, name: string): Money | null =>
  row[`${name}_amount`] === null ? null : { amount: row[`${name}_amount`] as number, currency: row[`${name}_currency`] as Currency };

const toStone = (row: Row) => ({
  stoneTypeId: row.stone_type_id, quantity: row.quantity, weightEach: row.weight_each, origin: row.origin,
  shapeId: row.shape_id, color: row.color, clarity: row.clarity, cut: row.cut,
}) as StoneInput;

const toDeal = (row: Row, stones: Row[] = [], photos: Row[] = []) => ({
  id: row.id, dealDate: row.deal_date, customerName: row.customer_name, notes: row.notes,
  isPartOfLargerDeal: row.is_part_of_larger_deal === 1,
  price: money(row, 'price'), costMode: row.cost_mode, totalCost: money(row, 'total_cost'),
  goldCost: money(row, 'gold_cost'), stonesCost: money(row, 'stones_cost'), laborCost: money(row, 'labor_cost'), extraCost: money(row, 'extra_cost'),
  extraCostDetails: row.extra_cost_details,
  usdRate: row.usd_rate, usdRateDate: row.usd_rate_date, usdRateSource: row.usd_rate_source,
  jewelryTypeId: row.jewelry_type_id, description: row.description,
  goldWeight: row.gold_weight, goldKarat: row.gold_karat, goldColor: row.gold_color,
  hasCertificate: row.has_certificate === 1, certificateNumber: row.certificate_number,
  stones: stones.map(toStone), photos: photos.map((p) => p.id), createdAt: row.created_at, updatedAt: row.updated_at,
}) as Deal;

const toColumns = (d: DealInput): Row => {
  const pair = (name: string, m: Money | null) => ({ [`${name}_amount`]: m?.amount ?? null, [`${name}_currency`]: m?.currency ?? null });
  return {
    deal_date: d.dealDate, customer_name: d.customerName, notes: d.notes, is_part_of_larger_deal: d.isPartOfLargerDeal ? 1 : 0,
    ...pair('price', d.price), cost_mode: d.costMode, ...pair('total_cost', d.totalCost),
    ...pair('gold_cost', d.goldCost), ...pair('stones_cost', d.stonesCost), ...pair('labor_cost', d.laborCost), ...pair('extra_cost', d.extraCost),
    extra_cost_details: d.extraCostDetails,
    usd_rate: d.usdRate, usd_rate_date: d.usdRateDate, usd_rate_source: d.usdRateSource,
    jewelry_type_id: d.jewelryTypeId, description: d.description,
    gold_weight: d.goldWeight, gold_karat: d.goldKarat, gold_color: d.goldColor,
    has_certificate: d.hasCertificate ? 1 : 0, certificate_number: d.certificateNumber,
  };
};

export async function listDeals(db: D1Database): Promise<Deal[]> {
  const [deals, stones, photos] = await db.batch<Row>([
    db.prepare('SELECT * FROM deals WHERE deleted_at IS NULL ORDER BY deal_date DESC, created_at DESC'),
    db.prepare('SELECT s.* FROM stones s JOIN deals d ON d.id = s.deal_id WHERE d.deleted_at IS NULL ORDER BY s.deal_id, s.position'),
    db.prepare('SELECT p.id, p.deal_id FROM photos p JOIN deals d ON d.id = p.deal_id WHERE d.deleted_at IS NULL ORDER BY p.deal_id, p.position'),
  ]);
  const [stonesOf, photosOf] = [stones, photos].map((r) => Map.groupBy(r!.results, (x) => x.deal_id!));
  return deals!.results.map((row) => toDeal(row, stonesOf!.get(row.id!), photosOf!.get(row.id!)));
}

export async function getDeal(db: D1Database, id: string): Promise<Deal | null> {
  const [deal, stones, photos] = await db.batch<Row>([
    db.prepare('SELECT * FROM deals WHERE id = ? AND deleted_at IS NULL').bind(id),
    db.prepare('SELECT * FROM stones WHERE deal_id = ? ORDER BY position').bind(id),
    db.prepare('SELECT id FROM photos WHERE deal_id = ? ORDER BY position').bind(id),
  ]);
  const row = deal!.results[0];
  return row ? toDeal(row, stones!.results, photos!.results) : null;
}

/** Saves the deal and its stones together: everything or nothing. Sending the same deal twice changes nothing. */
export async function saveDeal(db: D1Database, id: string, input: DealInput): Promise<'saved' | 'deleted'> {
  const existing = await db.prepare('SELECT deleted_at FROM deals WHERE id = ?').bind(id).first<Row>();
  if (existing?.deleted_at) return 'deleted';
  const now = new Date().toISOString();
  const columns = toColumns(input);
  const row = { id, ...columns, created_at: now, updated_at: now };
  const updates = [...Object.keys(columns), 'updated_at'].map((c) => `${c} = excluded.${c}`).join(', ');
  await db.batch([
    db.prepare(`INSERT INTO deals (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')}) ON CONFLICT (id) DO UPDATE SET ${updates}`)
      .bind(...Object.values(row)),
    db.prepare('DELETE FROM stones WHERE deal_id = ?').bind(id),
    ...input.stones.map((s, position) =>
      db.prepare('INSERT INTO stones (id, deal_id, position, stone_type_id, quantity, weight_each, origin, shape_id, color, clarity, cut) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), id, position, s.stoneTypeId, s.quantity, s.weightEach, s.origin, s.shapeId, s.color, s.clarity, s.cut)),
  ]);
  return 'saved';
}

/** Marks the deal as deleted. The data itself stays, for the recycle bin built in stage 12. */
export async function deleteDeal(db: D1Database, id: string): Promise<boolean> {
  const r = await db.prepare('UPDATE deals SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(new Date().toISOString(), id).run();
  return r.meta.changes > 0;
}

export async function getLists(db: D1Database): Promise<Lists> {
  const { results } = await db.prepare('SELECT * FROM list_values ORDER BY position, created_at').all<Row>();
  const of = (kind: ListKind) => results.filter((r) => r.kind === kind)
    .map((r) => ({ id: r.id as string, name: r.name as string, isHidden: r.is_hidden === 1, isSystem: r.is_system === 1 }));
  return { jewelry_type: of('jewelry_type'), stone_type: of('stone_type'), shape: of('shape') };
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
