import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { api } from '@/api/client';
import type { Account, AuthConfig } from '@/api/client';
import { EventConnection } from '@/api/events';
import type { ServerEvent } from '@/api/events';

interface Auth {
  loading: boolean;
  config: AuthConfig | null;
  account: Account | null;
  refresh: () => Promise<void>;
  signedIn: (account: Account) => void;
  signOut: () => Promise<void>;
  /** Call `listener` for each server event while the component is mounted. */
  onEvent: (listener: (event: ServerEvent) => void) => () => void;
}

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const listeners = useRef(new Set<(e: ServerEvent) => void>());

  const refresh = useCallback(async () => {
    try {
      const c = await api.config();
      setConfig(c);
      setAccount(c.signed_in ? await api.me() : null);
    } catch {
      setAccount(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // one WebSocket while signed in
  const accountId = account?.id ?? null;
  useEffect(() => {
    if (accountId === null) return;
    const conn = new EventConnection();
    const off = conn.subscribe((e) => listeners.current.forEach((l) => l(e)));
    return () => {
      off();
      conn.close();
    };
  }, [accountId]);

  const value = useMemo<Auth>(
    () => ({
      loading,
      config,
      account,
      refresh,
      signedIn: (a) => {
        setAccount(a);
        void api.config().then(setConfig);
      },
      signOut: async () => {
        await api.logout();
        setAccount(null);
      },
      onEvent: (l) => {
        listeners.current.add(l);
        return () => listeners.current.delete(l);
      },
    }),
    [loading, config, account, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth needs an AuthProvider');
  return v;
}

/** The signed-in account, for pages under RequireAuth. */
export function useAccount(): Account {
  const { account } = useAuth();
  if (!account) throw new Error('useAccount outside RequireAuth');
  return account;
}

/** Route guard: wait for the sign-in check, then send people who are not signed in to the sign-in page. */
export function RequireAuth() {
  const { loading, account } = useAuth();
  if (loading) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (!account) return <Navigate to="/login" replace />;
  return <Outlet />;
}
