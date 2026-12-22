import { QuickAdjust } from '@/components/game/QuickAdjust';

/** Shared entry and wheel/button adjustment for amounts in game forms. */
export function AmountAdjust({ label, value, onChange, min = 0, max = 10000, step = 1, disabled = false, onLimit }: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number; step?: number; disabled?: boolean; id?: string; onLimit?: (requested: number, bounded: number) => void;
}) {
  const parsed = Number(value);
  return <div className="grid gap-1"><span>{label}</span><QuickAdjust label={label} value={Number.isFinite(parsed) ? parsed : min} min={min} max={max} step={step} disabled={disabled} onLimit={onLimit} onChange={(next) => onChange(String(next))} /></div>;
}
