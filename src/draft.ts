import type { Deal } from '../shared/model.ts';
import { formFromDeal, newForm, type FormState } from './formState.ts';

/** What was typed in a new deal and not saved yet. Photos are too big to be kept here. */
export interface Draft {
  /** The id the deal will get, so a deal that was saved just before the page closed is not added twice. */
  id: string;
  form: FormState;
  /** The first item of the same sale. It is marked as "part of a larger deal" when this one is saved. */
  partOf?: string;
}

// The number changes when the form structure changes, so an old draft is never loaded into a new form.
const KEY = 'deal-draft-1';
let prepared: Draft | undefined;

export function storedDraft(): Draft | undefined {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null;
    if (!d?.id || !d.form || !Array.isArray(d.form.stones)) return undefined;
    // Drafts typed before a group could be weighed together kept the weight of one stone as weightEach.
    const stones = d.form.stones.map((s) => {
      const old = s as typeof s & { weightEach?: string };
      return { ...s, weight: s.weight ?? old.weightEach ?? '', weightFor: s.weightFor ?? 'each' };
    });
    return { ...d, form: { ...newForm(), ...d.form, stones } };
  } catch {
    return undefined;
  }
}
/** Returns false when the browser refuses to store, so the form can warn before leaving. */
export function storeDraft(draft: Draft): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
/** Removes the draft of this deal only, so saving in one tab never erases what is being typed in another. */
export function clearDraft(id: string) {
  if (storedDraft()?.id !== id) return;
  try { localStorage.removeItem(KEY); } catch { /* nothing is stored */ }
}

/** The next new deal opens with the customer, date and rate of this one. */
export function prepareAnother(deal: Deal) {
  const { dealDate, customerName, usdRate, usdRateDate, usdRateSource } = formFromDeal(deal);
  clearDraft(storedDraft()?.id ?? '');
  prepared = { id: crypto.randomUUID(), partOf: deal.id, form: { ...newForm(), dealDate, customerName, usdRate, usdRateDate, usdRateSource, isPartOfLargerDeal: true } };
}
export function takeDraft(): Draft | undefined {
  const draft = prepared ?? storedDraft();
  prepared = undefined;
  return draft;
}
