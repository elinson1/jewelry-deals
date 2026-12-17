import { useEffect, useRef, type ReactNode } from 'react';

interface ConfirmProps {
  title: string;
  confirm: string;
  cancel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}
export function Confirm({ title, confirm, cancel, busy, onConfirm, onCancel, children }: ConfirmProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby="confirm-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="confirm-title">{title}</h2>
      <div>{children}</div>
      <div className="acts">
        <button className="btn danger solid" disabled={busy} onClick={onConfirm}>{confirm}</button>
        <button className="btn" autoFocus onClick={onCancel}>{cancel}</button>
      </div>
    </dialog>
  );
}
