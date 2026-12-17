import type { Deal, Lists } from '../shared/model.ts';
import { totals } from '../shared/money.ts';
import { formatDate, nameOf, summary } from './format.ts';
import { photoUrl } from './photos.ts';
import { Link } from './router.tsx';
import { Amount, CurrencySwitch, Message, useCurrency } from './ui.tsx';

export function DealList({ deals, lists }: { deals: Deal[]; lists: Lists }) {
  const [currency, setCurrency] = useCurrency();
  return (
    <main className="app">
      <header className="top">
        <h1>עסקאות</h1>
        <Link className="btn" href="/settings">הגדרות</Link>
        <Link className="btn main new" href="/deals/new">עסקה חדשה</Link>
      </header>
      <div className="wrap">
        {deals.length === 0 ? <Message>עוד לא הוזנו עסקאות. אפשר להתחיל בלחיצה על "עסקה חדשה".</Message> : (
          <>
            <div className="bar">
              <p className="sub">{deals.length === 1 ? 'עסקה אחת' : `${deals.length} עסקאות`}</p>
              <CurrencySwitch value={currency} onChange={setCurrency} />
            </div>
            <div className="list">
              <div className="row head" aria-hidden="true">
                <span>תמונה</span><span>תכשיט</span><span>לקוח</span><span>תאריך</span><span>מחיר</span><span>עלות</span><span>רווח</span>
              </div>
              {deals.map((d) => {
                const t = totals(d, currency);
                const loss = t.profit < 0;
                return (
                  <Link className="row" key={d.id} href={`/deals/${d.id}`}>
                    <div className="pic">{d.photos[0] ? <img className="ph" src={photoUrl(d.photos[0], true)} alt="" loading="lazy" /> : <div className="ph none">חסרה תמונה</div>}</div>
                    <div className="c1"><div className="type">{nameOf(lists, 'jewelry_type', d.jewelryTypeId)}</div><div className="sub">{summary(d, lists)}</div></div>
                    <div className="c2">{d.customerName}</div>
                    <div className="d num">{formatDate(d.dealDate)}</div>
                    <div className="m"><span className="k">מחיר</span><Amount value={t.price} currency={currency} /></div>
                    <div className="m"><span className="k">עלות</span><Amount value={t.cost} currency={currency} /></div>
                    <div className={`m ${loss ? 'loss' : 'profit'}`}><span className="k">{loss ? 'הפסד' : 'רווח'}</span><Amount value={t.profit} currency={currency} /></div>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>
      <div className="fab"><Link className="btn main" href="/deals/new">עסקה חדשה</Link></div>
    </main>
  );
}
