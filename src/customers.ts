import { normalizeName, type Customer, type Deal } from '../shared/model.ts';

/** What a customer field holds: a card (id), or a name that was typed. */
export interface Person {
  id: string;
  name: string;
  /** "Another customer with the same name": the id was made here and has no card yet. */
  isNew?: boolean;
}
export const NOBODY: Person = { id: '', name: '' };

export const sameName = (customers: Customer[], name: string) => {
  const key = normalizeName(name);
  return key ? customers.filter((c) => normalizeName(c.name) === key) : [];
};
/** The card this field means, by the same rule as the server: the chosen one, or the only one with that name. */
export function cardOf(customers: Customer[], p: Person): Customer | undefined {
  if (p.id) return customers.find((c) => c.id === p.id);
  const same = sameName(customers, p.name);
  return same.length === 1 ? same[0] : undefined;
}
export const byIds = (customers: Customer[], ids: string[]) => ids.flatMap((id) => customers.find((c) => c.id === id) ?? []);
export const referredBy = (customers: Customer[], id: string) => customers.filter((c) => c.referrerIds.includes(id));

/** Only customers who bought something. Whoever only referred, or was referred and has not bought yet, is not chased. */
export const missingPhone = (customers: Customer[], deals: Deal[]) => {
  const buyers = new Set(deals.map((d) => d.customerId));
  return customers.filter((c) => !c.phone && !c.detailsWaived && buyers.has(c.id));
};
export const dealCount = (n: number) => (n === 1 ? 'עסקה אחת' : `${n} עסקאות`);
/** Ids of new customers who share a name with an existing one, for the server. */
export const newIds = (...people: Person[]) => people.filter((p) => p.isNew && p.id).map((p) => p.id);

/** A new deal takes the name of whoever brought the customer from the card, without an amount. With several referrers, one is chosen by hand. */
export function referrerFields(customers: Customer[], customer?: Customer) {
  const [only, second] = byIds(customers, customer?.referrerIds ?? []);
  const one = second ? undefined : only;
  return { referrerId: one?.id ?? '', referrerName: one?.name ?? '', referrerIsNew: false, referrerAuto: !!one };
}
