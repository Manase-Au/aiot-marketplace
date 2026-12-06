import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setAccessToken } from './api';

export interface Me {
  id: string; email: string; phone: string; fullName: string;
  role: 'CLIENT' | 'ENGINEER' | 'ADMIN' | 'SUPER_ADMIN';
  emailVerified: boolean; phoneVerified: boolean; mfaEnabled: boolean;
  client: { accountType: 'INDIVIDUAL' | 'BUSINESS'; companyName: string | null } | null;
  engineer: { id: string; status: string; reviewNote: string | null } | null;
}

interface AuthState {
  user: Me | null; loading: boolean;
  startSession: (accessToken: string) => Promise<Me>;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const startSession = useCallback(async (token: string) => {
    setAccessToken(token);
    const me = await api.get<Me>('/auth/me');
    setUser(me);
    return me;
  }, []);

  const reload = useCallback(async () => { setUser(await api.get<Me>('/auth/me')); }, []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* cookie is cleared server-side when reachable */ }
    setAccessToken(null); setUser(null);
  }, []);

  useEffect(() => {
    // Restore the session from the httpOnly refresh cookie. Access tokens live only in memory.
    (async () => {
      try {
        const { accessToken } = await api.post<{ accessToken: string }>('/auth/refresh', undefined, { token: null, retry: false });
        await startSession(accessToken);
      } catch { /* not signed in */ } finally { setLoading(false); }
    })();
  }, [startSession]);

  const value = useMemo(() => ({ user, loading, startSession, reload, logout }), [user, loading, startSession, reload, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
