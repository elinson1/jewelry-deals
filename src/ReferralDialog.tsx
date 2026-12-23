import { useDialog } from './ui.tsx';

export type ReferralAnswer = 'add' | 'replace' | 'keep';
interface ReferralDialogProps {
  customer: string;
  current: string[];
  added: string;
  /** In a deal, the card may also stay as it is. */
  canKeep?: boolean;
  onAnswer: (a: ReferralAnswer) => void;
  onCancel: () => void;
}
/** A customer usually has one referrer, so a second one is never added without asking. */
export function ReferralDialog({ customer, current, added, canKeep, onAnswer, onCancel }: ReferralDialogProps) {
  const { dialog, first } = useDialog<HTMLButtonElement>();
  return (
    <dialog ref={dialog} aria-labelledby="referral-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="referral-title">להוסיף עוד מפנה?</h2>
      <p>אצל {customer} כבר רשום מי שהפנה: {current.join(', ')}. להוסיף גם את {added}?</p>
      <p className="hint">"החלפה" תשאיר בכרטיס רק את {added}.</p>
      <div className="acts">
        <button className="btn main" onClick={() => onAnswer('add')}>הוספה</button>
        <button className="btn" onClick={() => onAnswer('replace')}>החלפה</button>
        {canKeep && <button className="btn" onClick={() => onAnswer('keep')}>שמירה בלי לשנות את הכרטיס</button>}
        <button ref={first} className="btn" onClick={onCancel}>ביטול</button>
      </div>
    </dialog>
  );
}
