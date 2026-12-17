import { GOLD_COLORS, type Deal, type ListKind, type Lists } from '../shared/model.ts';

export const formatDate = (iso: string) => iso.split('-').reverse().join('.');

export const nameOf = (lists: Lists, kind: ListKind, id: string) => lists[kind].find((v) => v.id === id)?.name ?? '';

export function summary(deal: Deal, lists: Lists): string {
  const stones = [...new Set(deal.stones.map((s) => nameOf(lists, 'stone_type', s.stoneTypeId)))];
  return `זהב ${GOLD_COLORS[deal.goldColor]} ${deal.goldKarat}K, ${stones.join(', ') || 'ללא אבנים'}`;
}
