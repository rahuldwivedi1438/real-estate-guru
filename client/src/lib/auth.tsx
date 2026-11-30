// Session state for both portals. `user.type` is 'platform' (Super Admin) or 'company' (tenant).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { get, post, setUnauthorizedHandler, tokenStore } from './api';

export type Perms = Record<string, string[]>;
export type Subscription = {
  state: 'active' | 'grace' | 'expired'; daysLeft: number; graceDays: number; graceEnds: string | null;
  plan: { id: number; name: string; type: string; features: Record<string, boolean> } | null;
  months: number; start: string; expiry: string; autopay: boolean;
  usage: { leads: number; employees: number; directors: number }; limits: { leads: number; employees: number; directors: number };
};
export type User = {
  type: 'platform' | 'company'; id: number; name: string; email?: string; mobile?: string; emp_code?: string; photo?: string | null;
  role: string; roleId: number; designation?: string; address?: string;
  // company only
  company_id?: number; base?: 'admin' | 'director' | 'manager' | 'tl' | 'executive' | 'hr'; baseLabel?: string; manager_id?: number | null;
  permissions?: Perms; company?: { id: number; name: string; theme: string; logo?: string | null };
  subscription?: Subscription; readOnly?: boolean; renewOnly?: boolean; impersonator?: { id: number; name: string } | null; language?: string;
  // platform only
  platformPerms?: Perms;
};

type Ctx = {
  user: User | null; loading: boolean; notice: string | null;
  setSession: (token: string, user: User) => void; refresh: () => Promise<void>; logout: () => Promise<void>;
  can: (module: string, action?: string) => boolean; clearNotice: () => void;
};
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) { setUser(null); setLoading(false); return; }
    try { const r = await get<{ user: User }>('/auth/me'); setUser(r.user); }
    catch (e: any) { if (e.status === 402) setNotice(e.message); tokenStore.clear(); setUser(null); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler((msg) => { setUser(null); setNotice(msg); });
    refresh();
  }, [refresh]);

  useEffect(() => {
    document.documentElement.dataset.theme = user?.type === 'company' ? user.company?.theme || 'indigo' : 'indigo';
  }, [user]);

  const setSession = useCallback((token: string, u: User) => { tokenStore.set(token); setUser(u); setNotice(null); }, []);
  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* ignore */ }
    tokenStore.clear(); setUser(null);
  }, []);
  const can = useCallback((module: string, action = 'view') => {
    if (!user) return false;
    if (user.type === 'platform') { const p = user.platformPerms || {}; return user.role === 'Super Admin' || (p[module] || []).includes(action); }
    return (user.permissions?.[module] || []).includes(action);
  }, [user]);

  const value = useMemo(() => ({ user, loading, notice, setSession, refresh, logout, can, clearNotice: () => setNotice(null) }), [user, loading, notice, setSession, refresh, logout, can]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
