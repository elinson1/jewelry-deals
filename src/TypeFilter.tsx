import { useEffect, useRef, useState } from 'react';
import type { Deal, ListValue } from '../shared/model.ts';

interface TypeFilterProps {
  types: ListValue[];
  deals: Deal[];
  value: string[];
  onChange: (ids: string[]) => void;
}

/** A drop-down list of jewelry types with a check box for each, so several can be chosen. Matches by type, not by name. */
export function TypeFilter({ types, deals, value, onChange }: TypeFilterProps) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const count = new Map<string, number>();
  for (const d of deals) count.set(d.jewelryTypeId, (count.get(d.jewelryTypeId) ?? 0) + 1);
  // Hidden types stay in the list while deals still use them, so old deals can be found.
  const shown = types.filter((t) => !t.isHidden || count.has(t.id) || value.includes(t.id));
  const chosen = shown.filter((t) => value.includes(t.id));
  const text = !chosen.length ? 'כל הסוגים' : chosen.length <= 2 ? chosen.map((t) => t.name).join(', ') : `${chosen.length} סוגים`;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id));
  return (
    <div
      ref={box}
      className="multi"
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); button.current?.focus(); } }}
      onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button ref={button} id="f-type" type="button" className="pick" aria-expanded={open} aria-controls="f-types" onClick={() => setOpen(!open)}>
        <span>{text}</span>
      </button>
      {open && (
        <div id="f-types" className="panel" role="group" aria-label="סוגי תכשיט">
          {shown.map((t) => (
            <label className="chk" key={t.id}>
              <input type="checkbox" checked={value.includes(t.id)} onChange={(e) => toggle(t.id, e.target.checked)} />
              <span>{t.name}{t.isHidden && ' (מוסתר)'}</span>
              <span className="sub num">{count.get(t.id) ?? 0}</span>
            </label>
          ))}
          <div className="end">
            <button type="button" className="link small" disabled={!value.length} onClick={() => onChange([])}>כל הסוגים</button>
            <button type="button" className="btn" onClick={() => { setOpen(false); button.current?.focus(); }}>סגירה</button>
          </div>
        </div>
      )}
    </div>
  );
}
