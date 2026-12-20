import type { Production } from '@/api/client';

/** Decode the existing order format without changing its persisted value. */
export function productionLabel(order: Production['orders'][number], production: Production): string {
  const [first, second] = order.value.split('-');
  if (order.operation === 'Add Ship' || order.operation === 'Add Regiment') {
    const choices = order.operation === 'Add Ship' ? production.ship_designs : production.regiments;
    const name = choices.find((item) => item.id === second)?.name ?? `design ${second ?? '?'}`;
    return `${order.operation === 'Add Ship' ? 'Build' : 'Train'} ${first} × ${name}`;
  }
  if (order.operation === 'Upgrade Starship') {
    const name = production.ship_designs.find((item) => item.id === second)?.name ?? `design ${second ?? '?'}`;
    return `Upgrade ship ${first} to ${name}`;
  }
  return `${order.operation} · ${order.value}`;
}

type ProductionOrderDetails = Production['orders'][number] & {
  cost_paid?: Record<string, number> | null;
  shipyard_capacity_used?: number | null;
  military_capacity_used?: number | null;
};

export function productionOrderDetails(order: ProductionOrderDetails, round: number): string {
  const cost = order.cost_paid ? `Cost paid: ${Object.entries(order.cost_paid).map(([key, value]) => `${key.toUpperCase()} ${value.toLocaleString()}`).join(' · ')}` : 'Cost paid unavailable for this older order';
  const capacity = [order.shipyard_capacity_used ? `shipyard ${order.shipyard_capacity_used}` : '', order.military_capacity_used ? `military ${order.military_capacity_used}` : ''].filter(Boolean).join(', ');
  return `${cost}${capacity ? ` · Capacity: ${capacity}` : ''} · Scheduled for resolution of round ${round}`;
}
