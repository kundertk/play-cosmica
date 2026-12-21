import { useState } from 'react';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/useAsync';

export function TradeCancelButton({ route, disabled, onCancel, onSuccess, onError, onBusyChange, label = 'Cancel route', ariaLabel }: {
  route: GalaxyMap['trade_routes'][number]; disabled?: boolean;
  onCancel: (id: string) => Promise<void>; onSuccess: () => void; onError: (message: string) => void;
  onBusyChange?: (busy: boolean) => void; label?: string; ariaLabel?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true); onBusyChange?.(true);
    try { await onCancel(route.id); setConfirming(false); onSuccess(); }
    catch (error) { onError(errorText(error)); }
    finally { setBusy(false); onBusyChange?.(false); }
  }
  if (confirming) return <div className="space-y-2 rounded border border-border p-2" role="group" aria-label="Confirm route cancellation">
    <p>Cargo in transit will be left at its current planet. Cancel this route?</p>
    <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={busy} onClick={() => void cancel()}>Confirm cancellation</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>Keep route</Button></div>
  </div>;
  return <Button type="button" size="sm" variant="outline" disabled={disabled || busy} aria-label={ariaLabel} onClick={() => route.multi_hop ? setConfirming(true) : void cancel()}>{label}</Button>;
}
