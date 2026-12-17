import type { Lists } from '../shared/model.ts';
import { BackupSettings, type BackupProps } from './BackupSettings.tsx';
import { ListsSettings } from './ListsSettings.tsx';
import { Link } from './router.tsx';
import { TrashSettings } from './TrashSettings.tsx';

export function Settings({ lists, onLists, ...backup }: BackupProps & { lists: Lists; onLists: (lists: Lists) => void }) {
  return (
    <main className="app settings">
      <header className="top">
        <h1>הגדרות</h1>
        <Link className="btn" href="/">חזרה לרשימה</Link>
      </header>
      <div className="wrap">
        <BackupSettings {...backup} />
        <TrashSettings lists={lists} />
        <ListsSettings lists={lists} onLists={onLists} />
      </div>
    </main>
  );
}
