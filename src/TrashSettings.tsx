import { useEffect, useState } from 'react';
import { TRASH_DAYS, type DeletedDeal, type Lists } from '../shared/model.ts';
import { todayInIsrael } from '../shared/validate.ts';
import { api, ApiError } from './api.ts';
import { formatDate, nameOf } from './format.ts';

const daysLeft = (d: DeletedDeal) => Math.max(1, Math.ceil(TRASH_DAYS - (Date.now() - Date.parse(d.deletedAt)) / 86_400_000));

export function TrashSettings({ lists }: { lists: Lists }) {
  const [deals, setDeals] = useState<DeletedDeal[]>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [restored, setRestored] = useState('');
  const load = () => api.trash().then(setDeals, (e: Error) => setError(e.message));
  useEffect(() => { void load(); }, []);

  async function restore(d: DeletedDeal, name: string) {
    setBusy(d.id);
    setError('');
    setRestored('');
    try {
      await api.restoreDeal(d.id);
      setRestored(`העסקה "${name}" חזרה לרשימה.`);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 0
        ? 'לא התקבלה תשובה מהשרת. אם העסקה כבר לא מופיעה כאן, היא חזרה לרשימה.'
        : `העסקה לא שוחזרה. ${(e as Error).message}`);
    }
    await load();
    setBusy('');
  }

  return (
    <section className="sec">
      <h2>פח מחזור</h2>
      <p className="sub">עסקה שנמחקה נשמרת כאן {TRASH_DAYS} יום, ואז נמחקת לצמיתות עם התמונות שלה.</p>
      {restored && <p className="hint" role="status">{restored}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {deals && !deals.length && <p style={{ marginTop: 10 }}>פח המחזור ריק.</p>}
      <ul className="values">
        {deals?.map((d) => {
          const name = `${nameOf(lists, 'jewelry_type', d.jewelryTypeId)}, ${d.customerName}`;
          const left = daysLeft(d);
          return (
            <li key={d.id}>
              <div className="n" style={{ padding: '8px 0' }}>
                <div>{name}</div>
                <div className="sub">עסקה מ-{formatDate(d.dealDate)}. נמחקה ב-{formatDate(todayInIsrael(new Date(d.deletedAt)))}, {left === 1 ? 'נשאר יום אחד' : `נשארו ${left} ימים`}</div>
              </div>
              <button className="link" disabled={!!busy} aria-label={`שחזור: ${name}`} onClick={() => void restore(d, name)}>{busy === d.id ? 'משחזר...' : 'שחזור'}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
