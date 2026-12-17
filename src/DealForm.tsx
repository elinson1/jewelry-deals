import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CUTS, DIAMOND_CLARITIES, DIAMOND_COLORS, DIAMOND_ID, GOLD_COLORS, GOLD_KARATS, LIST_NAMES, STONE_ORIGINS,
  type Deal, type FieldErrors, type ListKind, type Lists,
} from '../shared/model.ts';
import { formatMoney, toDecimalText, warnings } from '../shared/money.ts';
import { isRealDate, todayInIsrael, validateDeal } from '../shared/validate.ts';
import { api, ApiError } from './api.ts';
import { clearDraft, storeDraft, takeDraft } from './draft.ts';
import { formatDate } from './format.ts';
import { formFromDeal, liveTotals, newForm, newStone, toInput, totalCarats, type FormState, type MoneyText, type StoneForm } from './formState.ts';
import { PhotoPicker, type FormPhoto } from './PhotoPicker.tsx';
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
  lists: Lists;
  onLists: (lists: Lists) => void;
  onSaved: (deal: Deal) => void;
  onCancel: () => void;
  /** Opens an empty form instead of the draft. Only for a new deal. */
  onRestart?: () => void;
}
export function DealForm({ deal, lists, onLists, onSaved, onCancel, onRestart }: DealFormProps) {
  const [draft] = useState(() => (deal ? undefined : takeDraft()));
  const [form, setForm] = useState<FormState>(() => (deal ? formFromDeal(deal) : draft?.form ?? newForm()));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [adding, setAdding] = useState<{ kind: ListKind; choose: (id: string) => void }>();
  const [rateState, setRateState] = useState<'idle' | 'loading' | 'failed'>('idle');
  // Created once, so sending again after a network failure updates the same deal and does not add another.
  const [id] = useState(() => deal?.id ?? draft?.id ?? crypto.randomUUID());
  const saved = useRef(false);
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
    clearErrors(Object.keys(change));
  };
  const setStone = (i: number, change: Partial<StoneForm>) => {
    setForm((f) => ({ ...f, stones: f.stones.map((s, n) => (n === i ? { ...s, ...change } : s)) }));
    setDirty(true);
    clearErrors(Object.keys(change).map((k) => `stones.${i}.${k}`));
  };
  const setStones = (change: (stones: StoneForm[]) => StoneForm[]) => {
    setForm((f) => ({ ...f, stones: change(f.stones) }));
    setDirty(true);
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('stones')))); // positions have changed
  };

  async function loadRate(date: string) {
    const request = ++rateRequest.current;
    if (!isRealDate(date) || date < '2000-01-01' || date > todayInIsrael()) return setRateState('idle');
    setForm((f) => ({ ...f, usdRate: '', usdRateDate: null, usdRateSource: 'boi' }));
    setRateState('loading');
    const rate = await api.rate(date).catch(() => null);
    if (request !== rateRequest.current) return; // the date changed or a rate was typed meanwhile
    setRateState(rate ? 'idle' : 'failed');
    if (rate) {
      setForm((f) => ({ ...f, usdRate: toDecimalText(rate.rate, 4), usdRateDate: rate.date, usdRateSource: 'boi' }));
      clearErrors(['usdRate']);
    }
  }
  function changeDate(dealDate: string) {
    set({ dealDate });
    // A rate typed by hand is never replaced without asking; the hint below the field offers it.
    if (form.usdRateSource === 'boi' || !form.usdRate.trim()) void loadRate(dealDate);
  }
  function typeRate(usdRate: string) {
    rateRequest.current++;
    setRateState('idle');
    set({ usdRate, usdRateDate: null, usdRateSource: 'manual' });
  }
  useEffect(() => {
    if (!deal && !form.usdRate) void loadRate(form.dealDate);
    return () => { rateRequest.current++; };
  }, []);

  useEffect(() => {
    if (!deal && dirty && !saved.current) setDraftFailed(!storeDraft({ id, form, partOf: draft?.partOf }));
  }, [form, dirty]);

  // A new deal is kept as a draft, so leaving loses something only in these cases.
  const atRisk = dirty && (!!deal || photosLeft || draftFailed || photos.some((p) => p.ready));
  useEffect(() => {
    if (!atRisk) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [atRisk]);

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
    const count = Object.keys(found).length;
    setSaveError(count === 1 ? 'יש שדה אחד שצריך לתקן' : `יש ${count} שדות שצריך לתקן`);
  }
  /** Returns how many photos could not be saved or removed. What succeeded is not sent again. */
  async function savePhotos(stored: Deal) {
    let failed = 0;
    for (const old of stored.photos.filter((x) => !photos.some((p) => p.id === x))) {
      await api.deletePhoto(old).catch(() => { failed++; });
    }
    for (const p of photos.filter((x) => x.ready && !stored.photos.includes(x.id))) {
      await api.addPhoto(stored.id, p.id, p.ready!).catch(() => { failed++; });
    }
    return failed;
  }
  async function save() {
    const input = toInput(form);
    const found = validateDeal(input);
    if (Object.keys(found).length) return showErrors(found);
    setSaveError('');
    setErrors({});
    setSaving(true);
    try {
      const result = await api.saveDeal(id, input, form.isPartOfLargerDeal ? draft?.partOf : undefined);
      if (!deal) {
        saved.current = true;
        clearDraft();
      }
      const failed = await savePhotos(result);
      if (!failed) return onSaved(photos.length || result.photos.length ? await api.deal(id).catch(() => result) : result);
      setSaving(false);
      setPhotosLeft(true);
      setSaveError(failed === 1 ? 'העסקה נשמרה, אבל תמונה אחת לא עודכנה.' : `העסקה נשמרה, אבל ${failed} תמונות לא עודכנו.`);
    } catch (e) {
      setSaving(false);
      if (e instanceof ApiError && e.fields) showErrors(e.fields);
      else setSaveError(`העסקה לא נשמרה. ${(e as Error).message}`);
    }
  }

  const options = (kind: ListKind, current: string): Option[] => lists[kind].filter((v) => !v.isHidden || v.id === current).map((v) => [v.id, v.name]);
  const listSelect = (kind: ListKind, path: string, label: string, value: string, choose: (id: string) => void) =>
    select(path, label, value, [...options(kind, value), [ADD, '+ הוספת חדש']], (v) => (v === ADD ? setAdding({ kind, choose }) : choose(v)), true);
  const select = (path: string, label: string, value: string, opts: Option[], onChange: (v: string) => void, required: boolean, className = 's3 half') => (
    <Field {...{ path, label, required, className, errors }}>
      {(p) => (
        <select {...p} value={value} onChange={(e) => onChange(e.target.value)}>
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
  const money = (path: 'price' | 'totalCost' | 'goldCost' | 'stonesCost' | 'laborCost' | 'extraCost', label: string, required = false) => {
    const value: MoneyText = form[path];
    return (
      <Field {...{ path, label, required, errors }}>
        {(p) => (
          <div className="money">
            <input {...p} className="n" inputMode="decimal" autoComplete="off" value={value.text} onChange={(e) => set({ [path]: { ...value, text: e.target.value } })} />
            <select aria-label={`מטבע: ${label}`} value={value.currency} onChange={(e) => set({ [path]: { ...value, currency: e.target.value as MoneyText['currency'] } })}>
              <option value="ILS">₪</option>
              <option value="USD">$</option>
            </select>
          </div>
        )}
      </Field>
    );
  };
  const longText = (path: 'notes' | 'description', label: string) => (
    <Field {...{ path, label, errors }} className="s12">
      {(p) => <textarea {...p} value={form[path]} onChange={(e) => set({ [path]: e.target.value })} />}
    </Field>
  );

  const manual = form.usdRateSource === 'manual';
  const rateHint = rateState === 'loading' ? 'מביא שער מבנק ישראל...'
    : rateState === 'failed' ? 'לא התקבל שער מבנק ישראל. אפשר להקליד אותו ידנית.'
    : manual ? <>הוקלד ידנית. <button type="button" className="link small" onClick={() => void loadRate(form.dealDate)}>החלפה בשער של בנק ישראל</button></>
    : form.usdRateDate ? `בנק ישראל, ${formatDate(form.usdRateDate)}` : null;
  const live = liveTotals(form);
  const alerts = warnings(toInput(form), live && live.profit);
  const hasExtra = !!form.extraCost.text.trim() && Number(form.extraCost.text.replaceAll(',', '')) !== 0;

  return (
    <main className="app">
      <header className="top">
        <h1>{deal ? 'עריכת עסקה' : 'עסקה חדשה'}</h1>
        <button className="btn" onClick={() => (atRisk ? setLeaving(true) : onCancel())}>{deal ? 'ביטול' : 'חזרה לרשימה'}</button>
      </header>
      <div className="wrap">
        {draft && !photosLeft && (
          <div className="note draft" role="status">
            {draft.partOf ? `תכשיט נוסף מאותה עסקה. הלקוח, התאריך והשער מולאו.` : 'הוחזרו הפרטים שהוקלדו ולא נשמרו. תמונות צריך לבחור שוב.'}{' '}
            <button type="button" className="link small" onClick={() => setRestarting(true)}>התחלה מחדש</button>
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
            <Field path="customerName" label="שם הלקוח" required errors={errors}>
              {(p) => <input {...p} autoComplete="off" value={form.customerName} onChange={(e) => set({ customerName: e.target.value })} />}
            </Field>
            {money('price', 'מחיר סופי ששולם (לפני מע"מ)', true)}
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
            <label className="chk s4" style={{ alignSelf: form.hasCertificate ? 'center' : 'end' }}>
              <input type="checkbox" checked={form.hasCertificate} onChange={(e) => set({ hasCertificate: e.target.checked })} />
              ניתנה תעודה לתכשיט
            </label>
            {form.hasCertificate && (
              <Field path="certificateNumber" label="מספר תעודה" className="s4" errors={errors}>
                {(p) => <input {...p} autoComplete="off" value={form.certificateNumber} onChange={(e) => set({ certificateNumber: e.target.value })} />}
              </Field>
            )}
          </div>
        </section>

        <section className="sec">
          <h2>אבנים</h2>
          <div>
            {form.stones.map((s, i) => {
              const at = (key: string) => `stones.${i}.${key}`;
              const diamond = s.stoneTypeId === DIAMOND_ID;
              const carats = totalCarats(s);
              const quantity = Number(s.quantity);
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
                    <span className="sub">{carats && `משקל כולל: ${carats} קראט`}</span>
                    <button type="button" className="link" onClick={() => setStones((all) => all.toSpliced(i + 1, 0, { ...s, key: crypto.randomUUID() }))}>שכפול</button>
                    <button type="button" className="link del" onClick={() => setStones((all) => all.toSpliced(i, 1))}>הסרה</button>
                  </div>
                  <div className="g">
                    {listSelect('stone_type', at('stoneTypeId'), 'סוג האבן', s.stoneTypeId,
                      (v) => setStone(i, { stoneTypeId: v, ...(diamond !== (v === DIAMOND_ID) && { color: '', clarity: '' }) }))}
                    {numeric(at('quantity'), 'כמות', s.quantity, (v) => setStone(i, { quantity: v }), 'numeric')}
                    {numeric(at('weightEach'), 'משקל לאבן (קראט)', s.weightEach, (v) => setStone(i, { weightEach: v }))}
                    {select(at('origin'), 'מקור האבן', s.origin, entries(STONE_ORIGINS), (v) => setStone(i, { origin: v }), true)}
                    {listSelect('shape', at('shapeId'), 'צורה', s.shapeId, (v) => setStone(i, { shapeId: v }))}
                    {describe('color', 'צבע', DIAMOND_COLORS)}
                    {describe('clarity', 'ניקיון', DIAMOND_CLARITIES)}
                    {select(at('cut'), 'ליטוש', s.cut, same(CUTS), (v) => setStone(i, { cut: v }), false)}
                  </div>
                </div>
              );
            })}
            {!form.stones.length && <p className="sub" style={{ marginBottom: 12 }}>אם אין בתכשיט אבנים, אפשר להשאיר ריק.</p>}
          </div>
          <button type="button" className="btn" onClick={() => setStones((all) => [...all, newStone()])}>+ הוספת אבן</button>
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
                {money('goldCost', 'עלות הזהב')}
                {money('stonesCost', 'עלות האבנים')}
                {money('laborCost', 'עלות העבודה')}
                {money('extraCost', 'עלויות נוספות')}
                {hasExtra && (
                  <Field path="extraCostDetails" label="פירוט העלויות הנוספות" required className="s12" errors={errors}>
                    {(p) => <input {...p} placeholder="למשל תעודה, אריזה, משלוח" value={form.extraCostDetails} onChange={(e) => set({ extraCostDetails: e.target.value })} />}
                  </Field>
                )}
              </>
            )}
          </div>
          <div role="status">{alerts.map((a) => <p className="note" key={a}>{a}</p>)}</div>
        </section>
      </div>

      <div className="save">
        <div className="in">
          {saveError && <p className="err" role="alert">{saveError}</p>}
          <div className="t"><span>עלות</span><bdi dir="ltr">{live ? formatMoney(live.cost, 'ILS') : '-'}</bdi></div>
          <div className="t"><span>{live && live.profit < 0 ? 'הפסד' : 'רווח'}</span><bdi dir="ltr" className={live && live.profit < 0 ? 'loss' : 'profit'}>{live ? formatMoney(live.profit, 'ILS') : '-'}</bdi></div>
          <button className="btn main" disabled={saving || preparing} onClick={() => void save()}>{saving ? 'שומר...' : photosLeft ? 'ניסיון נוסף' : 'שמירה'}</button>
        </div>
      </div>
      {restarting && (
        <Confirm title="להתחיל טופס ריק?" confirm="התחלה מחדש" cancel="ביטול" onConfirm={() => { saved.current = true; clearDraft(); onRestart?.(); }} onCancel={() => setRestarting(false)}>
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
        <Confirm title={photosLeft || (!deal && !draftFailed) ? 'לצאת בלי התמונות?' : 'לצאת בלי לשמור?'} confirm="יציאה בלי שמירה" cancel="המשך עריכה" onConfirm={onCancel} onCancel={() => setLeaving(false)}>
          {!deal && !photosLeft && !draftFailed ? 'מה שהוקלד נשמר כטיוטה, אבל התמונות לא.' : photosLeft ? 'העסקה שמורה. השינויים בתמונות שלא עודכנו, ופרטים ששונו מאז, לא יישמרו.' : 'הפרטים שהוזנו בטופס לא יישמרו.'}
        </Confirm>
      )}
    </main>
  );
}
