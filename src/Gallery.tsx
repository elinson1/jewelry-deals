import { useState } from 'react';
import { photoUrl } from './photos.ts';
import { useDialog } from './ui.tsx';

export function Gallery({ photos, name }: { photos: string[]; name: string }) {
  const [open, setOpen] = useState<number>();
  return (
    <>
      <div className="gallery">
        {photos.map((id, i) => (
          <button key={id} onClick={() => setOpen(i)} aria-label={`הגדלת תמונה ${i + 1} מתוך ${photos.length}`}><img src={photoUrl(id, true)} alt="" /></button>
        ))}
      </div>
      {open !== undefined && <Large photos={photos} name={name} at={open} onMove={setOpen} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function Large({ photos, name, at, onMove, onClose }: { photos: string[]; name: string; at: number; onMove: (i: number) => void; onClose: () => void }) {
  const { dialog, first } = useDialog<HTMLButtonElement>();
  const move = (step: number) => onMove((at + step + photos.length) % photos.length);
  return (
    <dialog ref={dialog} className="large" aria-label={`תמונות: ${name}`} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === dialog.current) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft') move(1); if (e.key === 'ArrowRight') move(-1); }}>
      <img key={photos[at]} src={photoUrl(photos[at]!)} alt={`${name}, תמונה ${at + 1} מתוך ${photos.length}`} />
      <div className="acts">
        {photos.length > 1 && <button className="btn" onClick={() => move(-1)}>הקודמת</button>}
        {photos.length > 1 && <span className="num">{at + 1} מתוך {photos.length}</span>}
        {photos.length > 1 && <button className="btn" onClick={() => move(1)}>הבאה</button>}
        <button ref={first} className="btn" onClick={onClose}>סגירה</button>
      </div>
    </dialog>
  );
}
