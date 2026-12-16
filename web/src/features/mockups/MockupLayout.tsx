import { NavLink, Outlet } from 'react-router-dom';
import { Layout } from '@/features/auth/Layout';

const links = [
  { to: '/mockups/planet', label: 'Galaxy and planet' },
  { to: '/mockups/battles', label: 'Demo battles' },
  { to: '/mockups/simulator', label: 'Battle simulator' },
];

export function MockupLayout() {
  return (
    <Layout wide>
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <nav aria-label="Mockup views" className="flex shrink-0 flex-wrap gap-1 md:w-44 md:flex-col">
          {links.map(({ to, label }) => (
            <NavLink key={to} to={to} className={({ isActive }) =>
              `rounded-md px-3 py-2 text-sm ${isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`
            }>{label}</NavLink>
          ))}
        </nav>
        <div className="min-w-0 flex-1"><Outlet /></div>
      </div>
    </Layout>
  );
}
