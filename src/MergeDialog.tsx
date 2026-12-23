import { useState } from 'react';
import type { Customer, CustomerInput, Deal, Lists } from '../shared/model.ts';
import { api } from './api.ts';
import { byIds, cardOf, NOBODY, referredBy } from './customers.ts';
import { CustomerPicker } from './CustomerPicker.tsx';
import { nameOf } from './format.ts';
import { useDialog } from './ui.tsx';

const FIELDS = { phone: 'טלפון', email: 'מייל', address: 'כתובת', sourceId: 'איך הגיע' } as const;
type Key = keyof typeof FIELDS;
interface MergeDialogProps {
  customer: Customer;
  customers: Customer[];
  deals: Deal[];
  lists: Lists;
  onMerged: (id: string) => Promise<void>;
  onCancel: () => void;
}
/** Two cards of the same person become one. There is no undo, so everything that will happen is shown first. */
export function MergeDialog({ customer, customers, deals, lists, onMerged, onCancel }: MergeDialogProps) {
  const { dialog, first } = useDialog<HTMLInputElement>();
  const [person, setPerson] = useState(NOBODY);
  const [swapped, setSwapped] = useState(false);
  /** For a detail that differs between the cards: true takes the one from the card that is removed. */
  const [fromOther, setFromOther] = useState<Partial<Record<Key, boolean>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rest = customers.filter((c) => c.id !== customer.id);
  const found = cardOf(rest, person);
  const [keep, other] = swapped && found ? [found, customer] : [customer, found];

  const show = (key: Key, c: Customer) => (key === 'sourceId' ? nameOf(lists, 'customer_source', c.sourceId) : c[key]);
  const differs = (key: Key) => !!other && !!keep[key] && !!other[key] && keep[key] !== other[key];
  const count = (c: Customer) => deals.filter((d) => d.customerId === c.id).length;
  const names = (list: Customer[]) => list.map((c) => c.name).join(', ') || '-';
  async function merge() {
    if (!other) return;
    const take = (key: Key) => (differs(key) ? (fromOther[key] ? other : keep)[key] : keep[key] || other[key]);
    const details: CustomerInput = { name: keep.name, phone: take('phone'), email: take('email'), address: take('address'), sourceId: take('sourceId'), detailsWaived: keep.detailsWaived || other.detailsWaived };
    setBusy(true);
    setError('');
    try {
      await api.mergeCustomers(keep.id, { other: other.id, details, bases: { keep: keep.updatedAt, other: other.updatedAt } });
      await onMerged(keep.id);
    } catch (e) {
      setBusy(false);
      setError(`הכרטיסים לא אוחדו. ${(e as Error).message}`);
    }
  }
  return (
    <dialog ref={dialog} className="wide" aria-labelledby="merge-title" onCancel={(e) => { e.preventDefault(); if (!busy) onCancel(); }}>
      <h2 id="merge-title">איחוד עם כרטיס אחר</h2>
      <label htmlFor="merge-with">הכרטיס הכפול של {customer.name}</label>
      <CustomerPicker inputRef={first} field={{ id: 'merge-with' }} customers={rest} value={person} allowNew={false} onChange={(p) => { setPerson(p); setFromOther({}); setError(''); }} />
      {other && (
        <>
          <table className="merge">
            <thead><tr><th /><th>נשאר</th><th>יימחק</th></tr></thead>
            <tbody>
              <tr><th>שם</th><td><b>{keep.name}</b></td><td>{other.name}</td></tr>
              {(Object.keys(FIELDS) as Key[]).map((key) => (
                <tr key={key}>
                  <th>{FIELDS[key]}</th>
                  {[keep, other].map((c, i) => (
                    <td key={c.id}>
                      {differs(key)
                        ? <label className="chk"><input type="radio" name={`merge-${key}`} checked={!!fromOther[key] === (i === 1)} onChange={() => setFromOther((f) => ({ ...f, [key]: i === 1 }))} /><bdi>{show(key, c)}</bdi></label>
                        : <bdi>{show(key, c) || '-'}</bdi>}
                    </td>
                  ))}
                </tr>
              ))}
              <tr><th>עסקאות</th><td>{count(keep)}</td><td>{count(other)}</td></tr>
              <tr><th>מי הפנה</th>{[keep, other].map((c) => <td key={c.id}>{names(byIds(customers, c.referrerIds))}</td>)}</tr>
              <tr><th>את מי הפנה</th>{[keep, other].map((c) => <td key={c.id}>{names(referredBy(customers, c.id))}</td>)}</tr>
            </tbody>
          </table>
          <button type="button" className="link" disabled={busy} onClick={() => { setSwapped(!swapped); setFromOther({}); }}>להשאיר את {other.name} במקום</button>
          <p className="note">כל העסקאות וההפניות יעברו לכרטיס "{keep.name}", והכרטיס "{other.name}" יימחק. אי אפשר לבטל איחוד.</p>
        </>
      )}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="acts">
        <button className="btn danger solid" disabled={!other || busy} onClick={() => void merge()}>{busy ? 'מאחד...' : 'איחוד'}</button>
        <button className="btn" disabled={busy} onClick={onCancel}>ביטול</button>
      </div>
    </dialog>
  );
}
