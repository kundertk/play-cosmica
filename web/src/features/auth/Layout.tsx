import type { ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from './AuthContext';
import { GameSectionNav } from '@/features/games/GameSectionNav';
import { TurnControls } from '@/features/games/TurnControls';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-2 py-1 text-sm ${isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`;

export function Layout({ wide = false, children }: { wide?: boolean; children?: ReactNode }) {
  const { account, signOut } = useAuth();
  const { pathname } = useLocation();
  const game = pathname === '/game-demo' || pathname.startsWith('/game-demo/') || /^\/games\/[^/]+\//.test(pathname);
  const sections = '(orders|empire|designs|production|command|diplomacy|market|reports|research)';
  const liveSection = pathname.match(new RegExp(`^/games/([^/]+)/${sections}(?:/|$)`));
  const galaxyGame = pathname.match(new RegExp(`^/games/([^/]+)/(?:galaxy|orders|empire|designs|production|command|diplomacy|market|reports|research)(?:/|$)`));
  const demoSection = new RegExp(`^/game-demo/${sections}(?:/|$)`).test(pathname);
  return (
    <div className={game ? 'flex min-h-dvh flex-col' : 'min-h-dvh'}>
      <header className="border-b border-border pt-[env(safe-area-inset-top)]">
        <nav className={`mx-auto flex flex-wrap items-center gap-1 px-4 py-2 ${game ? 'w-full' : 'max-w-3xl'}`} aria-label="Main">
          <Link to="/" className="mr-2 font-semibold">
            Cosmica
          </Link>
          {account && (
            <>
              <NavLink to="/games" className={linkClass}>
                Games
              </NavLink>
              <NavLink to="/designs" className={linkClass}>
                Designs
              </NavLink>
              {account.is_admin && (
                <NavLink to="/admin" className={linkClass}>
                  Admin
                </NavLink>
              )}
            </>
          )}
          <NavLink to="/game-demo" className={linkClass}>
            Game demo
          </NavLink>
          <NavLink to="/mockups" className={linkClass}>
            Mockups
          </NavLink>
          <span className="flex-1" />
          {account ? (
            <>
              <NavLink to="/account" className={linkClass}>
                {account.nickname}
              </NavLink>
              <Button size="sm" variant="ghost" onClick={() => void signOut()}>
                Sign out
              </Button>
            </>
          ) : (
            <NavLink to="/login" className={linkClass}>
              Sign in
            </NavLink>
          )}
        </nav>
      </header>
      <main className={game ? 'flex w-full min-w-0 flex-1 flex-col p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4' : `mx-auto space-y-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] ${wide ? 'max-w-7xl' : 'max-w-3xl'}`}>
        {(demoSection || liveSection) && <div className="mb-3"><GameSectionNav demo={demoSection} gameId={liveSection ? decodeURIComponent(liveSection[1]!) : ''} /></div>}
        {account && galaxyGame && <div className="mb-3"><TurnControls key={galaxyGame[1]} gameId={decodeURIComponent(galaxyGame[1]!)} /></div>}
        {children ?? <Outlet />}
      </main>
    </div>
  );
}
