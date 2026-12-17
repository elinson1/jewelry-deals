import { useEffect, useRef, useState } from 'react';
import { MAX_PHOTOS } from '../shared/model.ts';
import { photoUrl, preparePhoto, type ReadyPhoto } from './photos.ts';

/** A photo in the form: already on the server, or (with `ready`) waiting to be uploaded when the deal is saved. */
export interface FormPhoto {
  id: string;
  ready?: ReadyPhoto;
  preview?: string;
}
type Change = (change: (photos: FormPhoto[]) => FormPhoto[]) => void;

export function PhotoPicker({ photos, onChange, onBusy }: { photos: FormPhoto[]; onChange: Change; onBusy: (busy: boolean) => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const left = MAX_PHOTOS - photos.length;
  const previews = useRef<string[]>([]);
  const list = useRef<HTMLUListElement>(null);
  /** Moves the photo to the front. Focus follows it, since its button goes away there. */
  function makeMain(id: string) {
    onChange((all) => [...all.filter((x) => x.id === id), ...all.filter((x) => x.id !== id)]);
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>('li:first-child .del')?.focus());
  }
  useEffect(() => () => previews.current.forEach((p) => URL.revokeObjectURL(p)), []);

  async function add(input: HTMLInputElement) {
    const chosen = [...(input.files ?? [])];
    input.value = ''; // so the same file can be chosen again
    if (!chosen.length) return;
    setBusy(true);
    onBusy(true);
    const failed: string[] = [];
    for (const file of chosen.slice(0, left)) {
      try {
        const ready = await preparePhoto(file);
        const preview = URL.createObjectURL(ready.thumb);
        previews.current.push(preview);
        onChange((all) => [...all, { id: crypto.randomUUID(), ready, preview }]);
      } catch {
        failed.push(file.name);
      }
    }
    setError([
      failed.length && `לא הצלחנו לפתוח: ${failed.join(', ')}. אפשר לשמור את התמונה כ-JPG ולנסות שוב, או להעלות אותה מהטלפון.`,
      chosen.length > left && `אפשר לשמור עד ${MAX_PHOTOS} תמונות לתכשיט. ${chosen.length - left} לא נוספו.`,
    ].filter(Boolean).join(' '));
    setBusy(false);
    onBusy(false);
  }

  return (
    <div className="s12" role="group" aria-label="תמונות">
      <div className="label">תמונות</div>
      {photos.length > 0 && (
        <ul className="photos" ref={list}>
          {photos.map((p, i) => (
            <li key={p.id}>
              <img src={p.preview ?? photoUrl(p.id, true)} alt={`תמונה ${i + 1}`} />
              {i === 0 && <span className="tag">ראשית</span>}
              <div className="acts">
                {i > 0 && <button type="button" className="link" aria-label={`הפיכת תמונה ${i + 1} לראשית`} onClick={() => makeMain(p.id)}>לראשית</button>}
                <button type="button" className="link del" aria-label={`הסרת תמונה ${i + 1}`} onClick={() => { setError(''); onChange((all) => all.filter((x) => x.id !== p.id)); }}>הסרה</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {left > 0 && (
        <div className="pickers">
          <button type="button" className="btn touch" disabled={busy} onClick={() => camera.current?.click()}>צילום</button>
          <button type="button" className="btn" disabled={busy} onClick={() => files.current?.click()}>{busy ? 'מכין תמונות...' : 'בחירת תמונות'}</button>
        </div>
      )}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void add(e.target)} />
      <input ref={files} id="photo-files" type="file" accept="image/*" multiple hidden onChange={(e) => void add(e.target)} />
      {error && <p className="err" role="alert">{error}</p>}
      <p className="hint">{photos.length ? `${photos.length} מתוך ${MAX_PHOTOS}. התמונה הראשית מוצגת ברשימה${photos.length > 1 ? ', ואפשר לבחור אחרת בלחיצה על "לראשית"' : ''}.` : `עד ${MAX_PHOTOS} תמונות. הראשונה תוצג ברשימה.`}</p>
    </div>
  );
}
