import type { GalaxyMap } from '@/api/client';

/** Always-visible, viewer-specific summary shared by the game and mockup. */
export function PlanetOverview({ system, options }: {
  system: GalaxyMap['systems'][number]; options: GalaxyMap['industry_options'];
}) {
  const byId = new Map(options.map((option) => [option.id, option.name]));
  const builds = Object.entries(system.pending_industry ?? {}).filter(([, amount]) => amount > 0);
  const changes = (system.pending_industry_changes ?? []).filter((change) => change.amount > 0);
  const hasQueue = builds.length > 0 || changes.length > 0;
  const availableCities = system.industry_cities_used == null ? null : Math.max(0, system.cities - system.industry_cities_used);
  return <section className="planet-panel-section planet-dashboard" aria-label="Planet production overview">
    <div className="planet-dashboard-heading"><h3>Planet resources and production</h3>{availableCities !== null && <span>{availableCities.toLocaleString()} of {system.cities.toLocaleString()} cities available for industry</span>}</div>
    {system.resources && system.production ? <div className="planet-resource-grid">
      {([['Alloy', 'alloy'], ['Energy Crystals', 'energy_crystals'], ['Intelligent Arrays', 'intelligent_arrays']] as const).map(([label, key], index) => <div key={key}><span>{label}</span><strong>{system.resources![key].toLocaleString()} stored</strong><span>+{system.production![key].toLocaleString()} per turn</span>{system.city_allocation && <span>{system.city_allocation[index]} cities assigned</span>}</div>)}
    </div> : <p>Detailed resources are unavailable.</p>}
    {system.city_allocation && availableCities !== null && <p className="text-xs text-muted-foreground">City assignments choose which resources cities produce. Facility space is counted separately, so assigned cities can also contain facilities.</p>}
    {system.pending_industry != null && <div className="planet-queue-summary" aria-label="Queued industry changes"><strong>Industry queue</strong>{hasQueue ? <ul>
      {builds.map(([id, amount]) => <li key={`build-${id}`}>Build {amount} {byId.get(id) ?? `facility ${id}`}</li>)}
      {changes.map((change) => <li key={`change-${change.source_id}`}>{change.target_id ? `Upgrade ${change.amount} ${byId.get(change.source_id) ?? `facility ${change.source_id}`} to ${byId.get(change.target_id) ?? `facility ${change.target_id}`}` : `Remove ${change.amount} ${byId.get(change.source_id) ?? `facility ${change.source_id}`}`}</li>)}
    </ul> : <span>Nothing queued</span>}</div>}
  </section>;
}
