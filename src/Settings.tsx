import type { Lists } from '../shared/model.ts';
import { ListsSettings } from './ListsSettings.tsx';
import { Link } from './router.tsx';

export function Settings({ lists, onLists }: { lists: Lists; onLists: (lists: Lists) => void }) {
  return (
    <main className="app settings">
      <header className="top">
        <h1>הגדרות</h1>
        <Link className="btn" href="/">חזרה לרשימה</Link>
      </header>
      <div className="wrap">
        <ListsSettings lists={lists} onLists={onLists} />
      </div>
    </main>
  );
}
