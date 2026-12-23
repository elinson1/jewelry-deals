import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { normalizeName, REFERRAL_SOURCE_ID, type Customer, type CustomerInput, type DealInput, type FieldErrors } from '../shared/model.ts';
import type { Row } from './deals.ts';

const GONE = 'הכרטיס של הלקוח נמחק או אוחד עם אחר. צריך לבחור שוב מהרשימה';
const SEVERAL = 'יש כמה לקוחות בשם הזה. צריך לבחור מהרשימה';
export const SELF = 'לקוח לא יכול להיות המפנה של עצמו';
const now = () => new Date().toISOString();

export async function listCustomers(db: D1Database): Promise<Customer[]> {
  const [customers, referrals] = await db.batch<Row>([
    db.prepare('SELECT * FROM customers'),
    db.prepare('SELECT * FROM customer_referrals ORDER BY created_at, referrer_id'),
  ]);
  const referrersOf = Map.groupBy(referrals!.results, (r) => r.customer_id);
  return customers!.results.map((r) => ({
    id: r.id, name: r.name, phone: r.phone, email: r.email, address: r.address, sourceId: r.source_id ?? '', detailsWaived: r.details_waived === 1,
    referrerIds: (referrersOf.get(r.id!) ?? []).map((x) => x.referrer_id), createdAt: r.created_at, updatedAt: r.updated_at,
  }) as Customer).sort((a, b) => a.name.localeCompare(b.name, 'he') || a.createdAt.localeCompare(b.createdAt));
}
const getCustomer = async (db: D1Database, id: string) => (await listCustomers(db)).find((c) => c.id === id);

/** A card chosen from the list (id), or a name that was typed. */
export interface Person {
  id?: string;
  name: string;
}
type Known = Pick<Customer, 'id' | 'name'>;
/** Finds the card of a person. A typed name joins the card with that name, or else gets a new card, which is added to `created`.
 *  `others` are ids made in the browser for "another customer with the same name". */
function resolve(person: Person, known: Known[], created: Known[], others: string[]): Known | string {
  const all = [...known, ...created];
  let id: string = crypto.randomUUID();
  if (person.id) {
    const card = all.find((c) => c.id === person.id);
    if (card) return card;
    if (!others.includes(person.id)) return GONE;
    id = person.id;
  } else {
    const same = all.filter((c) => normalizeName(c.name) === normalizeName(person.name));
    if (same.length) return same.length === 1 ? same[0]! : SEVERAL;
  }
  const card = { id, name: person.name };
  created.push(card);
  return card;
}

const insertCard = (db: D1Database, c: Known) =>
  db.prepare('INSERT INTO customers (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)').bind(c.id, c.name, now());
/** Whoever was referred came by referral, unless something else was already chosen. */
const addReferral = (db: D1Database, customer: string, referrer: string, onlyFirst = false): D1PreparedStatement[] => [
  db.prepare(`INSERT OR IGNORE INTO customer_referrals (customer_id, referrer_id, created_at)
    SELECT ?1, ?2, ?3 ${onlyFirst ? 'WHERE NOT EXISTS (SELECT 1 FROM customer_referrals WHERE customer_id = ?1)' : ''}`).bind(customer, referrer, now()),
  db.prepare('UPDATE customers SET source_id = ? WHERE id = ? AND source_id IS NULL').bind(REFERRAL_SOURCE_ID, customer),
];
const clearReferrals = (db: D1Database, customer: string) => db.prepare('DELETE FROM customer_referrals WHERE customer_id = ?').bind(customer);

/** What saving the deal does to the card when the customer already has another referrer. Without a choice, the card stays as it is. */
export type ReferralChoice = 'add' | 'replace';

/** Turns the names in a deal into cards. The new cards are not written here: `cards` runs together with the deal, so an abandoned or failed deal leaves no card. */
export async function resolveDealPeople(db: D1Database, deal: DealInput, others: string[]) {
  const known = (await db.prepare('SELECT id, name FROM customers').all<Known>()).results;
  const created: Known[] = [];
  const errors: FieldErrors = {};
  const customer = resolve({ id: deal.customerId, name: deal.customerName }, known, created, others);
  const referrer = deal.referrerId || deal.referrerName ? resolve({ id: deal.referrerId, name: deal.referrerName }, known, created, others) : null;
  if (typeof customer === 'string') errors.customerName = customer;
  if (typeof referrer === 'string') errors.referrerName = referrer;
  if (typeof customer === 'string' || typeof referrer === 'string') return { errors };
  if (referrer?.id === customer.id) return { errors: { referrerName: SELF } as FieldErrors };
  return {
    errors,
    deal: { ...deal, customerId: customer.id, customerName: customer.name, referrerId: referrer?.id ?? '', referrerName: referrer?.name ?? '' },
    cards: created.map((c) => insertCard(db, c)),
  };
}
/** The referral named in a deal, copied to the customer's card. */
export const referralFromDeal = (db: D1Database, d: DealInput, choice?: ReferralChoice): D1PreparedStatement[] =>
  (d.referrerId ? [...(choice === 'replace' ? [clearReferrals(db, d.customerId!)] : []), ...addReferral(db, d.customerId!, d.referrerId, !choice)] : []);

