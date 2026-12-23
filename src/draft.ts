import type { Customer, Deal } from '../shared/model.ts';
import { referrerFields } from './customers.ts';
import { formFromDeal, newForm, newStone, type FormState, type StoneForm } from './formState.ts';

/** What was typed in a new deal and not saved yet. Photos are too big to be kept here. */
export interface Draft {
  /** The id the deal will get, so a deal that was saved just before the page closed is not added twice. */
  id: string;
  form: FormState;
  /** The first item of the same sale. It is marked as "part of a larger deal" when this one is saved. */
  partOf?: string;
  /** When it was last changed. The newest draft opens first. */
  at?: string;
}

// Several drafts are kept, one for each new deal, so typing in one tab never takes the place of another tab's draft.
const KEY = 'deal-drafts-2';
/** Before 2026-12-23 only one draft was kept, under this key. It is moved to the new list the first time it is read. */
const OLD_KEY = 'deal-draft-1';
const MAX_DRAFTS = 10;

/** Only the fields the form has now: a draft typed in an older form gets the new fields with their defaults. */
function upgrade(d: Draft): Draft | undefined {
  if (!d?.id || !d.form || !Array.isArray(d.form.stones)) return undefined;
  const empty = newForm();
  const form = Object.fromEntries(Object.keys(empty).map((k) => [k, (d.form as unknown as Record<string, unknown>)[k] ?? (empty as unknown as Record<string, unknown>)[k]])) as unknown as FormState;
  // Drafts typed before a group could be weighed together kept the weight of one stone as weightEach.
  form.stones = d.form.stones.map((s) => {
    const old = s as StoneForm & { weightEach?: string };
    return { ...newStone(), ...s, weight: s.weight ?? old.weightEach ?? '', weightFor: s.weightFor ?? 'each' };
  });
  return { ...d, form };
}

function read(): Draft[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Draft[];
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null') as Draft | null;
    const all = old && !list.some((d) => d.id === old.id) ? [...list, old] : list;
    return all.map(upgrade).filter((d) => d !== undefined).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  } catch {
    return [];
  }
}
function write(list: Draft[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_DRAFTS)));
    localStorage.removeItem(OLD_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Newest first. */
export const storedDrafts = (): Draft[] => read();
export const hasDraft = (id: string) => read().some((d) => d.id === id);

/** Returns false when the browser refuses to store, so the form can warn before leaving. */
export function storeDraft(draft: Draft): boolean {
  return write([{ ...draft, at: new Date().toISOString() }, ...read().filter((d) => d.id !== draft.id)]);
}
/** Removes the draft of this deal only, so saving in one tab never erases what is being typed in another. */
export function clearDraft(id: string) {
  const list = read();
  if (list.some((d) => d.id === id)) write(list.filter((d) => d.id !== id));
}

/** What the next new deal form opens with: a chosen draft, an empty form (null), or else the newest draft. */
let prepared: Draft | null | undefined;

/** The next new deal opens with the customer, date and rate of this one. It is stored at once, so a refresh does not lose it. */
export function prepareAnother(deal: Deal, customer?: Customer, customers: Customer[] = []) {
  const { dealDate, customerId, customerName, usdRate, usdRateDate, usdRateSource } = formFromDeal(deal);
  prepared = { id: crypto.randomUUID(), partOf: deal.id, form: { ...newForm(), ...referrerFields(customers, customer), dealDate, customerId, customerName, usdRate, usdRateDate, usdRateSource, isPartOfLargerDeal: true } };
  storeDraft(prepared);
}
export function openDraft(id: string) {
  prepared = read().find((d) => d.id === id);
}
export function startEmpty() {
  prepared = null;
}
export function takeDraft(): Draft | undefined {
  const draft = prepared === null ? undefined : prepared ?? read()[0];
  prepared = undefined;
  return draft;
}
