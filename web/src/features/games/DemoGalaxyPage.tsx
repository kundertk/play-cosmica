import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import type { GalaxyMap } from '@/api/client';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/useAsync';
import { GalaxyMapView } from './GalaxyPage';

export function DemoGalaxyPage() {
  const [galaxy, setGalaxy] = useState<GalaxyMap | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const result = await api.demoMap();
        if (active) { setGalaxy(result); setError(''); }
      } catch (err) {
        if (active) setError(errorText(err));
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  async function act(action: () => Promise<GalaxyMap>) {
    setBusy(true);
    setError('');
    try { setGalaxy(await action()); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return <div className="space-y-4">
    <div><h1 className="text-xl font-semibold">Shared game demo</h1><p className="text-sm text-muted-foreground">Everyone shares this galaxy. Ending a turn or resetting it affects all visitors.</p></div>
    <div className="flex flex-wrap gap-2"><Link className="self-center text-sm underline" to="/game-demo/research">Research</Link><Link className="self-center text-sm underline" to="/game-demo/orders">Orders</Link><Link className="self-center text-sm underline" to="/game-demo/production">Shipyard and military</Link><Link className="self-center text-sm underline" to="/game-demo/command">Ships and captains</Link><Link className="self-center text-sm underline" to="/game-demo/diplomacy">Diplomacy</Link><Link className="self-center text-sm underline" to="/game-demo/market">Market</Link><Link className="self-center text-sm underline" to="/game-demo/reports">Round reports</Link><Button disabled={busy || !galaxy} onClick={() => void act(api.demoEndRound)}>End demo turn</Button><Button variant="outline" disabled={busy || !galaxy} onClick={() => void act(api.demoReset)}>Reset demo</Button></div>
    <p className="text-sm text-muted-foreground">The shared game currently supports inspection and turn advancement. <Link to="/mockups" className="underline">Explore the management screen mockups</Link> for the other interfaces.</p>
    {error && <p role="alert">{error}</p>}
    {galaxy ? <GalaxyMapView galaxy={galaxy} demo onTrade={async (route) => { setGalaxy(await api.demoTrade(route)); }} onCancelTrade={async (routeId) => { setGalaxy(await api.demoCancelTrade(routeId)); }} onIndustry={async (systemId, industryId, amount) => { setGalaxy(await api.demoIndustry(systemId, industryId, amount)); }} onCityAllocation={async (systemId, allocation) => { setGalaxy(await api.demoCityAllocation(systemId, allocation)); }} /> : !error && <p>Preparing the demo galaxy…</p>}
  </div>;
}
