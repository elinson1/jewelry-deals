// Shared by the screens and the server.
// Amounts and weights are whole numbers, so no precision is lost:
// money in agorot or cents, gold in 1/100 gram, stones in 1/1000 carat, exchange rate x 10,000.

export type Currency = 'ILS' | 'USD';
export interface Money {
  amount: number;
  currency: Currency;
}

export const DECIMALS = { money: 2, gold: 2, carat: 3, rate: 4, percent: 2 } as const;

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

export const LIST_KINDS = ['jewelry_type', 'stone_type', 'shape', 'certificate_type', 'customer_source'] as const;
export type ListKind = (typeof LIST_KINDS)[number];
export interface ListValue {
  id: string;
  name: string;
  isHidden: boolean;
  isSystem: boolean;
}
export const LIST_NAMES: Record<ListKind, string> = { jewelry_type: 'סוג תכשיט', stone_type: 'סוג אבן', shape: 'צורה', certificate_type: 'סוג תעודה', customer_source: 'איך הלקוח הגיע' };
/** Fixed list value: chosen by itself when a referrer is recorded. */
export const REFERRAL_SOURCE_ID = 'source-referral';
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

/** Totals per stone type, in 1/1000 carat, in the order the types first appear. Shapes are not separated. */
export function weightsByType(stones: Pick<StoneInput, 'stoneTypeId' | 'quantity' | 'weight' | 'weightFor'>[]): { stoneTypeId: string; total: number }[] {
  const sums = new Map<string, number>();
  for (const s of stones) sums.set(s.stoneTypeId, (sums.get(s.stoneTypeId) ?? 0) + stoneWeights(s).total);
  return [...sums].map(([stoneTypeId, total]) => ({ stoneTypeId, total }));
}

export const GOLD_COST_BASIS = { total: 'עלות כוללת', per_gram: 'לגרם' } as const;
export type GoldCostBasis = keyof typeof GOLD_COST_BASIS;
export const STONE_COST_BASIS = { total: 'לקבוצה', per_carat: 'לקראט' } as const;
export type StoneCostBasis = keyof typeof STONE_COST_BASIS;
export const REFERRAL_BASIS = { amount: 'סכום', percent: 'אחוז מהמחיר' } as const;
export type ReferralBasis = keyof typeof REFERRAL_BASIS;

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
  /** Only in the breakdown mode. Of the whole group, or of one carat, as costBasis says. */
  cost: Money | null;
  costBasis: StoneCostBasis;
  hasCertificate: boolean;
  /** Empty when no type was chosen. */
  certificateTypeId: string;
  certificateNumber: string;
}

export interface DealInput {
  dealDate: string;
  /** The customer's card. Empty or missing when only a name was typed: the server finds the card with that name, or makes one. */
  customerId?: string;
  /** When there is an id, the name on the card is what counts. */
  customerName: string;
  notes: string;
  isPartOfLargerDeal: boolean;
  price: Money;
  costMode: CostMode;
  totalCost: Money | null;
  /** The breakdown mode. Stones are priced in each group. */
  goldCost: Money | null;
  /** Of all the gold, or of one gram, as goldCostBasis says. */
  goldCostBasis: GoldCostBasis;
  extraCost: Money | null;
  extraCostDetails: string;
  /** Paid to whoever brought the customer, in both modes: an amount, or a percent of the price. */
  referralBasis: ReferralBasis;
  referralCost: Money | null;
  /** x 100, so 1050 is 10.5%. */
  referralPercent: number | null;
  /** The card of whoever brought the customer, like customerId. */
  referrerId?: string;
  referrerName: string;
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
  /** Empty when no type was chosen. */
  certificateTypeId: string;
  certificateNumber: string;
  stones: StoneInput[];
}

export const MAX_PHOTOS = 10;

export interface Deal extends DealInput {
  id: string;
  customerId: string;
  /** Empty when nobody is recorded. */
  referrerId: string;
  /** Photo ids. The first one is the main photo. */
  photos: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CustomerInput {
  name: string;
  phone: string;
  email: string;
  address: string;
  /** Empty when not chosen. */
  sourceId: string;
  /** The customer prefers not to give details, so nothing reminds to ask. */
  detailsWaived: boolean;
}
export interface Customer extends CustomerInput {
  id: string;
  /** Who brought this customer. Usually one. The other direction is found by looking for this id in the other cards. */
  referrerIds: string[];
  createdAt: string;
  updatedAt: string;
}

export const TRASH_DAYS = 30;
export interface DeletedDeal extends Deal {
  deletedAt: string;
}

export const BACKUP_TABLES = ['list_values', 'certificate_types', 'customer_sources', 'customers', 'customer_referrals', 'deals', 'stones', 'photos'] as const; // each refers only to earlier ones
export type BackupTable = (typeof BACKUP_TABLES)[number];
/** The content of data.json in a backup file: the tables exactly as they are stored. */
export interface Backup {
  /** 1: before certificate types and the cost changes of 2026-12-23. 2: before customer cards.
   *  Restoring either one upgrades the rows. */
  format: 1 | 2 | 3;
  createdAt: string;
  tables: Record<BackupTable, Record<string, string | number | null>[]>;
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
