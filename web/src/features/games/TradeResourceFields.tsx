import { useEffect, useState } from 'react';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { AmountAdjust } from './AmountAdjust';
import { formatResource, resourceInputValue } from './formatResource';

import { tradeResources } from './tradeResources';
import type { TradeResource } from './tradeResources';

export function TradeResourceFields({ source, oneTime, resource, amount, onResource, onAmount }: {
  source: GalaxyMap['systems'][number] | undefined; oneTime: boolean; resource: TradeResource; amount: string;
  onResource: (resource: TradeResource) => void; onAmount: (amount: string) => void;
}) {
  const [limitNotice, setLimitNotice] = useState('');
  const stock = source?.resources?.[resource];
  useEffect(() => { setLimitNotice(''); }, [source?.id, oneTime, resource, stock]);
  const production = source?.production?.[resource];
  const unavailable = oneTime && (stock == null || stock <= 0);
  const noStock = oneTime && !!source?.resources && tradeResources.every(({ key }) => source.resources![key] <= 0);
  function setFraction(fraction: number) {
    if (stock == null || stock <= 0) return;
    const exact = stock * fraction;
    setLimitNotice('');
    onAmount(String(Math.min(exact, Number(resourceInputValue(exact)))));
  }
  return <>
    <label>Resource<NativeSelect value={noStock || (oneTime && !source?.resources) ? '' : resource} disabled={noStock || (oneTime && !source?.resources)} onChange={(event) => onResource(event.target.value as TradeResource)}>
      {(noStock || (oneTime && !source?.resources)) && <option value="">{noStock ? 'No resources available' : 'Stockpile unavailable'}</option>}
      {tradeResources.map(({ key, label }) => <option key={key} value={key} disabled={oneTime && source?.resources != null && source.resources[key] <= 0}>{label}{oneTime && source?.resources != null && source.resources[key] <= 0 ? ' · none stored' : ''}</option>)}
    </NativeSelect></label>
    {stock != null && <p>{formatResource(stock)} stored{production != null && ` · +${formatResource(production)} per turn`}</p>}
    <AmountAdjust label="Amount" value={amount} min={0} max={oneTime && stock != null ? stock : 1000000000} step={100} disabled={unavailable} onChange={(next) => { setLimitNotice(''); onAmount(next); }} onLimit={(requested) => { if (oneTime && stock != null && requested > stock) setLimitNotice(`Only ${formatResource(stock)} ${tradeResources.find((item) => item.key === resource)?.label ?? 'resources'} stored; amount capped at the stockpile.`); }} />
    {limitNotice && <p role="status">{limitNotice}</p>}
    {oneTime && <div className="flex flex-wrap gap-1" aria-label="Stockpile shortcuts">
      {[['25%', .25], ['50%', .5], ['All', 1]].map(([label, fraction]) => <Button key={label} type="button" size="sm" variant="outline" disabled={unavailable} onClick={() => setFraction(Number(fraction))}>{label}</Button>)}
    </div>}
    {oneTime && <p>{!source?.resources ? 'Stockpile unavailable; reload the planet before creating a one-time trade.' : noStock ? 'This planet has no resources stored for a one-time trade.' : 'Amounts use the current stockpile, which may change before the trade is processed.'}</p>}
  </>;
}
