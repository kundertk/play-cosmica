import type { CSSProperties } from 'react';

export type TradeResource = 'alloy' | 'energy_crystals' | 'intelligent_arrays';

export const TRADE_COLORS: Record<TradeResource, string> = { alloy: '#5ab2ff', energy_crystals: '#f2dc55', intelligent_arrays: '#ff7373' };
const LABELS: Record<TradeResource, string> = { alloy: 'Alloy', energy_crystals: 'Energy Crystals', intelligent_arrays: 'Intelligent Arrays' };

export function TradeArrow({ resources, angle }: { resources: TradeResource[]; angle: string }) {
  const colors = resources.map((resource) => TRADE_COLORS[resource]);
  const background = colors.length > 1
    ? `linear-gradient(90deg, ${colors.map((color, index) => `${color} ${index * 100 / colors.length}% ${(index + 1) * 100 / colors.length}%`).join(', ')})`
    : colors[0] ?? '#b6c5d7';
  return <span aria-hidden="true" className="planet-map-route-arrow" data-cargo={resources.join(',')} style={{ transform: angle, background } as CSSProperties} />;
}

export function TradeLegend() {
  return <div className="trade-color-legend" aria-label="Trade resource colors">{(Object.keys(TRADE_COLORS) as TradeResource[]).map((resource) => <span key={resource}><i aria-hidden="true" style={{ backgroundColor: TRADE_COLORS[resource] }} />{LABELS[resource]}</span>)}</div>;
}
