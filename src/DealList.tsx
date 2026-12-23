import { filterDeals, isFiltered, NO_FILTER, type Filter } from '../shared/filter.ts';
import { useState } from 'react';
import { backupDue, type Deal, type Lists } from '../shared/model.ts';
import { formatPercent, margin, totals } from '../shared/money.ts';
import { todayInIsrael } from '../shared/validate.ts';
import { download } from './download.ts';
import { formatDate, nameOf, stoneLines, summary } from './format.ts';
import { photoUrl } from './photos.ts';
import { Link, PageTitle } from './router.tsx';
import { TypeFilter } from './TypeFilter.tsx';
import { Amount, CurrencySwitch, Message, useCurrency } from './ui.tsx';

interface DealListProps {
  lastBackup: string | null | undefined;
  deals: Deal[];
  lists: Lists;
  filter: Filter;
  onFilter: (filter: Filter) => void;
}
export function DealList({ lastBackup, deals: all, lists, filter, onFilter }: DealListProps) {
  const [exportError, setExportError] = useState('');
  async function exportExcel() {
    setExportError('');
    try {
      const { dealsWorkbook } = await import('./excel.ts'); // loaded only when needed
      download(`עסקאות-${todayInIsrael()}.xlsx`, [dealsWorkbook(deals, lists)], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } catch (e) {
      console.error(e);
      setExportError('קובץ האקסל לא נוצר. אפשר לרענן את הדף ולנסות שוב.');
    }
  }
  const due = lastBackup === undefined ? null : backupDue(lastBackup, all);
  const filtered = isFiltered(filter);
  const deals = filterDeals(all, lists, filter);
  const change = (part: Partial<Filter>) => onFilter({ ...filter, ...part });
  const total = all.length === 1 ? 'עסקה אחת' : `${all.length} עסקאות`;
  const [currency, setCurrency] = useCurrency();
  const sum = deals.reduce((s, d) => { const t = totals(d, currency); return { price: s.price + t.price, cost: s.cost + t.cost }; }, { price: 0, cost: 0 });
  const profit = sum.price - sum.cost;
  return (
    <main className="app">
      <header className="top">
        <PageTitle>עסקאות</PageTitle>
        <Link className="btn" href="/settings">הגדרות</Link>
        <Link className="btn main new" href="/deals/new">עסקה חדשה</Link>
      </header>
      <div className="wrap">
        {all.length === 0 ? <Message>עוד לא הוזנו עסקאות. אפשר להתחיל בלחיצה על "עסקה חדשה".</Message> : (
          <>
            {due !== null && (
              <p className="note draft">
                {lastBackup ? `עברו ${due} ימים מהגיבוי האחרון.` : 'עוד לא נעשה גיבוי של העסקאות.'}{' '}
                <Link className="link small" href="/settings">מעבר לגיבוי</Link>
              </p>
            )}
            <search className="filter">
              <div>
                <label htmlFor="f-text">לקוח, מפנה, תיאור או הערות</label>
                <input id="f-text" type="search" autoComplete="off" value={filter.text} onChange={(e) => change({ text: e.target.value })} />
              </div>
              <div>
                <label htmlFor="f-type">סוג התכשיט</label>
                <TypeFilter types={lists.jewelry_type} deals={all} value={filter.types} onChange={(types) => change({ types })} />
              </div>
              <div>
                <label htmlFor="f-from">מתאריך</label>
                <input id="f-from" type="date" value={filter.from} onChange={(e) => change({ from: e.target.value })} />
              </div>
              <div>
                <label htmlFor="f-to">עד תאריך</label>
                <input id="f-to" type="date" value={filter.to} onChange={(e) => change({ to: e.target.value })} />
              </div>
            </search>
            {filter.from && filter.to && filter.from > filter.to && <p className="note" role="alert" style={{ margin: '0 0 12px' }}>תאריך ההתחלה מאוחר מתאריך הסיום.</p>}
            <div className="bar">
              <p className="sub" role="status">
                {filtered ? `${deals.length} מתוך ${total}` : total}
                {filtered && <> <button className="link small" onClick={() => onFilter(NO_FILTER)}>ניקוי</button></>}
              </p>
              <div className="tools">
                <button className="btn" disabled={!deals.length} onClick={() => void exportExcel()}>ייצוא לאקסל</button>
                <CurrencySwitch value={currency} onChange={setCurrency} />
              </div>
            </div>
            {deals.length > 0 && (
              <dl className="sums" aria-label={filtered ? 'סיכום העסקאות שנמצאו' : 'סיכום כל העסקאות'}>
                <div><dt>סה"כ מחיר</dt><dd><Amount value={sum.price} currency={currency} /></dd></div>
                <div><dt>סה"כ עלות</dt><dd><Amount value={sum.cost} currency={currency} /></dd></div>
                <div className={profit < 0 ? 'loss' : 'profit'}><dt>{profit < 0 ? 'סה"כ הפסד' : 'סה"כ רווח'}</dt><dd><Amount value={profit} currency={currency} /> <bdi dir="ltr" className="pct">({formatPercent(margin({ price: sum.price, profit }))})</bdi></dd></div>
              </dl>
            )}
            {exportError && <p className="err" role="alert" style={{ marginBottom: 10 }}>{exportError}</p>}
            {deals.length === 0 ? <Message>לא נמצאו עסקאות שמתאימות לחיפוש.</Message> : <div className="list">
              <div className="row head" aria-hidden="true">
                <span>תמונה</span><span>תכשיט</span><span>לקוח</span><span>תאריך</span><span>מחיר</span><span>עלות</span><span>רווח</span>
              </div>
              {deals.map((d) => {
                const t = totals(d, currency);
                const loss = t.profit < 0;
                return (
                  <Link className="row" key={d.id} href={`/deals/${d.id}`}>
                    <div className="pic">{d.photos[0] ? <img className="ph" src={photoUrl(d.photos[0], true)} alt="" loading="lazy" /> : <div className="ph none">חסרה תמונה</div>}</div>
                    <div className="c1">
                      <div className="type">{nameOf(lists, 'jewelry_type', d.jewelryTypeId)}</div>
                      <div className="sub">{summary(d)}</div>
                      {stoneLines(d, lists).map((line) => <div className="sub" key={line}>{line}</div>)}
                    </div>
                    <div className="c2">{d.customerName}</div>
                    <div className="d num">{formatDate(d.dealDate)}</div>
                    <div className="m"><span className="k">מחיר</span><Amount value={t.price} currency={currency} /></div>
                    <div className="m"><span className="k">עלות</span><Amount value={t.cost} currency={currency} /></div>
                    <div className={`m ${loss ? 'loss' : 'profit'}`}><span className="k">{loss ? 'הפסד' : 'רווח'}</span><Amount value={t.profit} currency={currency} /><span dir="ltr" className="pct">{formatPercent(margin(t))}</span></div>
                  </Link>
                );
              })}
            </div>}
          </>
        )}
      </div>
      <div className="fab"><Link className="btn main" href="/deals/new">עסקה חדשה</Link></div>
    </main>
  );
}
