import { normalizeName, type Deal, type Lists } from './model.ts';

export interface Filter {
  /** Words to look for in the customer's name, the description, the notes and the name of whoever brought the customer. */
  text: string;
  /** A customer chosen from the list. Empty means all of them. */
  customerId: string;
  /** Jewelry type ids. Empty means every type. */
  types: string[];
  from: string;
  to: string;
}
export const NO_FILTER: Filter = { text: '', customerId: '', types: [], from: '', to: '' };
export const isFiltered = (f: Filter) => !!(f.text.trim() || f.customerId || f.types.length || f.from || f.to);

/** Each condition works alone, and together all of them must match. */
export function filterDeals(deals: Deal[], _lists: Lists, f: Filter): Deal[] {
  // Every word must appear somewhere, in any order: "כהן דוד" finds "דוד כהן".
  const words = normalizeName(f.text).split(' ').filter(Boolean);
  const types = new Set(f.types);
  return deals.filter((d) => {
    const text = normalizeName([d.customerName, d.description, d.notes, d.referrerName].join(' '));
    return words.every((w) => text.includes(w))
      && (!f.customerId || d.customerId === f.customerId)
      && (!types.size || types.has(d.jewelryTypeId))
      && (!f.from || d.dealDate >= f.from)
      && (!f.to || d.dealDate <= f.to);
  });
}
