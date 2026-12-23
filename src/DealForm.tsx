import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CUTS, DIAMOND_CLARITIES, DIAMOND_COLORS, DIAMOND_ID, GOLD_COLORS, GOLD_COST_BASIS, GOLD_KARATS, LIST_NAMES, REFERRAL_BASIS, STONE_COST_BASIS, STONE_ORIGINS,
  type Customer, type Deal, type FieldErrors, type ListKind, type Lists,
} from '../shared/model.ts';
import { formatMoney, formatPercent, margin, parseDecimal, toDecimalText, warnings } from '../shared/money.ts';
import { isRealDate, NEED_COST, todayInIsrael, validateDeal } from '../shared/validate.ts';
import { api, ApiError } from './api.ts';
import { byIds, cardOf, newIds, referrerFields, type Person } from './customers.ts';
import { CustomerPicker, personNote } from './CustomerPicker.tsx';
import { clearDraft, hasDraft, openDraft, startEmpty, storedDrafts, storeDraft, takeDraft } from './draft.ts';
import { caratText, formatDate, nameOf } from './format.ts';
import {
  formFromDeal, isBlank, liveTotals, liveWeights, newForm, newStone, stoneWeightNote, toInput, type FormState, type MoneyText, type StoneForm,
} from './formState.ts';
import { PhotoPicker, type FormPhoto } from './PhotoPicker.tsx';
import { ReferralDialog, type ReferralAnswer } from './ReferralDialog.tsx';
import { PageTitle, setLeaveGuard } from './router.tsx';
import { Confirm, NameDialog } from './ui.tsx';

type Option = readonly [value: string, label: string];
/** The value of the last option in a list that can grow. */
const ADD = '+';
const same = (values: readonly (string | number)[]): Option[] => values.map((v) => [String(v), String(v)]);
const entries = (map: Record<string, string>): Option[] => Object.entries(map);

