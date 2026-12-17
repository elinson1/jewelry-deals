import { useState, type ReactNode } from 'react';
import { DECIMALS, GOLD_COLORS, STONE_ORIGINS, TRASH_DAYS, stoneWeights, type CostPart, type Deal, type Lists } from '../shared/model.ts';
import { toDecimalText, totals, warnings } from '../shared/money.ts';
import { api, ApiError } from './api.ts';
import { prepareAnother, storedDraft } from './draft.ts';
import { caratText, formatDate, nameOf } from './format.ts';
import { Gallery } from './Gallery.tsx';
import { back, go, Link, PageTitle } from './router.tsx';
import { Amount, Confirm, CurrencySwitch, useCurrency } from './ui.tsx';

const PART_NAMES: Record<CostPart, string> = { goldCost: 'עלות הזהב', stonesCost: 'עלות האבנים', laborCost: 'עלות העבודה', extraCost: 'עלויות נוספות' };
const Fact = ({ name, wide, children }: { name: string; wide?: boolean; children: ReactNode }) => (
  <div className={wide ? 'wide' : undefined}><dt>{name}</dt><dd>{children}</dd></div>
);

interface DealPageProps {
  deal: Deal;
  lists: Lists;
  justSaved?: { isNew: boolean };
  onDeleted: () => void;
}
export function DealPage({ deal, lists, justSaved, onDeleted }: DealPageProps) {
  const [currency, setCurrency] = useCurrency();
  const [asking, setAsking] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = totals(deal, currency);
  const type = nameOf(lists, 'jewelry_type', deal.jewelryTypeId);

  function another() {
    prepareAnother(deal);
    go('/deals/new');
  }
  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api.deleteDeal(deal.id);
      onDeleted();
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return onDeleted(); // already deleted, for example from another device
      setBusy(false);
      setError(`העסקה לא נמחקה. ${(e as Error).message}`);
    }
  }

  const anotherButton = <button className="btn" onClick={() => (storedDraft() ? setReplacing(true) : another())}>תכשיט נוסף מאותה עסקה</button>;
  // The figures above are converted to the display currency, so an amount that was entered in the other one is also shown as it was entered.
  const entered = ([['המחיר ששולם', deal.price], ['העלות', deal.totalCost]] as const).filter(([, m]) => m && m.currency !== currency);

  return (
    <main className="app">
      <header className="top">
        <PageTitle>{`${type}, ${deal.customerName}`}</PageTitle>
        <Link className="btn" href="/" onGo={back}>חזרה לרשימה</Link>
        <button className="btn main" onClick={() => go(`/deals/${deal.id}/edit`)}>עריכה</button>
      </header>
      <div className="wrap">
        {justSaved && (
          <div className="note done" role="status">
            <span>{justSaved.isNew ? 'העסקה נשמרה.' : 'השינויים נשמרו.'}</span>
            {justSaved.isNew && anotherButton}
          </div>
        )}
        <section className="sec">
          <div className="bar">
            <p className="sub">{formatDate(deal.dealDate)}{deal.isPartOfLargerDeal && ', חלק מעסקה עם כמה תכשיטים'}</p>
            <CurrencySwitch value={currency} onChange={setCurrency} />
          </div>
          <dl className="figures">
            <div><dt>מחיר ששולם</dt><dd><Amount value={t.price} currency={currency} /></dd></div>
            <div><dt>עלות</dt><dd><Amount value={t.cost} currency={currency} /></dd></div>
            <div><dt>{t.profit < 0 ? 'הפסד' : 'רווח'}</dt><dd className={t.profit < 0 ? 'loss' : 'profit'}><Amount value={t.profit} currency={currency} /></dd></div>
          </dl>
          <p className="hint">
            לפני מע"מ. שער להמרה: <bdi dir="ltr">{toDecimalText(deal.usdRate, DECIMALS.rate)}</bdi>,{' '}
            {deal.usdRateDate ? `בנק ישראל, ${formatDate(deal.usdRateDate)}` : 'הוקלד ידנית'}
          </p>
          {entered.length > 0 && <p className="hint">כפי שהוזן: {entered.map(([name, m], i) => <span key={name}>{i > 0 && ', '}{name} <Amount value={m!.amount} currency={m!.currency} /></span>)}</p>}
          {warnings(deal, t.profit).map((w) => <p className="note" key={w}>{w}</p>)}
        </section>

        <section className="sec">
          <h2>תכשיט</h2>
          {deal.photos.length > 0 ? <Gallery photos={deal.photos} name={`${type}, ${deal.customerName}`} /> : <p className="sub" style={{ marginBottom: 14 }}>חסרה תמונה. אפשר להוסיף בעריכה.</p>}
          <dl className="facts">
            <Fact name="סוג">{type}</Fact>
            <Fact name="זהב">{GOLD_COLORS[deal.goldColor]}, {deal.goldKarat} קראט</Fact>
            <Fact name="משקל הזהב">{toDecimalText(deal.goldWeight, DECIMALS.gold)} גרם</Fact>
            <Fact name="תעודה">{deal.hasCertificate ? deal.certificateNumber || 'ניתנה' : 'לא ניתנה'}</Fact>
            {deal.description && <Fact name="תיאור" wide>{deal.description}</Fact>}
            {deal.notes && <Fact name="הערות" wide>{deal.notes}</Fact>}
          </dl>
        </section>

        {deal.stones.length > 0 && (
          <section className="sec">
            <h2>אבנים</h2>
            <table className="stones-table">
              <thead><tr><th>אבן</th><th>כמות</th><th>משקל לאבן</th><th>משקל כולל</th><th>צורה</th><th>צבע</th><th>ניקיון</th><th>ליטוש</th></tr></thead>
              <tbody>
                {deal.stones.map((s, i) => {
                  const w = stoneWeights(s);
                  // A group weighed together: the total is what was typed, one stone is an average.
                  const average = s.weightFor === 'group' && s.quantity > 1;
                  return (
                  <tr key={i}>
                    <td data-label="אבן">{nameOf(lists, 'stone_type', s.stoneTypeId)}, {STONE_ORIGINS[s.origin]}</td>
                    <td data-label="כמות">{s.quantity}</td>
                    <td data-label="משקל לאבן">{average && 'בערך '}{caratText(w.each)} קראט</td>
                    <td data-label="משקל כולל">{caratText(w.total)} קראט</td>
                    <td data-label="צורה">{nameOf(lists, 'shape', s.shapeId)}</td>
                    <td data-label="צבע">{s.color || '-'}</td>
                    <td data-label="ניקיון">{s.clarity || '-'}</td>
                    <td data-label="ליטוש">{s.cut || '-'}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        {deal.costMode === 'breakdown' && (
          <section className="sec">
            <h2>פירוט העלות, כפי שהוזן</h2>
            <dl className="facts">
              {(Object.keys(PART_NAMES) as CostPart[]).map((p) => deal[p] && (
                <Fact key={p} name={PART_NAMES[p]}>
                  <Amount value={deal[p].amount} currency={deal[p].currency} />
                  {p === 'extraCost' && deal.extraCostDetails && ` (${deal.extraCostDetails})`}
                </Fact>
              ))}
            </dl>
          </section>
        )}
        <div className="bar">
          {!justSaved?.isNew && anotherButton}
          <button className="btn danger" onClick={() => setAsking(true)}>מחיקת העסקה</button>
        </div>
      </div>
      {replacing && (
        <Confirm title="יש טיוטה שלא נשמרה" confirm="מחיקת הטיוטה והמשך" cancel="ביטול" onConfirm={another} onCancel={() => setReplacing(false)}>
          הוספת תכשיט נוסף תמחק את הטיוטה{storedDraft()?.form.customerName.trim() && ` של ${storedDraft()!.form.customerName.trim()}`}.
          כדי לשמור אותה קודם, אפשר לפתוח "עסקה חדשה" מהרשימה.
        </Confirm>
      )}
      {asking && (
        <Confirm title="למחוק את העסקה?" confirm={busy ? 'מוחק...' : 'מחיקה'} cancel="ביטול" busy={busy} onConfirm={() => void remove()} onCancel={() => { setAsking(false); setError(''); }}>
          <p>{type}, {deal.customerName}, {formatDate(deal.dealDate)}</p>
          <p className="hint">אפשר לשחזר אותה מההגדרות במשך {TRASH_DAYS} יום.</p>
          {error && <p className="err" role="alert">{error}</p>}
        </Confirm>
      )}
    </main>
  );
}
