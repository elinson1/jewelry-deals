import { useEffect, useRef, useSyncExternalStore, type AnchorHTMLAttributes } from 'react';

const listeners = new Set<() => void>();
let moved = false;
const notify = () => { moved = true; listeners.forEach((l) => l()); };

/** Set while leaving the page would lose something. The browser's Back button then asks instead of leaving. */
let guard: { ask: () => void; path: string; state: unknown } | undefined;
export function setLeaveGuard(ask?: () => void) {
  guard = ask && { ask, path: location.pathname, state: history.state };
}
addEventListener('popstate', () => {
  if (!guard) return notify();
  history.pushState(guard.state, '', guard.path); // Back has already left, so return to the form
  guard.ask();
});

export function go(path: string, { replace = false } = {}) {
  if (replace) history.replaceState(history.state, '', path);
  else history.pushState({ from: location.pathname }, '', path);
  scrollTo(0, 0);
  notify();
}
/** Returns to a page. When it is the previous one this is a real Back, so the browser also restores the place in the list. */
export function back(path: string) {
  if ((history.state as { from?: string } | null)?.from === path) history.back();
  else go(path, { replace: true });
}
export const usePath = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => location.pathname);

export function Link({ href, onGo = go, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; onGo?: (path: string) => void }) {
  return (
    <a {...rest} href={href} onClick={(e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return; // let the browser open a new tab
      e.preventDefault();
      onGo(href);
    }} />
  );
}

/** The page heading. It also names the browser tab, and gets the focus after moving between pages so screen readers announce it. */
export function PageTitle({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.title = `${children} | ניהול עסקאות`; }, [children]);
  useEffect(() => { if (moved) ref.current?.focus({ preventScroll: true }); }, []);
  return <h1 ref={ref} tabIndex={-1}>{children}</h1>;
}
