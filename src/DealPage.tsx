import { useState, type ReactNode } from 'react';
import { DECIMALS, GOLD_COLORS, STONE_ORIGINS, TRASH_DAYS, stoneWeights, type Customer, type Deal, type Lists, type Money } from '../shared/model.ts';
import { costParts, formatPercent, margin, toDecimalText, totals, warnings } from '../shared/money.ts';
import { api, ApiError } from './api.ts';
import { prepareAnother } from './draft.ts';
import { caratText, formatDate, nameOf } from './format.ts';
import { Gallery } from './Gallery.tsx';
import { back, go, Link, PageTitle } from './router.tsx';
import { Amount, Confirm, CurrencySwitch, useCurrency } from './ui.tsx';

const Fact = ({ name, wide, children }: { name: string; wide?: boolean; children: ReactNode }) => (
  <div className={wide ? 'wide' : undefined}><dt>{name}</dt><dd>{children}</dd></div>
);

interface DealPageProps {
  deal: Deal;
  customers: Customer[];
  lists: Lists;
  justSaved?: { isNew: boolean };
  onDeleted: () => void;
}
export function DealPage({ deal, customers, lists, justSaved, onDeleted }: DealPageProps) {
  const [currency, setCurrency] = useCurrency();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = totals(deal, currency);
  const type = nameOf(lists, 'jewelry_type', deal.jewelryTypeId);

  function another() {
    prepareAnother(deal, customers.find((c) => c.id === deal.customerId), customers);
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

  const anotherButton = <button className="btn" onClick={another}>תכשיט נוסף מאותה עסקה</button>;
  const parts = costParts(deal, currency);
  const certificateText = (c: { hasCertificate: boolean; certificateTypeId: string; certificateNumber: string }) =>
    c.hasCertificate ? [nameOf(lists, 'certificate_type', c.certificateTypeId), c.certificateNumber].filter(Boolean).join(' ') || 'יש' : 'אין';
  /** As entered, and when it was per gram or per carat, also what it came to. */
  const entered = (m: Money, per: string | false, total: number) => (
    <><Amount value={m.amount} currency={m.currency} />{per && <> {per}, סה"כ <Amount value={total} currency={currency} /></>}</>
  );
  // The figures above are converted to the display currency, so an amount that was entered in the other one is also shown as it was entered.
  const enteredIn = ([['המחיר ששולם', deal.price], ['העלות', deal.totalCost]] as const).filter(([, m]) => m && m.currency !== currency);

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
            <p className="sub"><Link className="link small" href={`/customers/${deal.customerId}`}>{deal.customerName}</Link>, {formatDate(deal.dealDate)}{deal.isPartOfLargerDeal && ', חלק מעסקה עם כמה תכשיטים'}</p>
            <CurrencySwitch value={currency} onChange={setCurrency} />
          </div>
          <dl className="figures">
            <div><dt>מחיר ששולם</dt><dd><Amount value={t.price} currency={currency} /></dd></div>
            <div><dt>עלות</dt><dd><Amount value={t.cost} currency={currency} /></dd></div>
            <div><dt>{t.profit < 0 ? 'הפסד' : 'רווח'}</dt><dd className={t.profit < 0 ? 'loss' : 'profit'}><Amount value={t.profit} currency={currency} /></dd></div>
            <div><dt>שיעור רווח</dt><dd className={t.profit < 0 ? 'loss' : 'profit'}><bdi dir="ltr">{formatPercent(margin(t))}</bdi></dd></div>
          </dl>
          <p className="hint">
            לפני מע"מ. שער להמרה: <bdi dir="ltr">{toDecimalText(deal.usdRate, DECIMALS.rate)}</bdi>,{' '}
            {deal.usdRateDate ? `בנק ישראל, ${formatDate(deal.usdRateDate)}` : 'הוקלד ידנית'}
          </p>
          {enteredIn.length > 0 && <p className="hint">כפי שהוזן: {enteredIn.map(([name, m], i) => <span key={name}>{i > 0 && ', '}{name} <Amount value={m!.amount} currency={m!.currency} /></span>)}</p>}
          {warnings(deal, t.profit).map((w) => <p className="note" key={w}>{w}</p>)}
        </section>

        <section className="sec">
          <h2>תכשיט</h2>
          {deal.photos.length > 0 ? <Gallery photos={deal.photos} name={`${type}, ${deal.customerName}`} /> : <p className="sub" style={{ marginBottom: 14 }}>חסרה תמונה. אפשר להוסיף בעריכה.</p>}
          <dl className="facts">
            <Fact name="סוג">{type}</Fact>
            <Fact name="זהב">{GOLD_COLORS[deal.goldColor]}, {deal.goldKarat} קראט</Fact>
            <Fact name="משקל הזהב">{toDecimalText(deal.goldWeight, DECIMALS.gold)} גרם</Fact>
            <Fact name="תעודה">{deal.hasCertificate ? certificateText(deal).replace(/^יש$/, 'ניתנה') : 'לא ניתנה'}</Fact>
            {deal.description && <Fact name="תיאור" wide>{deal.description}</Fact>}
            {deal.notes && <Fact name="הערות" wide>{deal.notes}</Fact>}
          </dl>
        </section>

        {deal.stones.length > 0 && (
          <section className="sec">
            <h2>אבנים</h2>
            <table className="stones-table">
              <thead><tr><th>אבן</th><th>כמות</th><th>משקל לאבן</th><th>משקל כולל</th><th>צורה</th><th>צבע</th><th>ניקיון</th><th>ליטוש</th><th>תעודה</th></tr></thead>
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
                    <td data-label="תעודה">{certificateText(s)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        {(deal.costMode === 'breakdown' || deal.referralCost || deal.referralPercent !== null || deal.referrerName) && (
          <section className="sec">
            <h2>פירוט העלות, כפי שהוזן</h2>
            <dl className="facts">
              {deal.costMode === 'breakdown' && deal.goldCost && <Fact name="עלות הזהב">{entered(deal.goldCost, deal.goldCostBasis === 'per_gram' && 'לגרם', parts.gold)}</Fact>}
              {deal.costMode === 'breakdown' && deal.stones.map((s, i) => s.cost && (
                <Fact key={i} name={`עלות ${nameOf(lists, 'stone_type', s.stoneTypeId)}${s.quantity > 1 ? ` (${s.quantity})` : ''}`}>
                  {entered(s.cost, s.costBasis === 'per_carat' && 'לקראט', parts.stoneGroups[i]!)}
                </Fact>
              ))}
              {deal.costMode === 'breakdown' && deal.stones.some((s) => s.cost) && <Fact name="סה&quot;כ עלות האבנים"><Amount value={parts.stones} currency={currency} /></Fact>}
              {deal.costMode === 'breakdown' && deal.extraCost && (
                <Fact name="עלויות נוספות"><Amount value={deal.extraCost.amount} currency={deal.extraCost.currency} />{deal.extraCostDetails && ` (${deal.extraCostDetails})`}</Fact>
              )}
              {(deal.referralCost || deal.referralPercent !== null || deal.referrerName) && (
                <Fact name={`למי שהביא את הלקוח${deal.referrerName ? `: ${deal.referrerName}` : ''}`}>
                  {deal.referralBasis === 'percent' && deal.referralPercent !== null
                    ? <><bdi dir="ltr">{toDecimalText(deal.referralPercent, DECIMALS.percent)}%</bdi> מהמחיר, <Amount value={parts.referral} currency={currency} /></>
                    : deal.referralCost ? <Amount value={deal.referralCost.amount} currency={deal.referralCost.currency} /> : 'לא הוזנה עלות'}
                </Fact>
              )}
            </dl>
          </section>
        )}
        <div className="bar">
          {!justSaved?.isNew && anotherButton}
          <button className="btn danger" onClick={() => setAsking(true)}>מחיקת העסקה</button>
        </div>
      </div>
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
