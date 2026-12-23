import { useState } from 'react';
import type { Customer, Deal, Lists } from '../shared/model.ts';
import { costParts, formatPercent, margin, totals } from '../shared/money.ts';
import { api, ApiError } from './api.ts';
import { byIds, cardOf, dealCount, missingPhone, newIds, NOBODY, referredBy, type Person } from './customers.ts';
import { CustomerPicker, personNote } from './CustomerPicker.tsx';
import { formatDate, nameOf } from './format.ts';
import { MergeDialog } from './MergeDialog.tsx';
import { ReferralDialog } from './ReferralDialog.tsx';
import { back, go, Link, PageTitle } from './router.tsx';
import { Amount, Confirm, CurrencySwitch, useCurrency, useDialog } from './ui.tsx';

interface CustomerPageProps {
  customer: Customer;
  customers: Customer[];
  deals: Deal[];
  lists: Lists;
  /** Reads everything again after a change. */
  onChange: () => Promise<void>;
}
/** Which side of the referral is being added: who brought this customer, or whom this customer brought. */
type Side = 'referrer' | 'referred';

export function CustomerPage({ customer: c, customers, deals, lists, onChange }: CustomerPageProps) {
  const [currency, setCurrency] = useCurrency();
  const [adding, setAdding] = useState<Side>();
  const [question, setQuestion] = useState<{ side: Side; person: Person }>();
  const [open, setOpen] = useState<'merge' | 'delete'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Back to the short list when the card was opened from it, to fill in one customer after another. */
  const listPath = (history.state as { from?: string } | null)?.from === '/customers/missing' ? '/customers/missing' : '/customers';
  const own = deals.filter((d) => d.customerId === c.id);
  const paid = deals.filter((d) => d.referrerId === c.id);
  const referrers = byIds(customers, c.referrerIds), referred = referredBy(customers, c.id);
  const sum = own.reduce((s, d) => { const t = totals(d, currency); return { price: s.price + t.price, profit: s.profit + t.profit }; }, { price: 0, profit: 0 });

  async function refer(side: Side, person: Person, choice?: 'add' | 'replace') {
    const me = { id: c.id, name: c.name }, them = { id: person.id, name: person.name };
    try {
      await api.addReferral({ customer: side === 'referrer' ? me : them, referrer: side === 'referrer' ? them : me, others: newIds(person), choice });
    } catch (e) {
      if (!(e instanceof ApiError && e.needsChoice)) throw e;
      setAdding(undefined);
      return setQuestion({ side, person });
    }
    setAdding(undefined);
    setQuestion(undefined);
    await onChange();
  }
  async function run(what: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try { await what(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  const people = (side: Side, title: string, list: Customer[], add: string) => (
    <div>
      <h3 className="sub-h" style={{ marginTop: 0 }}>{title}</h3>
      <ul className="values">
        {list.map((x) => (
          <li key={x.id}>
            <span className="n"><Link className="link" href={`/customers/${x.id}`}>{x.name}</Link></span>
            <button className="link del" disabled={busy} aria-label={`הסרת ההפניה: ${x.name}`} onClick={() => void run(async () => { await (side === 'referrer' ? api.deleteReferral(c.id, x.id) : api.deleteReferral(x.id, c.id)); await onChange(); })}>הסרה</button>
          </li>
        ))}
        {!list.length && <li><span className="sub">לא רשום אף אחד</span></li>}
      </ul>
      <button className="link" onClick={() => setAdding(side)}>{add}</button>
    </div>
  );
  /** The question is always about the customer who was brought, whichever card it was asked from. */
  const target = question && (question.side === 'referrer' ? c : cardOf(customers, question.person));
  return (
    <main className="app">
      <header className="top">
        <PageTitle>{c.name}</PageTitle>
        <Link className="btn" href={listPath} onGo={back}>חזרה ללקוחות</Link>
        <button className="btn main" onClick={() => go(`/customers/${c.id}/edit`)}>עריכה</button>
      </header>
      <div className="wrap">
        {error && <p className="err" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
        <section className="sec">
          <h2>פרטים</h2>
          {missingPhone([c], deals).length > 0 && <p className="note" style={{ margin: '0 0 14px' }}>חסר טלפון. אפשר להשלים בעריכה, או לסמן שם "להשאיר בלי פרטים".</p>}
          <dl className="facts">
            <div><dt>טלפון</dt><dd>{c.phone ? <a className="link" href={`tel:${c.phone.replace(/[^\d+*]/g, '')}`}><bdi dir="ltr">{c.phone}</bdi></a> : '-'}</dd></div>
            <div><dt>מייל</dt><dd>{c.email ? <a className="link mail" href={`mailto:${encodeURIComponent(c.email).replace('%40', '@')}`}>{c.email}</a> : '-'}</dd></div>
            <div><dt>כתובת</dt><dd>{c.address || '-'}</dd></div>
            <div><dt>איך הגיע</dt><dd>{nameOf(lists, 'customer_source', c.sourceId) || '-'}</dd></div>
          </dl>
        </section>
        <section className="sec">
          <h2>הפניות</h2>
          <div className="two">
            {people('referrer', 'מי הפנה', referrers, '+ הוספת מפנה')}
            {people('referred', 'את מי הפנה', referred, '+ הוספת מי שהופנה')}
          </div>
          {paid.length > 0 && (
            <>
              <h3 className="sub-h">רשום כמפנה בעסקאות</h3>
              <ul className="values">
                {paid.map((d) => (
                  <li key={d.id}>
                    <span className="n"><Link className="link" href={`/deals/${d.id}`}>{nameOf(lists, 'jewelry_type', d.jewelryTypeId)}, {d.customerName}</Link> <span className="sub">{formatDate(d.dealDate)}</span></span>
                    <span>{d.referralCost || d.referralPercent !== null ? <Amount value={costParts(d, currency).referral} currency={currency} /> : <span className="sub">לא הוזנה עלות</span>}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="sec">
          <div className="bar"><h2 style={{ margin: 0 }}>{own.length ? dealCount(own.length) : 'עסקאות'}</h2><CurrencySwitch value={currency} onChange={setCurrency} /></div>
          {own.length ? (
            <>
              <dl className="figures" style={{ marginBottom: 14 }}>
                <div><dt>סה"כ מחיר</dt><dd><Amount value={sum.price} currency={currency} /></dd></div>
                <div><dt>{sum.profit < 0 ? 'סה"כ הפסד' : 'סה"כ רווח'}</dt><dd className={sum.profit < 0 ? 'loss' : 'profit'}><Amount value={sum.profit} currency={currency} /></dd></div>
                <div><dt>שיעור רווח</dt><dd className={sum.profit < 0 ? 'loss' : 'profit'}><bdi dir="ltr">{formatPercent(margin(sum))}</bdi></dd></div>
              </dl>
              <ul className="values">
                {own.map((d) => (
                  <li key={d.id}>
                    <span className="n"><Link className="link" href={`/deals/${d.id}`}>{nameOf(lists, 'jewelry_type', d.jewelryTypeId)}</Link> <span className="sub">{formatDate(d.dealDate)}</span></span>
                    <Amount value={totals(d, currency).price} currency={currency} />
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="sub">עוד אין עסקאות ללקוח הזה.</p>}
        </section>
        <div className="bar">
          <button className="btn" disabled={customers.length < 2} onClick={() => setOpen('merge')}>איחוד עם כרטיס אחר</button>
          {!own.length && !paid.length && !referred.length && <button className="btn danger" onClick={() => setOpen('delete')}>מחיקת הלקוח</button>}
        </div>
      </div>
      {adding && <PersonDialog title={adding === 'referrer' ? `מי הפנה את ${c.name}?` : `את מי ${c.name} הפנה?`} customers={customers.filter((x) => x.id !== c.id && !(adding === 'referrer' ? referrers : referred).includes(x))} onSave={(p) => refer(adding, p)} onCancel={() => setAdding(undefined)} />}
      {question && target && (
        <ReferralDialog customer={target.name} current={byIds(customers, target.referrerIds).map((x) => x.name)} added={question.side === 'referrer' ? question.person.name : c.name}
          onAnswer={(a) => { const q = question; setQuestion(undefined); void run(() => refer(q.side, q.person, a === 'replace' ? 'replace' : 'add')); }} onCancel={() => setQuestion(undefined)} />
      )}
      {open === 'merge' && <MergeDialog customer={c} customers={customers} deals={deals} lists={lists} onCancel={() => setOpen(undefined)}
        onMerged={async (id) => { await onChange(); setOpen(undefined); if (id !== c.id) go(`/customers/${id}`, { replace: true }); }} />}
      {open === 'delete' && (
        <Confirm title="למחוק את הלקוח?" confirm={busy ? 'מוחק...' : 'מחיקה'} cancel="ביטול" busy={busy} onCancel={() => { setOpen(undefined); setError(''); }}
          onConfirm={() => void run(async () => { await api.deleteCustomer(c.id); back('/customers'); })}>
          <p>הכרטיס של {c.name} יימחק, ואי אפשר לשחזר אותו.</p>
          {error && <p className="err" role="alert">{error}</p>}
        </Confirm>
      )}
    </main>
  );
}

function PersonDialog({ title, customers, onSave, onCancel }: { title: string; customers: Customer[]; onSave: (p: Person) => Promise<void>; onCancel: () => void }) {
  const { dialog, first } = useDialog<HTMLInputElement>();
  const [person, setPerson] = useState(NOBODY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!person.name.trim()) return setError('צריך לבחור לקוח או לכתוב שם');
    setBusy(true);
    setError('');
    try { await onSave(person); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <dialog ref={dialog} className="wide" aria-labelledby="person-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="person-title">{title}</h2>
      <label htmlFor="person">שם</label>
      <CustomerPicker inputRef={first} field={{ id: 'person', 'aria-invalid': !!error }} customers={customers} value={person} onChange={(p) => { setPerson(p); setError(''); }} />
      <p className="hint">{personNote(customers, person)}</p>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="acts">
        <button className="btn main" disabled={busy} onClick={() => void save()}>{busy ? 'שומר...' : 'שמירה'}</button>
        <button className="btn" onClick={onCancel}>ביטול</button>
      </div>
    </dialog>
  );
}
