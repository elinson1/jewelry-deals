import { useEffect, useState } from 'react';
import type { Lists } from '../shared/model.ts';
import { api } from './api.ts';
import { DealForm } from './DealForm.tsx';

export function App() {
  const [lists, setLists] = useState<Lists>();
  useEffect(() => { void api.lists().then(setLists); }, []);
  return lists ? <DealForm lists={lists} onSaved={(d) => { document.title = `saved ${d.id}`; }} onCancel={() => {}} /> : null;
}
