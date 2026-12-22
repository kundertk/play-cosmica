import { useId } from 'react';
import type { CSSProperties } from 'react';
import type { GalaxyMap } from '@/api/client';
import alloy from '../../../../Packages/anw/gui/media/af.png';
import crystal from '../../../../Packages/anw/gui/media/cm.png';
import synthetic from '../../../../Packages/anw/gui/media/ss.png';
import simulation from '../../../../Packages/anw/gui/media/sc.png';
import design from '../../../../Packages/anw/gui/media/dc.png';
import radar from '../../../../Packages/anw/gui/media/rs.png';
import jamming from '../../../../Packages/anw/gui/media/js.png';
import fortress from '../../../../Packages/anw/gui/media/mf.png';
import fleetAcademy from '../../../../Packages/anw/gui/media/fa.png';
import marineAcademy from '../../../../Packages/anw/gui/media/ma.png';
import shipyard from '../../../../Packages/anw/gui/media/sy.png';
import marine from '../../../../Packages/anw/gui/media/mi.png';
import gate from '../../../../Packages/anw/gui/media/wg.png';
import research from '../../../../Packages/anw/gui/media/rc.png';

const SYMBOLS: Record<string, string> = {
  'Alloy Factory': alloy, 'Crystal Mine': crystal, 'Synthetic System': synthetic,
  'Simulation Center': simulation, 'Design Center': design, 'Radar Station': radar,
  'Jamming Station': jamming, 'Militia Fortress': fortress, 'Fleet Academy': fleetAcademy,
  'Marine Academy': marineAcademy, Shipyard: shipyard, 'Marine Installation': marine,
  'Warp Gate': gate, 'Research Center': research,
};

/** Only use industry data already disclosed for this system by the server. */
export function PlanetIndustrySymbols({ system, options, position, editable, choosing, onSelect }: { system: GalaxyMap['systems'][number]; options: GalaxyMap['industry_options']; position: CSSProperties; editable: boolean; choosing: boolean; onSelect?: (systemId: string, industryId: string) => void }) {
  const tooltipPrefix = useId();
  if (!system.industry) return null;
  const families = new Map<string, { id: string; built: number; additions: number; removals: number; upgrades: number; capacity: number }>();
  const familyById = new Map(options.map((option) => [option.id, option.name.replace(/^(Basic|Advanced|Intelligent) /, '')]));
  function entry(id: string) {
    const family = familyById.get(id);
    if (!family || !SYMBOLS[family]) return null;
    if (!families.has(family)) families.set(family, { id, built: 0, additions: 0, removals: 0, upgrades: 0, capacity: 0 });
    return families.get(family)!;
  }
  for (const [id, amount] of Object.entries(system.industry)) if (amount > 0) { const value = entry(id); if (value) value.built += amount; }
  const shipyard = options.find((option) => option.name === 'Basic Shipyard');
  if ((system.shipyard_capacity ?? 0) > 0 && shipyard) { const value = entry(shipyard.id); if (value) value.capacity = system.shipyard_capacity!; }
  for (const [id, amount] of Object.entries(system.pending_industry ?? {})) if (amount > 0) { const value = entry(id); if (value) value.additions += amount; }
  for (const change of system.pending_industry_changes ?? []) {
    if (change.amount <= 0) continue;
    const source = entry(change.source_id);
    if (source) {
      if (change.target_id) source.upgrades += change.amount;
      else source.removals += change.amount;
    }
    if (change.target_id && familyById.get(change.target_id) !== familyById.get(change.source_id)) {
      const target = entry(change.target_id); if (target) target.additions += change.amount;
    }
  }
  const symbols = [...families].filter(([, value]) => value.built || value.additions || value.removals || value.upgrades || value.capacity);
  if (!symbols.length) return null;
  return <div className="planet-map-symbols" role="group" aria-label={`Facilities at ${system.name}`} data-system-id={system.id} style={position}>
    {symbols.map(([family, value], index) => {
      const detail = [`${value.built} built`, ...(value.capacity ? [`${value.capacity} capacity`] : []), ...(value.additions ? [`${value.additions} queued`] : []), ...(value.upgrades ? [`${value.upgrades} ${value.upgrades === 1 ? 'upgrade' : 'upgrades'} queued`] : []), ...(value.removals ? [`${value.removals} ${value.removals === 1 ? 'removal' : 'removals'} queued`] : [])].join(' · ');
      const label = `${family} at ${system.name}: ${detail}`;
      const icon = <span aria-hidden="true" className="planet-map-symbol" data-pending={value.additions > 0 || value.upgrades > 0 || undefined} data-removing={value.removals > 0 || undefined} style={{ maskImage: `url(${SYMBOLS[family]})`, WebkitMaskImage: `url(${SYMBOLS[family]})` } as CSSProperties} />;
      const tooltip = <span className="planet-symbol-tooltip" role="tooltip" id={`${tooltipPrefix}-${index}`}>{family}<br />{detail}</span>;
      return editable && onSelect
        ? <button key={family} type="button" className="planet-symbol-button" aria-label={`Edit ${label}`} aria-describedby={`${tooltipPrefix}-${index}`} title={label} disabled={choosing} onClick={() => onSelect(system.id, value.id)}>{icon}{tooltip}</button>
        : <span key={family} className="planet-symbol-button" role="img" tabIndex={choosing ? -1 : 0} aria-label={label} aria-describedby={`${tooltipPrefix}-${index}`} title={label}>{icon}{tooltip}</span>;
    })}
  </div>;
}
