// Shared by the screens and the server.
// Amounts and weights are whole numbers, so no precision is lost:
// money in agorot or cents, gold in 1/100 gram, stones in 1/1000 carat, exchange rate x 10,000.

export type Currency = 'ILS' | 'USD';
export interface Money {
  amount: number;
  currency: Currency;
}

export const DECIMALS = { money: 2, gold: 2, carat: 3, rate: 4 } as const;

export const GOLD_KARATS = [9, 14, 18, 21, 22, 24] as const;
export const GOLD_COLORS = { yellow: 'צהוב', white: 'לבן', red: 'אדום', mixed: 'משולב' } as const;
export const STONE_ORIGINS = { natural: 'טבעי', lab: 'מעבדה', treated: 'מטופלת' } as const;
export const DIAMOND_COLORS = [...'DEFGHIJKLMNOPQRSTUVWXYZ', 'Fancy'];
export const DIAMOND_CLARITIES = ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'I1', 'I2', 'I3'];
export const CUTS = ['Excellent', 'Very Good', 'Good', 'Fair', 'Poor'];

export type GoldColor = keyof typeof GOLD_COLORS;
export type StoneOrigin = keyof typeof STONE_ORIGINS;
export type CostMode = 'breakdown' | 'total';
export type RateSource = 'boi' | 'manual';

/** Fixed list value: the color and clarity options depend on it. */
export const DIAMOND_ID = 'stone-diamond';

export const LIST_KINDS = ['jewelry_type', 'stone_type', 'shape'] as const;
export type ListKind = (typeof LIST_KINDS)[number];
export interface ListValue {
  id: string;
  name: string;
  isHidden: boolean;
  isSystem: boolean;
}
export const LIST_NAMES: Record<ListKind, string> = { jewelry_type: 'סוג תכשיט', stone_type: 'סוג אבן', shape: 'צורה' };
export const MAX_LIST_NAME = 50;

/** Characters that cannot be seen, such as the direction marks that come along when text is copied from chat apps. */
export const INVISIBLE = /[\u0000-\u0008\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

export const cleanName = (name: string) => name.normalize('NFC').replace(INVISIBLE, '').trim().replace(/\s+/g, ' ');
/** Two names with the same result are the same value. Keyboards type geresh and quotes in different ways. */
export const normalizeName = (name: string) => cleanName(name).toLowerCase().replace(/[\u05f3\u2018\u2019`\u00b4]/g, "'").replace(/[\u05f4\u201c\u201d\u201e]/g, '"');

export type Lists = Record<ListKind, ListValue[]>;

export const WEIGHT_FOR = { each: 'לאבן', group: 'לכל הקבוצה' } as const;
export type WeightFor = keyof typeof WEIGHT_FOR;

/** Weight of one stone and of the group, in 1/1000 carat. One stone of a group weighed together is an average, so it may have a fraction. */
export function stoneWeights(s: Pick<StoneInput, 'quantity' | 'weight' | 'weightFor'>) {
  return s.weightFor === 'group' ? { each: s.weight / s.quantity, total: s.weight } : { each: s.weight, total: s.weight * s.quantity };
}

export interface StoneInput {
  stoneTypeId: string;
  quantity: number;
  /** In 1/1000 carat: of one stone, or of the whole group, as weightFor says. */
  weight: number;
  weightFor: WeightFor;
  origin: StoneOrigin;
  shapeId: string;
  color: string;
  clarity: string;
  cut: string;
}

export const COST_PARTS = ['goldCost', 'stonesCost', 'laborCost', 'extraCost'] as const;
export type CostPart = (typeof COST_PARTS)[number];

export interface DealInput extends Record<CostPart, Money | null> {
  dealDate: string;
  customerName: string;
  notes: string;
  isPartOfLargerDeal: boolean;
  price: Money;
  costMode: CostMode;
  totalCost: Money | null;
  extraCostDetails: string;
  usdRate: number;
  /** Publication date of the Bank of Israel rate; null when typed by hand. */
  usdRateDate: string | null;
  usdRateSource: RateSource;
  jewelryTypeId: string;
  description: string;
  goldWeight: number;
  goldKarat: number;
  goldColor: GoldColor;
  hasCertificate: boolean;
  certificateNumber: string;
  stones: StoneInput[];
}

export const MAX_PHOTOS = 10;

export interface Deal extends DealInput {
  id: string;
  /** Photo ids. The first one is the main photo. */
  photos: string[];
  createdAt: string;
  updatedAt: string;
}

export const TRASH_DAYS = 30;
export interface DeletedDeal extends Deal {
  deletedAt: string;
}

/** The content of data.json in a backup file: the tables exactly as they are stored. */
export interface Backup {
  format: 1;
  createdAt: string;
  tables: Record<'list_values' | 'deals' | 'stones' | 'photos', Record<string, string | number | null>[]>;
}
export const BACKUP_DAYS = 30;

/** Days since the last backup, or since the first deal when there was none. Null when no reminder is needed. */
export function backupDue(lastBackupAt: string | null, deals: Deal[], now = Date.now()): number | null {
  if (!deals.length) return null;
  const since = lastBackupAt ?? deals.reduce((min, d) => (d.createdAt < min ? d.createdAt : min), deals[0]!.createdAt);
  const days = Math.floor((now - Date.parse(since)) / 86_400_000);
  return days >= BACKUP_DAYS ? days : null;
}

/** What the server returns when fields are invalid: field path -> message. */
export type FieldErrors = Record<string, string>;
