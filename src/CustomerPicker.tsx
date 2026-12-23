import { useRef, useState, type InputHTMLAttributes, type Ref } from 'react';
import { normalizeName, type Customer } from '../shared/model.ts';
import { cardOf, sameName, type Person } from './customers.ts';

interface PickerProps {
  /** The id and the accessibility attributes of the field. */
  field: InputHTMLAttributes<HTMLInputElement> & { id: string };
  customers: Customer[];
  value: Person;
  onChange: (p: Person) => void;
  /** False in a search: only existing customers are offered. */
  allowNew?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}
const SHOWN = 50;

/** A text field with the matching customers under it. Typing a name that has no card offers to make one. */
export function CustomerPicker({ field, customers, value, onChange, allowNew = true, inputRef }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const words = value.id ? [] : normalizeName(value.name).split(' ').filter(Boolean);
  const found = customers.filter((c) => { const name = normalizeName(c.name); return words.every((w) => name.includes(w)); });
  const typed = value.name.trim();
  const options: { key: string; label: string; note: string; person: Person }[] = found.slice(0, SHOWN).map((c) => ({ key: c.id, label: c.name, note: c.phone, person: { id: c.id, name: c.name } }));
  if (allowNew && typed) {
    options.push(sameName(customers, typed).length
      ? { key: 'other', label: `לקוח אחר עם אותו שם: ${typed}`, note: '', person: { id: crypto.randomUUID(), name: typed, isNew: true } }
      : { key: 'new', label: `לקוח חדש: ${typed}`, note: '', person: { id: '', name: typed } });
  }
  const shown = open && options.length > 0;
  const listId = `${field.id}-list`;
  const close = () => { setOpen(false); setActive(-1); };
  const choose = (p: Person) => { onChange(p); close(); };
  const move = (to: number) => {
    setOpen(true);
    setActive(to);
    requestAnimationFrame(() => list.current?.children[to]?.scrollIntoView({ block: 'nearest' }));
  };
  return (
    <div className="multi">
      <input
        {...field} ref={inputRef} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={shown} aria-controls={listId}
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        value={value.name}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(e) => { onChange({ id: '', name: e.target.value }); setOpen(true); setActive(-1); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && options.length) { e.preventDefault(); move((active + 1) % options.length); }
          else if (e.key === 'ArrowUp' && options.length) { e.preventDefault(); move((active <= 0 ? options.length : active) - 1); }
          else if (e.key === 'Enter' && shown && active >= 0) { e.preventDefault(); choose(options[active]!.person); }
          else if (e.key === 'Escape' && shown) { e.preventDefault(); e.stopPropagation(); close(); }
        }}
      />
      {shown && (
        <div ref={list} id={listId} className="panel people" role="listbox" aria-label="לקוחות">
          {options.map((o, i) => (
            // The press must not take the focus from the field, or the list would close before the click.
            <div key={o.key} id={`${listId}-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o.person)}>
              <span>{o.label}</span>{o.note && <bdi dir="ltr" className="sub">{o.note}</bdi>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Says what saving will do with the name in the field. */
export function personNote(customers: Customer[], p: Person): string {
  if (!p.name.trim()) return '';
  const card = cardOf(customers, p);
  if (card) return `לקוח קיים${card.phone ? `, ${card.phone}` : ''}`;
  if (!p.id && sameName(customers, p.name).length > 1) return 'יש כמה לקוחות בשם הזה. צריך לבחור מהרשימה.';
  return p.id && !p.isNew ? '' : 'לקוח חדש. הכרטיס ייווצר בשמירה.';
}
