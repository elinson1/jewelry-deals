import { useCallback, useEffect, useState } from 'react';
import { filterDeals, NO_FILTER } from '../shared/filter.ts';
import type { Customer, Deal, Lists } from '../shared/model.ts';
import { api, ApiError } from './api.ts';
import { CustomerForm } from './CustomerForm.tsx';
import { CustomerList } from './CustomerList.tsx';
import { CustomerPage } from './CustomerPage.tsx';
import { DealForm } from './DealForm.tsx';
import { DealList } from './DealList.tsx';
import { DealPage } from './DealPage.tsx';
import { Settings } from './Settings.tsx';
import { back, go, usePath } from './router.tsx';
import { Message } from './ui.tsx';

export function App() {
  const path = usePath();
  const [lists, setLists] = useState<Lists>();
  const [deals, setDeals] = useState<Deal[]>();
  const [customers, setCustomers] = useState<Customer[]>();
  /** The page that the data was last read for. A card or its form waits for it, so it never starts from old details. */
  const [readFor, setReadFor] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState(NO_FILTER); // kept here so it survives opening a deal and coming back
  const [lastBackup, setLastBackup] = useState<string | null>(); // undefined: not known, so no reminder
  /** Shown on the deal page right after saving. */
  const [justSaved, setJustSaved] = useState<{ id: string; isNew: boolean }>();
  const [formNumber, setFormNumber] = useState(0);
  const load = useCallback(async () => {
    try {
      const at = location.pathname;
      const [l, d, c] = await Promise.all([api.lists(), api.deals(), api.customers()]);
      setLists(l);
      setDeals(d);
      setCustomers(c);
      setFilter((f) => (f.customerId && !c.some((x) => x.id === f.customerId) ? { ...f, customerId: '' } : f)); // merged or deleted meanwhile
      setReadFor(at);
      setError('');
      void api.lastBackup().then((r) => setLastBackup(r.at), () => {});
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  // Refreshed on every visit to the list, so a deal added from the phone appears on the computer.
  useEffect(() => {
    if (path === '/' || path.startsWith('/customers') || !lists) void load();
    if (path === '/') setJustSaved(undefined);
  }, [path]);

  const [, section, id, action] = path.split('/');
  const keep = (deal: Deal) => setDeals((all) => all && [deal, ...all.filter((d) => d.id !== deal.id)].sort((a, b) => b.dealDate.localeCompare(a.dealDate) || b.createdAt.localeCompare(a.createdAt)));
  function saved(deal: Deal, isNew: boolean) {
    keep(deal);
    void api.customers().then(setCustomers, () => {}); // the deal may have made a new card
    setJustSaved({ id: deal.id, isNew });
    if (!isNew) return back(`/deals/${deal.id}`);
    if (lists && !filterDeals([deal], lists, filter).length) setFilter(NO_FILTER); // a new deal must not be hidden by an old search
    go(`/deals/${deal.id}`, { replace: true });
  }
  /** A value that was added on another device after this page was opened. */
  function refreshLists(deal: Deal) {
    const known = lists && lists.jewelry_type.some((v) => v.id === deal.jewelryTypeId)
      && deal.stones.every((s) => lists.stone_type.some((v) => v.id === s.stoneTypeId) && lists.shape.some((v) => v.id === s.shapeId));
    if (!known) api.lists().then(setLists, () => {});
  }

  if (!lists || !deals || !customers) return error ? <Message action="ניסיון נוסף" onAction={() => void load()}>{error}</Message> : <Message>טוען...</Message>;
  if (path === '/') {
    return <>{error && <p className="note" role="alert" style={{ margin: 0, borderRadius: 0 }}>הרשימה לא עודכנה. {error}</p>}<DealList lastBackup={lastBackup} deals={deals} customers={customers} lists={lists} filter={filter} onFilter={setFilter} /></>;
  }
  if (path === '/settings') return <Settings lastBackup={lastBackup} onBackup={setLastBackup} lists={lists} onLists={setLists} />;
  if (section === 'customers' && !action && (!id || id === 'missing')) return <CustomerList customers={customers} deals={deals} lists={lists} onlyMissing={id === 'missing'} />;
  if (section === 'customers' && id === 'new' && !action) {
    return <CustomerForm customers={customers} lists={lists} onLists={setLists} onCancel={() => back('/customers')} onSaved={async (x) => { await load(); go(`/customers/${x}`, { replace: true }); }} />;
  }
  if (section === 'customers' && id && (!action || action === 'edit')) {
    const customer = customers.find((c) => c.id === id);
    if (readFor !== path && (action || !customer)) return error ? <Message action="ניסיון נוסף" onAction={() => void load()}>{error}</Message> : <Message>טוען...</Message>;
    if (!customer) return <Message action="חזרה ללקוחות" onAction={() => go('/customers')}>הלקוח לא נמצא. ייתכן שהכרטיס נמחק או אוחד עם אחר.</Message>;
    return action
      ? <CustomerForm key={path} customer={customer} customers={customers} lists={lists} onLists={setLists} onCancel={() => back(`/customers/${id}`)} onSaved={async () => { await load(); back(`/customers/${id}`); }} />
      : <CustomerPage key={path} customer={customer} customers={customers} deals={deals} lists={lists} onChange={load} />;
  }
  if (section === 'deals' && id === 'new' && !action) return <DealForm customers={customers} key={formNumber} onRestart={() => { setFormNumber((n) => n + 1); scrollTo(0, 0); }} lists={lists} onLists={setLists} onSaved={(d) => saved(d, true)} onCancel={() => back('/')} />;
  if (section === 'deals' && id && (!action || action === 'edit')) {
    return (
      <OneDeal key={path} id={id} onLoaded={refreshLists}>
        {(deal) => action
          ? <DealForm deal={deal} customers={customers} lists={lists} onLists={setLists} onSaved={(d) => saved(d, false)} onCancel={() => back(`/deals/${id}`)} />
          : <DealPage deal={deal} customers={customers} lists={lists} justSaved={justSaved?.id === id ? justSaved : undefined} onDeleted={() => { setDeals((all) => all?.filter((d) => d.id !== id)); back('/'); }} />}
      </OneDeal>
    );
  }
  return <Message action="חזרה לרשימה" onAction={() => go('/')}>העמוד לא נמצא.</Message>;
}

/** Always reads the latest version from the server, so an edit never starts from old details. */
function OneDeal({ id, onLoaded, children }: { id: string; onLoaded: (deal: Deal) => void; children: (deal: Deal) => React.ReactNode }) {
  const [deal, setDeal] = useState<Deal>();
  const [error, setError] = useState<ApiError>();
  const load = () => { setError(undefined); api.deal(id).then((d) => { onLoaded(d); setDeal(d); }, setError); };
  useEffect(load, [id]);
  if (deal) return children(deal);
  if (!error) return <Message>טוען...</Message>;
  return error.status === 404
    ? <Message action="חזרה לרשימה" onAction={() => go('/')}>{error.message}</Message>
    : <Message action="ניסיון נוסף" onAction={load}>{error.message}</Message>;
}
