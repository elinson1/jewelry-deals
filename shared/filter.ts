import { normalizeName, type Deal, type Lists } from './model.ts';

export interface Filter {
  customer: string;
  type: string;
  from: string;
  to: string;
}
export const NO_FILTER: Filter = { customer: '', type: '', from: '', to: '' };
export const isFiltered = (f: Filter) => Object.values(f).some((v) => v.trim());

/** Each condition works alone, and together all of them must match. */
export function filterDeals(deals: Deal[], lists: Lists, f: Filter): Deal[] {
  const customer = normalizeName(f.customer);
  const type = normalizeName(f.type);
  const names = lists.jewelry_type.map((v) => ({ id: v.id, name: normalizeName(v.name) }));
  // A full name means exactly that type; a partial one means every type that starts with it.
  const exact = names.filter((v) => v.name === type);
  const types = new Set((exact.length ? exact : names.filter((v) => v.name.startsWith(type))).map((v) => v.id));
  return deals.filter((d) =>
    normalizeName(d.customerName).includes(customer)
    && (!type || types.has(d.jewelryTypeId))
    && (!f.from || d.dealDate >= f.from)
    && (!f.to || d.dealDate <= f.to));
}
