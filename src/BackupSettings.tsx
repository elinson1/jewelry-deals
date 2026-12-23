import { useState } from 'react';
import { BACKUP_DAYS } from '../shared/model.ts';
import { todayInIsrael } from '../shared/validate.ts';
import { api } from './api.ts';
import { buildBackup } from './backup.ts';
import { download } from './download.ts';
import { formatDate } from './format.ts';

export interface BackupProps {
  /** Null when there was no backup yet, undefined when it is not known. */
  lastBackup: string | null | undefined;
  onBackup: (at: string) => void;
}
export function BackupSettings({ lastBackup: last, onBackup }: BackupProps) {
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  async function backup() {
    setError('');
    setResult('');
    setProgress('מכין את הגיבוי...');
    try {
      const data = await api.backup();
      const total = data.tables.photos.length;
      const { parts, missing } = await buildBackup(data, (done) => setProgress(`אוסף תמונות: ${done} מתוך ${total}`));
      download(`גיבוי-תכשיטים-${todayInIsrael()}.zip`, parts, 'application/zip');
      setResult(`קובץ הגיבוי ירד למכשיר. כדאי להעתיק אותו למקום נוסף, למשל Google Drive או iCloud.${missing ? ` שים לב: ${missing} תמונות לא נמצאו בשרת ואינן בגיבוי.` : ''}`);
      await api.markBackup().then((r) => onBackup(r.at), () => setError('הקובץ ירד, אבל תאריך הגיבוי לא עודכן. התזכורת עלולה להופיע שוב.'));
    } catch (e) {
      setError(`הגיבוי לא הושלם. ${(e as Error).message}`);
    }
    setProgress('');
  }

  return (
    <section className="sec">
      <h2>גיבוי</h2>
      <p>קובץ אחד עם כל העסקאות, הלקוחות והתמונות. כדאי להוריד פעם בחודש; אחרי {BACKUP_DAYS} יום תופיע תזכורת ברשימת העסקאות.</p>
      <p className="sub">הקובץ כולל גם טלפונים, מיילים וכתובות של לקוחות, והוא לא מוצפן. כדאי לשמור אותו במקום שרק לך יש גישה אליו.</p>
      {last !== undefined && <p className="sub" style={{ margin: '4px 0 14px' }}>{last ? `הגיבוי האחרון: ${formatDate(todayInIsrael(new Date(last)))}` : 'עוד לא נעשה גיבוי.'}</p>}
      <button className="btn" disabled={!!progress} onClick={() => void backup()}>{progress || 'הורדת גיבוי מלא'}</button>
      {result && <p className="hint" role="status">{result}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </section>
  );
}
