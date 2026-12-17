import { useState } from 'react';
import { LIST_KINDS, LIST_NAMES, normalizeName, type ListKind, type Lists, type ListValue } from '../shared/model.ts';
import { api } from './api.ts';
import { NameDialog } from './ui.tsx';

export function ListsSettings({ lists, onLists }: { lists: Lists; onLists: (lists: Lists) => void }) {
  const [editing, setEditing] = useState<{ kind: ListKind; value?: ListValue }>();
  const [error, setError] = useState('');
  async function toggle(kind: ListKind, v: ListValue) {
    setError('');
    try {
      onLists(await api.changeListValue(kind, v.id, { isHidden: !v.isHidden }));
    } catch (e) {
      setError(`השינוי לא נשמר. ${(e as Error).message}`);
    }
  }
  return (
    <section className="sec">
      <h2>רשימות לבחירה</h2>
      <p className="sub">תיקון שם חל גם על עסקאות קיימות. ערך מוסתר לא מוצע בעסקה חדשה, אבל נשאר בעסקאות שכבר נשמרו.</p>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="cols">
        {LIST_KINDS.map((kind) => (
          <div key={kind}>
            <h3>{LIST_NAMES[kind]}</h3>
            <ul className="values">
              {lists[kind].map((v) => (
                <li key={v.id}>
                  <span className={`n ${v.isHidden ? 'off' : ''}`}>{v.name}{v.isHidden && ' (מוסתר)'}</span>
                  {v.isSystem ? <span className="sub">קבוע</span> : (
                    <>
                      <button className="link" aria-label={`תיקון השם: ${v.name}`} onClick={() => setEditing({ kind, value: v })}>תיקון</button>
                      <button className="link" aria-label={`${v.isHidden ? 'החזרה' : 'הסתרה'}: ${v.name}`} onClick={() => void toggle(kind, v)}>{v.isHidden ? 'החזרה' : 'הסתרה'}</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <button className="link" onClick={() => setEditing({ kind })}>+ הוספת חדש</button>
          </div>
        ))}
      </div>
      {editing && (
        <NameDialog title={editing.value ? 'תיקון שם' : 'הוספה לרשימה'} label={LIST_NAMES[editing.kind]} name={editing.value?.name}
          hint={editing.value && 'השם החדש יופיע גם בעסקאות קיימות.'} onCancel={() => setEditing(undefined)}
          onSave={async (name) => {
            if (!editing.value && lists[editing.kind].some((v) => !v.isHidden && normalizeName(v.name) === normalizeName(name))) throw new Error('השם כבר קיים ברשימה');
            onLists(editing.value ? await api.changeListValue(editing.kind, editing.value.id, { name }) : (await api.addListValue(editing.kind, name)).lists);
            setEditing(undefined);
          }} />
      )}
    </section>
  );
}
