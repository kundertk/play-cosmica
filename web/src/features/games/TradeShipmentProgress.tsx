import type { GalaxyMap } from '@/api/client';
import { formatResource } from './formatResource';

export function TradeShipmentProgress({ route, systems }: { route: GalaxyMap['trade_routes'][number]; systems: GalaxyMap['systems'] }) {
  if (!route.multi_hop) return null;
  const name = (id: string) => systems.find((system) => system.id === id)?.name ?? id;
  return <div className="space-y-1" role="region" aria-label="Shipment progress">
    <p>Route: {(route.path ?? []).map(name).join(' → ')}</p>
    <p>Status: {(route.status ?? 'queued').replaceAll('_', ' ')}</p>
    {(route.shipments ?? []).length === 0 ? <p>No cargo currently in transit.</p> : <ul>{route.shipments?.map((shipment, index) => <li key={index}>
      At {name(shipment.current_system)} · {formatResource(shipment.alloy)} Alloy · {formatResource(shipment.energy_crystals)} Crystals · {formatResource(shipment.intelligent_arrays)} Arrays · at least {Math.max(0, shipment.remaining_path.length - 1)} turns remaining
    </li>)}</ul>}
    <p>Canceling leaves cargo at its current planet.</p>
  </div>;
}
