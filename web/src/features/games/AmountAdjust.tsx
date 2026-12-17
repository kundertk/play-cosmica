import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function AmountAdjust({ label, value, onChange, min = 0, max = 10000, disabled = false, id }: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number; disabled?: boolean; id?: string;
}) {
  const number = Number(value);
  function adjust(delta: number) {
    const current = Number.isFinite(number) ? number : min;
    onChange(String(Math.max(min, Math.min(max, current + delta))));
  }
  return <div className="grid gap-1"><label htmlFor={id}>{label}</label><Input id={id} aria-label={id ? undefined : label} type="number" min={min} max={max} step="1" required disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} />
    <div className="flex flex-wrap gap-1">{[-10, -5, -1, 1, 5, 10].map((delta) => <Button key={delta} type="button" variant="outline" size="sm" className="min-h-11 min-w-11" disabled={disabled || (delta < 0 ? number <= min : number >= max)} aria-label={`${delta > 0 ? 'Add' : 'Remove'} ${Math.abs(delta)} ${label.toLowerCase()}`} onClick={() => adjust(delta)}>{delta > 0 ? `+${delta}` : delta}</Button>)}</div>
  </div>;
}
