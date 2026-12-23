import { useState } from 'react';
import { normalizeName, type Customer, type Deal, type Lists } from '../shared/model.ts';
import { todayInIsrael } from '../shared/validate.ts';
import { dealCount, missingPhone, referredBy } from './customers.ts';
import { download } from './download.ts';
import { formatDate } from './format.ts';
import { back, go, Link, PageTitle } from './router.tsx';
import { Message } from './ui.tsx';

/** `onlyMissing` shows the customers that the reminder on the home screen counts. */
export function CustomerList({ customers, deals, lists, onlyMissing }: { customers: Customer[]; deals: Deal[]; lists: Lists; onlyMissing: boolean }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const missing = missingPhone(customers, deals);
  const words = normalizeName(text).split(' ').filter(Boolean);
  const shown = (onlyMissing ? missing : customers).filter((c) => {
    const all = normalizeName([c.name, c.phone, c.phone.replace(/\D/g, ''), c.email].join(' '));
    return words.every((w) => all.includes(w));
  });
  const dealsOf = Map.groupBy(deals, (d) => d.customerId); // newest first, as in the list
  async function exportExcel() {
    setError('');
    try {
      const { customersWorkbook } = await import('./excel.ts');
      download(`לקוחות-${todayInIsrael()}.xlsx`, [customersWorkbook(shown, customers, deals, lists)], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } catch (e) {
      console.error(e);
      setError('קובץ האקסל לא נוצר. אפשר לרענן את הדף ולנסות שוב.');
    }
  }
  return (
    <main className="app">
      <header className="top">
        <PageTitle>לקוחות</PageTitle>
        <Link className="btn" href="/" onGo={back}>חזרה לרשימה</Link>
        <Link className="btn main" href="/customers/new">לקוח חדש</Link>
      </header>
      <div className="wrap">
        <search className="find">
          <label htmlFor="c-text">שם, טלפון או מייל</label>
          <input id="c-text" type="search" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        </search>
        <div className="bar">
          <div className="seg" role="group" aria-label="אילו לקוחות להציג">
            <button aria-pressed={!onlyMissing} onClick={() => go('/customers', { replace: true })}>כולם ({customers.length})</button>
            <button aria-pressed={onlyMissing} onClick={() => go('/customers/missing', { replace: true })}>חסר טלפון ({missing.length})</button>
          </div>
          <button className="btn" disabled={!shown.length} onClick={() => void exportExcel()}>ייצוא לאקסל</button>
        </div>
        {error && <p className="err" role="alert">{error}</p>}
        {!shown.length ? <Message>{words.length ? 'לא נמצאו לקוחות שמתאימים לחיפוש.' : onlyMissing ? 'לכל הלקוחות יש טלפון.' : 'עוד אין לקוחות. לקוח נוצר גם כששומרים עסקה עם שם חדש.'}</Message> : (
          <div className="list">
            {shown.map((c) => {
              const own = dealsOf.get(c.id) ?? [];
              return (
                <Link className="person" key={c.id} href={`/customers/${c.id}`}>
                  <b>{c.name}</b>
                  <span>{c.phone ? <bdi dir="ltr">{c.phone}</bdi> : <span className={missing.includes(c) ? 'lack' : 'sub'}>{missing.includes(c) ? 'חסר טלפון' : 'בלי טלפון'}</span>}</span>
                  <span className="sub">{own.length ? `${dealCount(own.length)}, האחרונה ב-${formatDate(own[0]!.dealDate)}` : referredBy(customers, c.id).length || deals.some((d) => d.referrerId === c.id) ? 'מפנה, בלי עסקאות' : 'בלי עסקאות'}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
