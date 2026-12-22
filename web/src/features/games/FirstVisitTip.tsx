import { useState } from 'react';

/** A tip is dismissed per browser, without changing the game. */
export function FirstVisitTip({ id, children }: { id: string; children: React.ReactNode }) {
  const key = `cosmica-tip-${id}`;
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  if (dismissed) return <button type="button" className="text-sm underline" onClick={() => setDismissed(false)}>Show tip</button>;
  return <aside className="rounded border border-border p-2 text-sm" aria-label="Tip">{children} <button type="button" className="underline" onClick={() => { setDismissed(true); try { localStorage.setItem(key, '1'); } catch { /* Storage is optional. */ } }}>Dismiss tip</button></aside>;
}
