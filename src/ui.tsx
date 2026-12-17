import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Currency } from '../shared/model.ts';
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
