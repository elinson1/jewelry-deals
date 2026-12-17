import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MAX_LIST_NAME, type Currency } from '../shared/model.ts';
import { formatMoney } from '../shared/money.ts';

interface ConfirmProps {
  title: string;
  confirm: string;
  cancel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}
export function Confirm({ title, confirm, cancel, busy, onConfirm, onCancel, children }: ConfirmProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby="confirm-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="confirm-title">{title}</h2>
      <div>{children}</div>
      <div className="acts">
        <button className="btn danger solid" disabled={busy} onClick={onConfirm}>{confirm}</button>
        <button className="btn" autoFocus onClick={onCancel}>{cancel}</button>
      </div>
    </dialog>
  );
}

interface NameDialogProps {
  title: string;
  label: string;
  name?: string;
  hint?: string;
  /** Throws an error with a message for the user when the name was not saved. */
  onSave: (name: string) => Promise<void>;
  onCancel: () => void;
}
export function NameDialog({ title, label, name: start = '', hint, onSave, onCancel }: NameDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(start);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  async function save() {
    if (!name.trim()) return setError('צריך לכתוב שם');
    setBusy(true);
    setError('');
    try {
      await onSave(name);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <dialog ref={ref} aria-labelledby="name-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <form onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
        <h2 id="name-title">{title}</h2>
        <label htmlFor="new-name">{label}</label>
        <input id="new-name" autoFocus autoComplete="off" maxLength={MAX_LIST_NAME} value={name} aria-invalid={!!error} onChange={(e) => setName(e.target.value)} />
        {error && <p className="err" role="alert">{error}</p>}
        {hint && <p className="hint">{hint}</p>}
        <div className="acts">
          <button className="btn main" disabled={busy}>{busy ? 'שומר...' : 'שמירה'}</button>
          <button type="button" className="btn" onClick={onCancel}>ביטול</button>
        </div>
      </form>
    </dialog>
  );
}

export const Amount = ({ value, currency }: { value: number; currency: Currency }) => <bdi dir="ltr">{formatMoney(value, currency)}</bdi>;

/** The chosen display currency is remembered on this device. */
export function useCurrency() {
  const [currency, setCurrency] = useState<Currency>(() => (localStorage.getItem('currency') === 'USD' ? 'USD' : 'ILS'));
  return [currency, (c: Currency) => { localStorage.setItem('currency', c); setCurrency(c); }] as const;
}
export function CurrencySwitch({ value, onChange }: { value: Currency; onChange: (c: Currency) => void }) {
  return (
    <div className="seg" role="group" aria-label="מטבע תצוגה">
      <button aria-pressed={value === 'ILS'} aria-label="שקלים" onClick={() => onChange('ILS')}>₪</button>
      <button aria-pressed={value === 'USD'} aria-label="דולרים" onClick={() => onChange('USD')}>$</button>
    </div>
  );
}

export function Message({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="empty">
      <p>{children}</p>
      {action && <button className="btn" onClick={onAction}>{action}</button>}
    </div>
  );
}
