import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MAX_LIST_NAME, type Currency } from '../shared/model.ts';
import { formatMoney } from '../shared/money.ts';

/** Opens a dialog with the focus on the given control, and returns the focus to where it was when the dialog closes. */
export function useDialog<T extends HTMLElement>() {
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<T>(null);
  useEffect(() => {
    const before = document.activeElement;
    dialog.current?.showModal();
    first.current?.focus(); // showModal() alone would choose the first button, which here is often the one that deletes
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  return { dialog, first };
}

interface ConfirmProps {
  title: string;
  confirm: string;
  cancel: string;
  /** An extra choice between the two, when there is one. */
  other?: { label: string; onClick: () => void };
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}
export function Confirm({ title, confirm, cancel, other, busy, onConfirm, onCancel, children }: ConfirmProps) {
  const { dialog, first } = useDialog<HTMLButtonElement>();
  return (
    <dialog ref={dialog} aria-labelledby="confirm-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="confirm-title">{title}</h2>
      <div>{children}</div>
      <div className="acts">
        <button className="btn danger solid" disabled={busy} onClick={onConfirm}>{confirm}</button>
        {other && <button className="btn" disabled={busy} onClick={other.onClick}>{other.label}</button>}
        <button ref={first} className="btn" onClick={onCancel}>{cancel}</button>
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
  const { dialog, first } = useDialog<HTMLInputElement>();
  const [name, setName] = useState(start);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
    <dialog ref={dialog} aria-labelledby="name-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <form onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
        <h2 id="name-title">{title}</h2>
        <label htmlFor="new-name">{label}</label>
        <input ref={first} id="new-name" autoComplete="off" maxLength={MAX_LIST_NAME} value={name} aria-invalid={!!error} onChange={(e) => setName(e.target.value)} />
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
  const [currency, setCurrency] = useState<Currency>(() => {
    try { return localStorage.getItem('currency') === 'USD' ? 'USD' : 'ILS'; } catch { return 'ILS'; } // the browser may block storage
  });
  return [currency, (c: Currency) => {
    setCurrency(c);
    try { localStorage.setItem('currency', c); } catch { /* works, but is not remembered */ }
  }] as const;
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
