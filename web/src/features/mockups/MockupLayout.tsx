import { NavLink, Outlet } from 'react-router-dom';
import { Layout } from '@/features/auth/Layout';
import { MockupProvider } from './MockupGame';

const links = [
  { to: '/mockups/planet', label: 'Galaxy and planet' },
  { to: '/mockups/design-lab', label: 'Ship Design Lab' },
  { to: '/mockups/movement', label: 'Fleet movement' },
  { to: '/mockups/shipyard', label: 'Shipyard' },
  { to: '/mockups/military', label: 'Military industry' },
  { to: '/mockups/designs', label: 'Designs' },
  { to: '/mockups/research', label: 'Research' },
  { to: '/mockups/trade', label: 'Trade routes' },
  { to: '/mockups/market', label: 'Market' },
  { to: '/mockups/market-history', label: 'Market history' },
  { to: '/mockups/diplomacy', label: 'Diplomacy' },
  { to: '/mockups/captains', label: 'Ships and captains' },
  { to: '/mockups/orders', label: 'Turn and orders' },
  { to: '/mockups/mail', label: 'Mail' },
  { to: '/mockups/history', label: 'Battle history' },
  { to: '/mockups/settings', label: 'Empire options' },
  { to: '/mockups/lobby', label: 'Game lobby' },
  { to: '/mockups/battles', label: 'Demo battles' },
  { to: '/mockups/simulator', label: 'Battle simulator' },
];

export function MockupLayout() {
  return (
    <MockupProvider><Layout wide>
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <nav aria-label="Mockup views" className="flex shrink-0 flex-wrap gap-1 md:w-44 md:flex-col">
          {links.map(({ to, label }) => (
            <NavLink key={to} to={to} className={({ isActive }) =>
              `rounded-md px-3 py-2 text-sm ${isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`
            }>{label}</NavLink>
          ))}
        </nav>
        <div className="min-w-0 flex-1 space-y-4"><p className="text-xs text-muted-foreground">Demo data · Changes are kept for this visit</p><Outlet /></div>
      </div>
    </Layout></MockupProvider>
  );
}
