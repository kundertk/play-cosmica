import './planet.css';

type ConnectedSystem = { id: string; name: string; x: number; y: number };

export function ConnectedSystems({ current, neighbors, onSelect }: {
  current: ConnectedSystem;
  neighbors: ConnectedSystem[];
  onSelect: (id: string) => void;
}) {
  const systems = [current, ...neighbors];
  const xSpan = Math.max(1, ...systems.map((system) => Math.abs(system.x - current.x)));
  const ySpan = Math.max(1, ...systems.map((system) => Math.abs(system.y - current.y)));
  const position = (system: ConnectedSystem) => ({
    x: 50 + 35 * (system.x - current.x) / xSpan,
    y: 50 + 35 * (system.y - current.y) / ySpan,
  });
  return <section className="connected-systems" aria-label="Connected systems">
    <h3>Connected systems</h3>
    <div className="connected-systems-map">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {neighbors.map((system) => {
          const point = position(system);
          return <line key={system.id} x1="50" y1="50" x2={point.x} y2={point.y} vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      {systems.map((system) => {
        const point = position(system);
        const isCurrent = system.id === current.id;
        return <button key={system.id} type="button" className="connected-system" style={{ left: `${point.x}%`, top: `${point.y}%` }}
          aria-label={isCurrent ? `${system.name}, current planet` : `Warp to ${system.name}`}
          aria-current={isCurrent ? 'location' : undefined} disabled={isCurrent} onClick={() => onSelect(system.id)}>
          <span className="connected-system-dot" aria-hidden="true" /><span className="connected-system-name">{system.name}</span>
        </button>;
      })}
    </div>
  </section>;
}
