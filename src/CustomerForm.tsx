import { useEffect, useRef, useState } from 'react';
import { LIST_NAMES, type Customer, type CustomerInput, type FieldErrors, type Lists } from '../shared/model.ts';
import { cleanCustomer, validateCustomer } from '../shared/validate.ts';
import { api, ApiError } from './api.ts';
import { sameName } from './customers.ts';
import { PageTitle, setLeaveGuard } from './router.tsx';
import { Confirm, NameDialog } from './ui.tsx';

interface CustomerFormProps {
  customer?: Customer;
  customers: Customer[];
  lists: Lists;
  onLists: (lists: Lists) => void;
  onSaved: (id: string) => Promise<void>;
  onCancel: () => void;
}
const EMPTY: CustomerInput = { name: '', phone: '', email: '', address: '', sourceId: '', detailsWaived: false };

export function CustomerForm({ customer, customers, lists, onLists, onSaved, onCancel }: CustomerFormProps) {
  const [id] = useState(() => customer?.id ?? crypto.randomUUID());
  const [form, setForm] = useState<CustomerInput>(() => (customer ? cleanCustomer(customer) : EMPTY));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState<'leave' | 'name' | 'add'>();
  const [conflict, setConflict] = useState<Customer>();
  const base = useRef(customer?.updatedAt);

  /** Set when leaving was decided, so nothing asks again on the way out. */
  const left = useRef(false);
  const atRisk = !left.current && (dirty || busy);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (atRisk) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    setLeaveGuard(atRisk ? () => { if (!busy) setAsking('leave'); } : undefined);
    return () => { removeEventListener('beforeunload', warn); setLeaveGuard(); };
  });
  useEffect(() => { document.querySelector<HTMLElement>('[aria-invalid=true]')?.focus(); }, [errors]);

  const set = (change: Partial<CustomerInput>) => {
    setForm((f) => ({ ...f, ...change }));
    setDirty(true);
    const [key] = Object.keys(change);
    if (key && errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
  };
  async function save(sameNameIsFine = false) {
    setAsking(undefined);
    setConflict(undefined);
    setFailure('');
    const found = validateCustomer(form);
    if (Object.keys(found).length) return setErrors(found);
    const input = cleanCustomer(form);
    if (!sameNameIsFine && input.name !== customer?.name && sameName(customers, input.name).some((c) => c.id !== id)) return setAsking('name');
    setBusy(true);
    try {
      await api.saveCustomer(id, input, base.current);
      left.current = true;
      setLeaveGuard();
      await onSaved(id);
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else if (e instanceof ApiError && e.current) setConflict(e.current as unknown as Customer);
      else setFailure(`הכרטיס לא נשמר. ${(e as Error).message}`);
    }
  }
  const text = (key: 'name' | 'phone' | 'email' | 'address', label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="s6">
      <label htmlFor={key}>{label}{key === 'name' && <> <span className="req" aria-hidden="true">*</span></>}</label>
      <input id={key} autoComplete="off" value={form[key]} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `${key}-err` : undefined} onChange={(e) => set({ [key]: e.target.value })} {...more} />
      {errors[key] && <p className="err" id={`${key}-err`}>{errors[key]}</p>}
    </div>
  );
  return (
    <main className="app">
      <header className="top">
        <PageTitle>{customer ? 'עריכת לקוח' : 'לקוח חדש'}</PageTitle>
        <button className="btn" disabled={busy} onClick={() => (dirty ? setAsking('leave') : onCancel())}>ביטול</button>
      </header>
      <form className="wrap" inert={busy} noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <section className="sec">
          <div className="g">
            {text('name', 'שם', { 'aria-required': true })}
            {text('phone', 'טלפון', { type: 'tel', className: 'n' })}
            {text('email', 'מייל', { type: 'email', className: 'n' })}
            {text('address', 'כתובת')}
            <div className="s6">
              <label htmlFor="sourceId">איך הלקוח הגיע</label>
              <select id="sourceId" value={form.sourceId} aria-invalid={!!errors.sourceId} onChange={(e) => (e.target.value === '+' ? setAsking('add') : set({ sourceId: e.target.value }))}>
                <option value="" />
                {lists.customer_source.filter((v) => !v.isHidden || v.id === form.sourceId).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                <option value="+">+ הוספת חדש</option>
              </select>
              {errors.sourceId && <p className="err">{errors.sourceId}</p>}
              <p className="hint">את מי שהפנה רושמים בכרטיס, אחרי השמירה.</p>
            </div>
            <label className="chk s6" style={{ alignSelf: 'center' }}>
              <input type="checkbox" checked={form.detailsWaived} onChange={(e) => set({ detailsWaived: e.target.checked })} />
              להשאיר בלי פרטים, ולא להזכיר
            </label>
          </div>
        </section>
        {failure && <p className="err" role="alert" style={{ marginBottom: 12 }}>{failure}</p>}
        <button className="btn main" disabled={busy}>{busy ? 'שומר...' : 'שמירה'}</button>
      </form>
      {asking === 'leave' && <Confirm title="לצאת בלי לשמור?" confirm="יציאה בלי שמירה" cancel="המשך עריכה" onConfirm={() => { left.current = true; setLeaveGuard(); onCancel(); }} onCancel={() => setAsking(undefined)}>הפרטים שהוזנו לא יישמרו.</Confirm>}
      {asking === 'name' && <Confirm title="כבר יש לקוח בשם הזה" confirm="שמירה כלקוח נפרד" cancel="חזרה לטופס" onConfirm={() => void save(true)} onCancel={() => setAsking(undefined)}>אם זה אותו אדם, עדיף לפתוח את הכרטיס הקיים, או לאחד את שני הכרטיסים.</Confirm>}
      {asking === 'add' && (
        <NameDialog title="הוספה לרשימה" label={LIST_NAMES.customer_source} onCancel={() => setAsking(undefined)} onSave={async (name) => {
          const added = await api.addListValue('customer_source', name);
          onLists(added.lists);
          set({ sourceId: added.id });
          setAsking(undefined);
        }} />
      )}
      {conflict && (
        <Confirm title="הכרטיס השתנה במקום אחר" confirm="שמירת הגרסה שלי" cancel="חזרה לטופס" onConfirm={() => { base.current = conflict.updatedAt; void save(true); }} onCancel={() => setConflict(undefined)}>
          במערכת שמורים עכשיו: {[conflict.name, conflict.phone, conflict.email, conflict.address].filter(Boolean).join(', ')}. שמירת הגרסה שלך תחליף אותם.
        </Confirm>
      )}
    </main>
  );
}