/** `base` is the version that was edited, as in saveDeal. */
export async function saveCustomer(db: D1Database, id: string, c: CustomerInput, base?: string): Promise<{ result: 'saved' | 'missing' | 'changed'; current?: Customer }> {
  const existing = await getCustomer(db, id);
  if (!existing && base) return { result: 'missing' };
  if (existing && existing.updatedAt !== base) {
    const same = (Object.keys(c) as (keyof CustomerInput)[]).every((k) => existing[k] === c[k]); // a retry after the answer was lost
    return same ? { result: 'saved' } : { result: 'changed', current: existing };
  }
  const at = new Date(Math.max(Date.now(), existing ? Date.parse(existing.updatedAt) + 1 : 0)).toISOString();
  await db.prepare(`INSERT INTO customers (id, name, phone, email, address, source_id, details_waived, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
    ON CONFLICT (id) DO UPDATE SET name = ?2, phone = ?3, email = ?4, address = ?5, source_id = ?6, details_waived = ?7, updated_at = ?8`)
    .bind(id, c.name, c.phone, c.email, c.address, c.sourceId || null, c.detailsWaived ? 1 : 0, at).run();
  return { result: 'saved' };
}

/** Writes a referral from either card. A second referrer needs an explicit choice. */
export async function saveReferral(db: D1Database, customer: Person, referrer: Person, others: string[], choice?: ReferralChoice): Promise<string | 'choose' | null> {
  const known = await listCustomers(db);
  const created: Known[] = [];
  const [c, r] = [resolve(customer, known, created, others), resolve(referrer, known, created, others)];
  if (typeof c === 'string') return c;
  if (typeof r === 'string') return r;
  if (c.id === r.id) return SELF;
  const before = known.find((x) => x.id === c.id)?.referrerIds ?? [];
  if (before.includes(r.id)) return null;
  if (before.length && !choice) return 'choose';
  await db.batch([...created.map((x) => insertCard(db, x)), ...(choice === 'replace' ? [clearReferrals(db, c.id)] : []), ...addReferral(db, c.id, r.id)]);
  return null;
}
export const deleteReferral = (db: D1Database, customer: string, referrer: string) =>
  db.prepare('DELETE FROM customer_referrals WHERE customer_id = ? AND referrer_id = ?').bind(customer, referrer).run();

/** Moves everything of `other` to `keep` and removes `other`: all or nothing. The deals get a new version, so a form that is open on one of them notices. */
export async function mergeCustomers(db: D1Database, keep: string, other: string, details: CustomerInput, bases: { keep: string; other: string }): Promise<'merged' | 'missing' | 'changed'> {
  const all = await listCustomers(db);
  const [k, o] = [keep, other].map((id) => all.find((c) => c.id === id));
  if (!k || !o || keep === other) return 'missing';
  if (k.updatedAt !== bases.keep || o.updatedAt !== bases.other) return 'changed';
  const at = new Date(Math.max(Date.now(), Date.parse(k.updatedAt) + 1)).toISOString();
  await db.batch([
    db.prepare(`UPDATE deals SET updated_at = ?3,
        customer_id = iif(customer_id = ?2, ?1, customer_id), referrer_id = iif(referrer_id = ?2, ?1, referrer_id)
      WHERE customer_id = ?2 OR referrer_id = ?2`).bind(keep, other, at),
    db.prepare('UPDATE deals SET referrer_id = NULL WHERE customer_id = ?1 AND referrer_id = ?1').bind(keep), // the two were referrer and customer
    db.prepare('INSERT OR IGNORE INTO customer_referrals SELECT ?1, referrer_id, created_at FROM customer_referrals WHERE customer_id = ?2 AND referrer_id <> ?1').bind(keep, other),
    db.prepare('INSERT OR IGNORE INTO customer_referrals SELECT customer_id, ?1, created_at FROM customer_referrals WHERE referrer_id = ?2 AND customer_id <> ?1').bind(keep, other),
    db.prepare('UPDATE customers SET name = ?2, phone = ?3, email = ?4, address = ?5, source_id = ?6, details_waived = ?7, updated_at = ?8 WHERE id = ?1')
      .bind(keep, details.name, details.phone, details.email, details.address, details.sourceId || null, details.detailsWaived ? 1 : 0, at),
    db.prepare('DELETE FROM customers WHERE id = ?').bind(other), // its referral rows go with it
  ]);
  return 'merged';
}

/** Only a card that nothing depends on. Deals in the recycle bin count too, because they can come back. */
export async function deleteCustomer(db: D1Database, id: string): Promise<boolean> {
  const r = await db.prepare(`DELETE FROM customers WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM deals WHERE customer_id = ?1 OR referrer_id = ?1)
    AND NOT EXISTS (SELECT 1 FROM customer_referrals WHERE referrer_id = ?1)`).bind(id).run();
  return r.meta.changes > 0;
}
