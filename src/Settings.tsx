import { useState } from 'react';
import type { Lists } from '../shared/model.ts';
import { BackupSettings, type BackupProps } from './BackupSettings.tsx';
import { ListsSettings } from './ListsSettings.tsx';
import { back, Link, PageTitle } from './router.tsx';
import { canStop, SystemSettings } from './SystemSettings.tsx';
import { TrashSettings } from './TrashSettings.tsx';
import { Message } from './ui.tsx';

export function Settings({ lists, onLists, ...backup }: BackupProps & { lists: Lists; onLists: (lists: Lists) => void }) {
  const [stopped, setStopped] = useState(false);
  if (stopped) return <Message>המערכת כובתה. כדי להפעיל אותה שוב, לוחצים פעמיים על start.cmd בתיקיית המערכת. אפשר לסגור את הדף.</Message>;
  return (
    <main className="app settings">
      <header className="top">
        <PageTitle>הגדרות</PageTitle>
        <Link className="btn" href="/" onGo={back}>חזרה לרשימה</Link>
      </header>
      <div className="wrap">
        <BackupSettings {...backup} />
        <TrashSettings lists={lists} />
        <ListsSettings lists={lists} onLists={onLists} />
        {canStop && <SystemSettings onStopped={() => setStopped(true)} />}
      </div>
    </main>
  );
}