interface FieldProps {
  path: string;
  label: string;
  required?: boolean;
  className?: string;
  hint?: ReactNode;
  errors: FieldErrors;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-required': boolean; 'aria-describedby'?: string }) => ReactNode;
}
function Field({ path, label, required = false, className = 's6', hint, errors, children }: FieldProps) {
  const error = errors[path];
  const id = path.replaceAll('.', '-');
  return (
    <div className={className}>
      <label htmlFor={id}>{label}{required && <> <span className="req" aria-hidden="true">*</span></>}</label>
      {children({ id, 'aria-invalid': !!error, 'aria-required': required, 'aria-describedby': error ? `${id}-err` : undefined })}
      {error && <p className="err" id={`${id}-err`}>{error}</p>}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

interface DealFormProps {
  deal?: Deal;
  customers: Customer[];
  lists: Lists;
  onLists: (lists: Lists) => void;
  onSaved: (deal: Deal) => void;
  onCancel: () => void;
  /** Opens an empty form instead of the draft. Only for a new deal. */
  onRestart?: () => void;
}
export function DealForm({ deal, customers, lists, onLists, onSaved, onCancel, onRestart }: DealFormProps) {
  const [draft] = useState(() => (deal ? undefined : takeDraft()));
  const [form, setForm] = useState<FormState>(() => (deal ? formFromDeal(deal) : draft?.form ?? newForm()));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dirty, setDirty] = useState(false);
  /** What is being saved now, or empty. The form is locked meanwhile, so nothing typed can be missed. */
  const [saving, setSaving] = useState('');
  const [saveError, setSaveError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [adding, setAdding] = useState<{ kind: ListKind; choose: (id: string) => void }>();
  const [rateState, setRateState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [dateChanged, setDateChanged] = useState(false);
  // Kept between attempts, so sending again after a network failure updates the same deal and does not add another.
  const [id, setId] = useState(() => deal?.id ?? draft?.id ?? crypto.randomUUID());
  /** The version this form is based on. Undefined until a new deal is saved. */
  const base = useRef(deal?.updatedAt);
  /** The stored version, when it turned out to be different from the one this form started from. */
  const [conflict, setConflict] = useState<Deal>();
  const saved = useRef(false);
  /** Set when leaving was decided, so nothing asks again on the way out. */
  const left = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const addStone = useRef<HTMLButtonElement>(null);
  const [draftFailed, setDraftFailed] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [photos, setPhotos] = useState<FormPhoto[]>(() => (deal?.photos ?? []).map((id) => ({ id })));
  const [preparing, setPreparing] = useState(false);
  /** Set once the deal itself is saved but some of its photos are not. */
  const [photosLeft, setPhotosLeft] = useState(false);
  const rateRequest = useRef(0);
  const focusError = useRef(false);

  const clearErrors = (paths: string[]) =>
    setErrors((e) => (paths.some((p) => p in e) ? Object.fromEntries(Object.entries(e).filter(([k]) => !paths.includes(k))) : e));
  const set = (change: Partial<FormState>) => {
    setForm((f) => ({ ...f, ...change }));
    setDirty(true);
    // Some errors are about several fields together, or about fields that this change hides.
    const related: string[] = Object.keys(change);
    if ('costMode' in change) related.push('totalCost', 'extraCostDetails', 'goldCost', 'extraCost', ...form.stones.map((_, i) => `stones.${i}.cost`));
    if ('extraCost' in change) related.push('extraCostDetails');
    if ('referralBasis' in change) related.push('referralCost', 'referralPercent');
    if ('hasCertificate' in change) related.push('certificateNumber', 'certificateTypeId');
    if (errors.goldCost === NEED_COST && ('goldCost' in change || 'extraCost' in change)) related.push('goldCost');
    clearErrors(related);
  };
  const customer: Person = { id: form.customerId, name: form.customerName, isNew: form.customerIsNew };
  const referrer: Person = { id: form.referrerId, name: form.referrerName, isNew: form.referrerIsNew };
  const customerCard = cardOf(customers, customer);
  /** The answer about a second referrer, kept for another attempt to save. */
  const referralAnswer = useRef<ReferralAnswer>(undefined);
  const [referralQuestion, setReferralQuestion] = useState<{ id: string; list: FormPhoto[] }>();
  function setCustomer(p: Person) {
    referralAnswer.current = undefined;
    // A name that was typed or chosen by hand stays; one that came from the previous customer's card is replaced.
    const auto = !deal && (form.referrerAuto || !form.referrerName.trim());
    set({ customerId: p.id, customerName: p.name, customerIsNew: !!p.isNew, ...(auto && referrerFields(customers, cardOf(customers, p))) });
  }
  function setReferrer(p: Person) {
    referralAnswer.current = undefined;
    set({ referrerId: p.id, referrerName: p.name, referrerIsNew: !!p.isNew, referrerAuto: false });
  }
  /** The customer's card names someone else as the referrer, and this form is what brings in the new name. */
  function mustAsk() {
    if (referralAnswer.current || !form.referrerName.trim() || !customerCard?.referrerIds.length) return false;
    const card = cardOf(customers, referrer);
    if (card && (card.id === customerCard.id || customerCard.referrerIds.includes(card.id))) return false;
    return !deal || deal.customerId !== customerCard.id || deal.referrerId !== card?.id;
  }
  const setStone = (i: number, change: Partial<StoneForm>) => {
    setForm((f) => ({ ...f, stones: f.stones.map((s, n) => (n === i ? { ...s, ...change } : s)) }));
    setDirty(true);
    const related = Object.keys(change).map((k) => `stones.${i}.${k}`);
    if ('costBasis' in change) related.push(`stones.${i}.cost`);
    if ('hasCertificate' in change) related.push(`stones.${i}.certificateNumber`, `stones.${i}.certificateTypeId`);
    if (errors.goldCost === NEED_COST && 'cost' in change) related.push('goldCost');
    clearErrors(related);
  };
  const setStones = (change: (stones: StoneForm[]) => StoneForm[]) => {
    setForm((f) => ({ ...f, stones: change(f.stones) }));
    setDirty(true);
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('stones')))); // positions have changed
  };

  async function loadRate(date: string) {
    const request = ++rateRequest.current;
    const typed = form.usdRateSource === 'manual' ? form.usdRate : '';
    setDateChanged(false);
    if (!isRealDate(date) || date < '2000-01-01' || date > todayInIsrael()) return setRateState('idle');
    setForm((f) => ({ ...f, usdRate: '', usdRateDate: null, usdRateSource: 'boi' }));
    setRateState('loading');
    const rate = await api.rate(date).catch(() => null);
    if (request !== rateRequest.current) return; // the date changed or a rate was typed meanwhile
    setRateState(rate ? 'idle' : 'failed');
    if (rate) {
      setForm((f) => ({ ...f, usdRate: toDecimalText(rate.rate, 4), usdRateDate: rate.date, usdRateSource: 'boi' }));
      clearErrors(['usdRate']);
    } else if (typed) setForm((f) => ({ ...f, usdRate: typed, usdRateDate: null, usdRateSource: 'manual' })); // a typed rate is replaced only by a real one
  }
  function changeDate(dealDate: string) {
    set({ dealDate });
    // A rate typed by hand is never replaced without asking.
    if (form.usdRateSource === 'manual' && form.usdRate.trim()) return setDateChanged(true);
    if (deal && dealDate === deal.dealDate) { // back to the original date: its saved rate is right, also without a connection
      rateRequest.current++;
      setRateState('idle');
      const { usdRate, usdRateDate, usdRateSource } = formFromDeal(deal);
      return set({ usdRate, usdRateDate, usdRateSource });
    }
    void loadRate(dealDate);
  }
  function typeRate(usdRate: string) {
    rateRequest.current++;
    setRateState('idle');
    setDateChanged(false);
    set({ usdRate, usdRateDate: null, usdRateSource: 'manual' });
  }
  useEffect(() => {
    if (!deal && !form.usdRate) void loadRate(form.dealDate);
    return () => { rateRequest.current++; };
  }, []);

  useEffect(() => {
    if (deal || !dirty || saved.current) return;
    if (isBlank(form)) clearDraft(id);
    else setDraftFailed(!storeDraft({ id, form, partOf: draft?.partOf }));
  }, [form, dirty]);

  // A new deal is kept as a draft, so leaving loses something only in these cases.
  const atRisk = !!saving || preparing || (dirty && (!!deal || photosLeft || draftFailed || photos.some((p) => p.ready)));
  /** A draft that was not stored, for example because the browser refused, is lost when leaving. */
  const losesWork = () => !left.current && (atRisk || (!deal && dirty && !isBlank(form) && !hasDraft(id)));
  const ask = () => { if (!saving) setLeaving(true); };
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (losesWork()) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    setLeaveGuard(atRisk && !left.current ? ask : undefined);
    return () => { removeEventListener('beforeunload', warn); setLeaveGuard(); };
  });
  function leave() {
    left.current = true;
    setLeaveGuard();
    onCancel();
  }

  useEffect(() => {
    if (!focusError.current) return;
    focusError.current = false;
    const first = document.querySelector<HTMLElement>('[aria-invalid=true]');
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: 'center' });
  }, [errors]);

  function showErrors(found: FieldErrors) {
    focusError.current = true;
    setErrors(found);
  }
  /** Returns what is left when something failed. It stops at the first failure, so the photos keep their order,
   *  and what succeeded is not sent again in the next attempt. */
  async function savePhotos(stored: Deal, list: FormPhoto[]) {
    // Only photos that were removed in this form. Others may have been added meanwhile from another device.
    const removed = (deal?.photos ?? []).filter((x) => !list.some((p) => p.id === x) && stored.photos.includes(x));
    const added = list.filter((p) => p.ready && !stored.photos.includes(p.id));
    // The server adds new photos at the end. When a different main photo was chosen, it is told the order.
    const ids = list.map((p) => p.id);
    const kept = [...stored.photos.filter((x) => !removed.includes(x)), ...added.map((p) => p.id)].filter((x) => ids.includes(x));
    const reorder = kept.join() !== ids.filter((x) => kept.includes(x)).join() ? 1 : 0;
    let done = 0;
    try {
      for (const x of removed) {
        await api.deletePhoto(x);
        done++;
      }
      for (const [i, p] of added.entries()) {
        setSaving(added.length === 1 ? 'מעלה תמונה...' : `מעלה תמונה ${i + 1} מתוך ${added.length}`);
        await api.addPhoto(stored.id, p.id, p.ready!);
        done++;
      }
      if (reorder) await api.orderPhotos(stored.id, ids);
    } catch (e) {
      return { left: removed.length + added.length + reorder - done, reason: (e as Error).message };
    }
    return null;
  }
  /** Saves the deal that was already stored under this id as a separate one, and this form as another. */
  function saveAsNew() {
    const newId = crypto.randomUUID();
    const list = photos.map((p) => ({ ...p, id: crypto.randomUUID() }));
    setId(newId);
    setPhotos(list);
    base.current = undefined;
    void save(newId, list);
  }
  async function save(id_ = id, list = photos) {
    setConflict(undefined);
    const input = toInput(form);
    const found = validateDeal(input);
    if (Object.keys(found).length) return showErrors(found);
    if (mustAsk()) return setReferralQuestion({ id: id_, list });
    setSaveError('');
    setErrors({});
    setSaving('שומר...');
    try {
      const result = await api.saveDeal(id_, input, {
        base: base.current, partOf: form.isPartOfLargerDeal ? draft?.partOf : undefined,
        others: newIds(customer, referrer).join(), referral: referralAnswer.current,
      });
      base.current = result.updatedAt;
      if (!deal) {
        saved.current = true;
        clearDraft(id);
      }
      const problem = await savePhotos(result, list);
      const final = list.length || result.photos.length ? await api.deal(id_).catch(() => result) : result;
      if (!mounted.current) return;
      if (!problem) {
        left.current = true;
        setLeaveGuard();
        return onSaved(final);
      }
      setSaving('');
      setPhotosLeft(true);
      setSaveError(`${problem.left === 1 ? 'העסקה נשמרה, אבל תמונה אחת לא עודכנה.' : `העסקה נשמרה, אבל ${problem.left} תמונות לא עודכנו.`} ${problem.reason}`);
    } catch (e) {
      setSaving('');
      if (e instanceof ApiError && e.current) setConflict(e.current);
      else if (e instanceof ApiError && e.fields) showErrors(e.fields);
      else setSaveError(`העסקה לא נשמרה. ${(e as Error).message}`);
    }
  }

  const options = (kind: ListKind, current: string): Option[] => lists[kind].filter((v) => !v.isHidden || v.id === current).map((v) => [v.id, v.name]);
  const listSelect = (kind: ListKind, path: string, label: string, value: string, choose: (id: string) => void, required = true, className?: string) =>
    select(path, label, value, [...options(kind, value), [ADD, '+ הוספת חדש']], (v) => (v === ADD ? setAdding({ kind, choose }) : choose(v)), required, className, true);
  /** In a closed list the arrow keys change the value at once, so moving down with them must stop before "+ הוספת חדש".
   *  It still opens when chosen from the open list, with the mouse, a finger, or Alt+Down and Enter. */
  const keepOffAdd = (e: React.KeyboardEvent<HTMLSelectElement>) => {
    const list = e.currentTarget, last = list.options.length - 1;
    const next = e.key === 'End' || e.key === 'PageDown' ? last : (e.key === 'ArrowDown' || e.key === 'ArrowRight') && !e.altKey ? list.selectedIndex + 1 : -1;
    if (next >= last) e.preventDefault();
  };
  const select = (path: string, label: string, value: string, opts: Option[], onChange: (v: string) => void, required: boolean, className = 's3 half', grows = false) => (
    <Field {...{ path, label, required, className, errors }}>
      {(p) => (
        <select {...p} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={grows ? keepOffAdd : undefined}>
          <option value="">{required ? 'בחירה' : ''}</option>
          {opts.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
      )}
    </Field>
  );
  const numeric = (path: string, label: string, value: string, onChange: (v: string) => void, mode: 'decimal' | 'numeric' = 'decimal', hint?: ReactNode) => (
    <Field {...{ path, label, hint, errors }} required className="s3 half">
      {(p) => <input {...p} className="n" inputMode={mode} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
  const moneyField = (path: string, label: string, value: MoneyText, onChange: (m: MoneyText) => void, required = false, hint?: ReactNode, className?: string) => (
    <Field {...{ path, label, required, hint, errors, className }}>
      {(p) => (
        <div className="money">
          <input {...p} className="n" inputMode="decimal" autoComplete="off" value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} />
          <select aria-label={`מטבע: ${label}`} value={value.currency} onChange={(e) => onChange({ ...value, currency: e.target.value as MoneyText['currency'] })}>
            <option value="ILS">₪</option>
            <option value="USD">$</option>
          </select>
        </div>
      )}
    </Field>
  );
  const money = (path: 'price' | 'totalCost' | 'goldCost' | 'extraCost' | 'referralCost', label: string, required = false, hint?: ReactNode, className?: string) =>
    moneyField(path, label, form[path], (m) => set({ [path]: m }), required, hint, className);
  /** Two or three buttons, one of them pressed: how a value is entered. */
  const choice = <T extends string>(label: string, value: T, labels: Record<T, string>, onChange: (v: T) => void, small = true) => (
    <div className={`seg${small ? ' small' : ''}`} role="group" aria-label={label}>
      {(Object.entries(labels) as [T, string][]).map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
  /** A checkbox, and when it is checked, the certificate type and number. Used for the item and for each stone group. */
  const certificate = (at: (key: string) => string, c: { hasCertificate: boolean; certificateTypeId: string; certificateNumber: string }, change: (c: Partial<FormState & StoneForm>) => void, label: string) => (
    <>
      <label className="chk s4" style={{ alignSelf: c.hasCertificate ? 'center' : 'end' }}>
        <input type="checkbox" checked={c.hasCertificate} onChange={(e) => change({ hasCertificate: e.target.checked })} />
        {label}
      </label>
      {c.hasCertificate && listSelect('certificate_type', at('certificateTypeId'), 'סוג התעודה', c.certificateTypeId, (v) => change({ certificateTypeId: v }), false, 's4')}
      {c.hasCertificate && (
        <Field path={at('certificateNumber')} label="מספר תעודה" className="s4" errors={errors}>
          {(p) => <input {...p} autoComplete="off" value={c.certificateNumber} onChange={(e) => change({ certificateNumber: e.target.value })} />}
        </Field>
      )}
    </>
  );
  const longText = (path: 'notes' | 'description', label: string) => (
    <Field {...{ path, label, errors }} className="s12">
      {(p) => <textarea {...p} value={form[path]} onChange={(e) => set({ [path]: e.target.value })} />}
    </Field>
  );

  const manual = form.usdRateSource === 'manual';
  const typedRate = manual ? parseDecimal(form.usdRate, 4) : null;
  const fetchRate = (text: string) => <button type="button" className="link small" onClick={() => void loadRate(form.dealDate)}>{text}</button>;
  const rateHint = rateState === 'loading' ? 'מביא שער מבנק ישראל...'
    : rateState === 'failed' ? <>לא התקבל שער מבנק ישראל. {form.usdRate ? 'השער שהוקלד נשאר.' : 'אפשר להקליד אותו ידנית.'} {fetchRate('ניסיון נוסף')}</>
    : dateChanged ? (
      <div className="note small" role="alert">
        התאריך השתנה, והשער הוקלד ידנית. {fetchRate('החלפה בשער של בנק ישראל')}{' '}
        <button type="button" className="link small" onClick={() => setDateChanged(false)}>להשאיר</button>
      </div>
    )
    : manual ? <>{typedRate !== null && (typedRate < 20_000 || typedRate > 70_000) && 'השער נראה חריג, כדאי לבדוק. '}הוקלד ידנית. {fetchRate('החלפה בשער של בנק ישראל')}</>
    : form.usdRateDate ? `בנק ישראל, ${formatDate(form.usdRateDate)}` : null;
  const live = liveTotals(form);
  const alerts = warnings(toInput(form), live.profit);
  const breakdownTyped = [form.goldCost, form.extraCost, ...form.stones.map((s) => s.cost)].some((m) => m.text.trim());
  if (form.costMode === 'total' && breakdownTyped) alerts.push('הפירוט שהוזן לא יישמר, אלא רק הסכום הכולל. כדי לשמור אותו צריך לחזור ל"פירוט".');
  if (form.costMode === 'breakdown' && form.totalCost.text.trim()) alerts.push('הסכום הכולל שהוזן לא יישמר, אלא רק הפירוט.');
  const hasExtra = !!form.extraCost.text.trim() && toInput(form).extraCost?.amount !== 0;
  const problems = Object.keys(errors).length;
  const message = saveError || (problems === 1 ? 'יש שדה אחד שצריך לתקן' : problems ? `יש ${problems} שדות שצריך לתקן` : '');
  const oldDate = draft && !draft.partOf && form.dealDate === draft.form.dealDate && form.dealDate !== todayInIsrael();
  const otherDrafts = deal ? [] : storedDrafts().filter((x) => x.id !== id);
  const weights = liveWeights(form);
  const suggested = byIds(customers, customerCard?.referrerIds ?? []);
  const ils = (v: number | null | undefined) => (v === null || v === undefined ? '-' : formatMoney(v, 'ILS'));
  const breakdown = form.costMode === 'breakdown';

  return (
    <main className="app">
      <header className="top">
        <PageTitle>{deal ? 'עריכת עסקה' : 'עסקה חדשה'}</PageTitle>
        <button className="btn" disabled={!!saving} onClick={() => (losesWork() ? ask() : leave())}>{deal ? 'ביטול' : 'חזרה לרשימה'}</button>
      </header>
      <div className="wrap" inert={!!saving}>
        {draft && !photosLeft && (
          <div className="note draft" role="status">
            {draft.partOf ? `תכשיט נוסף מאותה עסקה. הלקוח, התאריך והשער מולאו.` : 'הוחזרו הפרטים שהוקלדו ולא נשמרו. תמונות צריך לבחור שוב.'}{' '}
            {oldDate && isRealDate(form.dealDate) && <b>תאריך העסקה בטיוטה: {formatDate(form.dealDate)}. </b>}
            <button type="button" className="link small" onClick={() => setRestarting(true)}>התחלה מחדש</button>
          </div>
        )}
        {otherDrafts.length > 0 && (
          <div className="note draft" role="status">
            {otherDrafts.length === 1 ? 'יש עוד טיוטה שלא נשמרה:' : `יש עוד ${otherDrafts.length} טיוטות שלא נשמרו:`}{' '}
            {otherDrafts.map((x, i) => (
              <span key={x.id}>
                {i > 0 && ', '}
                <button type="button" className="link small" onClick={() => { openDraft(x.id); onRestart?.(); }}>
                  {x.form.customerName.trim() || 'ללא שם לקוח'}{x.at && `, ${formatDate(x.at.slice(0, 10))}`}
                </button>
              </span>
            ))}
          </div>
        )}
        <p className="hint" style={{ margin: '0 0 12px' }}><span className="req">*</span> שדה חובה. כל הסכומים לפני מע"מ.</p>

        <section className="sec">
          <h2>עסקה</h2>
          <div className="g">
            <Field path="dealDate" label="תאריך" required className="s3 half" errors={errors}>
              {(p) => <input {...p} type="date" max={todayInIsrael()} value={form.dealDate} onChange={(e) => changeDate(e.target.value)} />}
            </Field>
            {numeric('usdRate', 'שער יציג', form.usdRate, typeRate, 'decimal', rateHint)}
            <Field path="customerName" label="שם הלקוח" required errors={errors} hint={personNote(customers, customer)}>
              {(p) => <CustomerPicker field={p} customers={customers} value={customer} onChange={setCustomer} />}
            </Field>
            {money('price', 'מחיר סופי ששולם (לפני מע"מ)', true, form.isPartOfLargerDeal ? 'המחיר של התכשיט הזה בלבד, לא של כל העסקה. כך גם העלויות.' : undefined)}
            <label className="chk s6">
              <input type="checkbox" checked={form.isPartOfLargerDeal} onChange={(e) => set({ isPartOfLargerDeal: e.target.checked })} />
              חלק מעסקה עם כמה תכשיטים
            </label>
            {longText('notes', 'הערות')}
          </div>
        </section>

        <section className="sec">
          <h2>תכשיט ותמונות</h2>
          <div className="g">
            {listSelect('jewelry_type', 'jewelryTypeId', 'סוג התכשיט', form.jewelryTypeId, (v) => set({ jewelryTypeId: v }))}
            {numeric('goldWeight', 'משקל הזהב (גרם)', form.goldWeight, (v) => set({ goldWeight: v }))}
            {select('goldKarat', 'קראט הזהב', form.goldKarat, same(GOLD_KARATS), (v) => set({ goldKarat: v }), true)}
            {select('goldColor', 'צבע הזהב', form.goldColor, entries(GOLD_COLORS), (v) => set({ goldColor: v }), true)}
            {longText('description', 'תיאור')}
            <PhotoPicker photos={photos} onBusy={setPreparing} onChange={(change) => { setPhotos(change); setDirty(true); }} />
            {certificate((key) => key, form, set, 'ניתנה תעודה לתכשיט')}
          </div>
        </section>

        <section className="sec">
          <h2>אבנים</h2>
          {weights.length > 0 && (
            <p className="weights" aria-label="משקל כולל לפי סוג אבן">
              {weights.map((w) => <span key={w.stoneTypeId}>{nameOf(lists, 'stone_type', w.stoneTypeId) || 'אבן'} <bdi dir="ltr">{caratText(w.total)}</bdi> קראט</span>)}
            </p>
          )}
          <div>
            {form.stones.map((s, i) => {
              const at = (key: string) => `stones.${i}.${key}`;
              const diamond = s.stoneTypeId === DIAMOND_ID;
              const weightNote = stoneWeightNote(s);
              const quantity = Number(s.quantity);
              const group = quantity > 1 && s.weightFor === 'group';
              const describe = (key: 'color' | 'clarity', label: string, opts: string[]) => diamond
                ? select(at(key), label, s[key], same(opts), (v) => setStone(i, { [key]: v }), false)
                : (
                  <Field path={at(key)} label={label} className="s3 half" errors={errors}>
                    {(p) => <input {...p} autoComplete="off" value={s[key]} onChange={(e) => setStone(i, { [key]: e.target.value })} />}
                  </Field>
                );
              return (
                <div className="stone" key={s.key} role="group" aria-label={`אבן ${i + 1}`}>
                  <div className="sh">
                    <b>{quantity > 1 ? `קבוצה של ${quantity} אבנים זהות` : 'אבן אחת'}</b>
                    <span className="sub">{weightNote}</span>
                    <button type="button" className="link" onClick={() => setStones((all) => all.toSpliced(i + 1, 0, { ...s, key: crypto.randomUUID() }))}>שכפול</button>
                    <button type="button" className="link del" onClick={() => { setStones((all) => all.toSpliced(i, 1)); addStone.current?.focus({ preventScroll: true }); }}>הסרה</button>
                  </div>
                  <div className="g">
                    {listSelect('stone_type', at('stoneTypeId'), 'סוג האבן', s.stoneTypeId,
                      (v) => setStone(i, { stoneTypeId: v, ...(diamond !== (v === DIAMOND_ID) && { color: '', clarity: '' }) }))}
                    {numeric(at('quantity'), 'כמות', s.quantity, (v) => setStone(i, { quantity: v }), 'numeric')}
                    {numeric(at('weight'), group ? 'משקל הקבוצה (קראט)' : 'משקל לאבן (קראט)', s.weight, (v) => setStone(i, { weight: v }), 'decimal', quantity > 1 && (
                      <div className="seg small" role="group" aria-label={`המשקל שהוזן, אבן ${i + 1}`}>
                        <button type="button" aria-pressed={!group} onClick={() => setStone(i, { weightFor: 'each' })}>לאבן</button>
                        <button type="button" aria-pressed={group} onClick={() => setStone(i, { weightFor: 'group' })}>לכל הקבוצה</button>
                      </div>
                    ))}
                    {select(at('origin'), 'מקור האבן', s.origin, entries(STONE_ORIGINS), (v) => setStone(i, { origin: v }), true)}
                    {listSelect('shape', at('shapeId'), 'צורה', s.shapeId, (v) => setStone(i, { shapeId: v }))}
                    {describe('color', 'צבע', DIAMOND_COLORS)}
                    {describe('clarity', 'ניקיון', DIAMOND_CLARITIES)}
                    {select(at('cut'), 'ליטוש', s.cut, same(CUTS), (v) => setStone(i, { cut: v }), false)}
                    {breakdown && moneyField(at('cost'), s.costBasis === 'per_carat' ? 'עלות לקראט' : 'עלות הקבוצה', s.cost, (cost) => setStone(i, { cost }), false, (
                      <>
                        {choice(`העלות שהוזנה, אבן ${i + 1}`, s.costBasis, STONE_COST_BASIS, (costBasis) => setStone(i, { costBasis }))}
                        {s.costBasis === 'per_carat' && s.cost.text.trim() && <span>עלות הקבוצה: <bdi dir="ltr">{ils(live.parts?.stoneGroups[i])}</bdi></span>}
                      </>
                    ), 's6')}
                    {certificate(at, s, (c) => setStone(i, c), 'יש תעודה לאבן')}
                  </div>
                </div>
              );
            })}
            {!form.stones.length && <p className="sub" style={{ marginBottom: 12 }}>אם אין בתכשיט אבנים, אפשר להשאיר ריק.</p>}
          </div>
          <button ref={addStone} type="button" className="btn" onClick={() => setStones((all) => [...all, newStone()])}>+ הוספת אבן</button>
          {errors.stones && <p className="err">{errors.stones}</p>}
        </section>

        <section className="sec">
          <h2>עלויות</h2>
          <div className="seg" role="group" aria-label="אופן הזנת העלות" style={{ marginBottom: 16 }}>
            <button type="button" aria-pressed={form.costMode === 'breakdown'} onClick={() => set({ costMode: 'breakdown' })}>פירוט</button>
            <button type="button" aria-pressed={form.costMode === 'total'} onClick={() => set({ costMode: 'total' })}>סכום כולל בלבד</button>
          </div>
          <div className="g">
            {form.costMode === 'total' ? money('totalCost', 'עלות כוללת', true) : (
              <>
                {money('goldCost', form.goldCostBasis === 'per_gram' ? 'עלות הזהב לגרם' : 'עלות הזהב', false, (
                  <>
                    {choice('אופן הזנת עלות הזהב', form.goldCostBasis, GOLD_COST_BASIS, (goldCostBasis) => set({ goldCostBasis }))}
                    {form.goldCostBasis === 'per_gram' && form.goldCost.text.trim() && <span>עלות הזהב: <bdi dir="ltr">{ils(live.parts?.gold)}</bdi></span>}
                  </>
                ))}
                <div className="s6">
                  <span className="lbl">עלות האבנים</span>
                  <p className="calc">
                    {!form.stones.length ? 'אין אבנים' : form.stones.some((x) => x.cost.text.trim()) ? <bdi dir="ltr">{ils(live.parts?.stones)}</bdi> : 'לא הוזנה'}
                  </p>
                  <div className="hint">מחושבת מהעלות של כל קבוצת אבנים, בחלק "אבנים".</div>
                </div>
                {money('extraCost', 'עלויות נוספות')}
                {hasExtra && (
                  <Field path="extraCostDetails" label="פירוט העלויות הנוספות" required className="s12" errors={errors}>
                    {(p) => <input {...p} placeholder="למשל תעודה, אריזה, משלוח" value={form.extraCostDetails} onChange={(e) => set({ extraCostDetails: e.target.value })} />}
                  </Field>
                )}
              </>
            )}
          </div>
          <h3 className="sub-h">מי שהביא את הלקוח</h3>
          <div className="g">
            <Field path="referrerName" label="שם" errors={errors} hint={form.referrerAuto ? 'מולא מהכרטיס של הלקוח.' : form.referrerName.trim() ? personNote(customers, referrer) : suggested.length > 0 && (
              <>בכרטיס של הלקוח רשום: {suggested.map((x) => <button key={x.id} type="button" className="link small" style={{ marginInlineEnd: 14 }} onClick={() => setReferrer({ id: x.id, name: x.name })}>{x.name}</button>)}</>
            )}>
              {(p) => <CustomerPicker field={p} customers={customers} value={referrer} onChange={setReferrer} />}
            </Field>
            {form.referralBasis === 'amount'
              ? money('referralCost', 'עלות', false, choice('אופן הזנת העלות למי שהביא את הלקוח', form.referralBasis, REFERRAL_BASIS, (referralBasis) => set({ referralBasis })))
              : (
                <Field path="referralPercent" label="אחוז מהמחיר" errors={errors} hint={(
                  <>
                    {choice('אופן הזנת העלות למי שהביא את הלקוח', form.referralBasis, REFERRAL_BASIS, (referralBasis) => set({ referralBasis }))}
                    {form.referralPercent.trim() && <span>סכום: <bdi dir="ltr">{ils(live.parts?.referral)}</bdi></span>}
                  </>
                )}>
                  {(p) => <div className="money"><input {...p} className="n" inputMode="decimal" autoComplete="off" value={form.referralPercent} onChange={(e) => set({ referralPercent: e.target.value })} /><span className="unit">%</span></div>}
                </Field>
              )}
          </div>
          <div role="status">{alerts.map((a) => <p className="note" key={a}>{a}</p>)}</div>
        </section>
      </div>

      <div className="save">
        <div className="in">
          {message && <p className="err" role="alert">{message}</p>}
          <div className="t"><span>עלות</span><bdi dir="ltr">{live.cost === null ? '-' : formatMoney(live.cost, 'ILS')}</bdi></div>
          <div className="t"><span>{(live.profit ?? 0) < 0 ? 'הפסד' : 'רווח'}</span><bdi dir="ltr" className={(live.profit ?? 0) < 0 ? 'loss' : 'profit'}>{live.profit === null ? '-' : formatMoney(live.profit, 'ILS')}</bdi></div>
          <div className="t"><span>שיעור רווח</span><bdi dir="ltr" className={(live.profit ?? 0) < 0 ? 'loss' : 'profit'}>{live.profit === null || live.price === null ? '-' : formatPercent(margin({ price: live.price, profit: live.profit }))}</bdi></div>
          <button className="btn main" disabled={!!saving || preparing} onClick={() => void save()}>{saving ? saving : photosLeft ? 'ניסיון נוסף' : 'שמירה'}</button>
        </div>
      </div>
      {referralQuestion && customerCard && (
        <ReferralDialog customer={customerCard.name} current={suggested.map((x) => x.name)} added={form.referrerName.trim()} canKeep onCancel={() => setReferralQuestion(undefined)}
          onAnswer={(a) => { referralAnswer.current = a; setReferralQuestion(undefined); void save(referralQuestion.id, referralQuestion.list); }} />
      )}
      {conflict && (deal ? (
        <Confirm title="העסקה השתנתה במקום אחר" confirm="שמירת הגרסה שלי" other={{ label: 'פתיחת הגרסה המעודכנת', onClick: leave }} cancel="חזרה לטופס"
          onConfirm={() => { base.current = conflict.updatedAt; void save(); }} onCancel={() => setConflict(undefined)}>
          מאז שהטופס נפתח, העסקה עודכנה במכשיר אחר או בחלון אחר. שמירת הגרסה שלך תחליף את השינויים שנעשו שם, ופתיחת הגרסה המעודכנת תבטל את מה ששינית כאן.
        </Confirm>
      ) : (
        <Confirm title="העסקה כבר נשמרה קודם" confirm="עדכון העסקה השמורה" other={{ label: 'שמירה כעסקה חדשה', onClick: saveAsNew }} cancel="חזרה לטופס"
          onConfirm={() => { base.current = conflict.updatedAt; void save(); }} onCancel={() => setConflict(undefined)}>
          <p>במערכת כבר שמורה: {nameOf(lists, 'jewelry_type', conflict.jewelryTypeId)}, {conflict.customerName}, {formatDate(conflict.dealDate)}, <bdi dir="ltr">{formatMoney(conflict.price.amount, conflict.price.currency)}</bdi>.</p>
          <p>אם זו מכירה אחרת, צריך לשמור אותה כעסקה חדשה.</p>
        </Confirm>
      ))}
      {restarting && (
        <Confirm title="להתחיל טופס ריק?" confirm="התחלה מחדש" cancel="ביטול" onConfirm={() => { saved.current = true; clearDraft(id); startEmpty(); onRestart?.(); }} onCancel={() => setRestarting(false)}>
          הפרטים שמולאו בטופס הזה יימחקו. עסקאות שכבר נשמרו לא ישתנו.
        </Confirm>
      )}
      {adding && (
        <NameDialog title="הוספה לרשימה" label={LIST_NAMES[adding.kind]} onCancel={() => setAdding(undefined)}
          onSave={async (name) => {
            const added = await api.addListValue(adding.kind, name);
            onLists(added.lists);
            adding.choose(added.id);
            setAdding(undefined);
          }} />
      )}
      {leaving && (
        <Confirm title={photosLeft || (!deal && !draftFailed) ? 'לצאת בלי התמונות?' : 'לצאת בלי לשמור?'} confirm="יציאה בלי שמירה" cancel="המשך עריכה" onConfirm={leave} onCancel={() => setLeaving(false)}>
          {!deal && !photosLeft && !draftFailed ? 'מה שהוקלד נשמר כטיוטה, אבל התמונות לא.' : photosLeft ? 'העסקה שמורה. השינויים בתמונות שלא עודכנו, ופרטים ששונו מאז, לא יישמרו.' : 'הפרטים שהוזנו בטופס לא יישמרו.'}
        </Confirm>
      )}
    </main>
  );
}
