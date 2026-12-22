import { useEffect, useRef, useState } from 'react';
import './quick-adjust.css';

/** Compact quantity control; wheel input is captured only over the control. */
export function QuickAdjust({ label, value, step = 1, min = 0, max = Infinity, disabled = false, editable = true, onChange, onLimit }: {
  label: string; value: number; step?: number; min?: number; max?: number; disabled?: boolean; editable?: boolean; onChange: (value: number) => void; onLimit?: (requested: number, bounded: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const latest = useRef({ value, step, min, max, disabled, onChange, onLimit });
  latest.current = { value, step, min, max, disabled, onChange, onLimit };
  const [draft, setDraft] = useState(String(value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setDraft(String(value)); }, [value]);
  function apply(next: number) {
    const current = latest.current;
    if (current.disabled || !Number.isFinite(next)) return;
    const bounded = Math.max(current.min, Math.min(current.max, next));
    setDraft(String(bounded));
    if (bounded !== current.value) current.onChange(bounded);
    if (bounded !== next) current.onLimit?.(next, bounded);
  }
  function adjust(direction: number, multiplier = 1) {
    const current = latest.current;
    apply(current.value + direction * current.step * multiplier);
  }
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY || latest.current.disabled) return;
      event.preventDefault(); event.stopPropagation();
      adjust(event.deltaY < 0 ? 1 : -1);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);
  return <div ref={container} className="quick-adjust" role="group" aria-label={label} title="Scroll up or down to adjust; shift-click changes five steps">
    <button type="button" aria-label={`Decrease ${label}`} disabled={disabled || value <= min} onClick={(event) => adjust(-1, event.shiftKey ? 5 : 1)}>−</button>
    {editable ? <input aria-label={label} type="number" required min={min} max={Number.isFinite(max) ? max : undefined} step="any" inputMode="decimal" disabled={disabled} value={draft} onFocus={() => { editing.current = true; }} onChange={(event) => setDraft(event.target.value)} onBlur={() => { editing.current = false; if (draft.trim() !== '') apply(Number(draft)); else setDraft(String(value)); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} /> : <span aria-live="polite">{value.toLocaleString()}</span>}
    <button type="button" aria-label={`Increase ${label}`} disabled={disabled || value >= max} onClick={(event) => adjust(1, event.shiftKey ? 5 : 1)}>+</button>
  </div>;
}
