import { createRoot } from 'react-dom/client';

const res = await fetch('/api/health').then((r) => r.json());
createRoot(document.getElementById('root')!).render(<h1>ניהול עסקאות: השרת {res.ok ? 'עונה' : 'לא עונה'}</h1>);
