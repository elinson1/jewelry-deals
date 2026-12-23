import { useState } from 'react';
import { Confirm } from './ui.tsx';

/** Shown only when the system runs in the background on this computer (start.cmd). In the cloud there is nothing to shut down. */
export const canStop = import.meta.env.VITE_SYSTEM_CONTROL === '1';

export function SystemSettings({ onStopped }: { onStopped: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function stop() {
    setBusy(true);
    setError('');
    const ok = await fetch('/system/stop', { method: 'POST', headers: { 'X-System': 'stop' } }).then((r) => r.ok, () => false);
    if (ok) return onStopped();
    setBusy(false);
    setError('המערכת לא כובתה. אפשר לנסות שוב, או ללחוץ פעמיים על stop.cmd בתיקיית המערכת.');
  }
  return (
    <section className="sec">
      <h2>המערכת</h2>
      <div className="system">
        <p className="sub" style={{ margin: 0 }}>המערכת עובדת ברקע גם כשהדפדפן סגור, עד שמכבים אותה או את המחשב.</p>
        <button className="btn" onClick={() => setAsking(true)}>כיבוי המערכת</button>
      </div>
      {asking && (
        <Confirm title="לכבות את המערכת?" confirm={busy ? 'מכבה...' : 'כיבוי'} cancel="ביטול" busy={busy} onConfirm={() => void stop()} onCancel={() => { setAsking(false); setError(''); }}>
          <p>כדי להפעיל אותה שוב, לוחצים פעמיים על start.cmd בתיקיית המערכת.</p>
          <p className="hint">עסקאות שמורות לא נפגעות, וגם טופס שלא נשמר נשאר כטיוטה.</p>
          {error && <p className="err" role="alert">{error}</p>}
        </Confirm>
      )}
    </section>
  );
}
