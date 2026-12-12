import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { post, refreshSession, setAccessToken, setAuthLostHandler, setSessionHandler } from "../services/api";

export interface AuthUser {
  id: string;
  role: "admin" | "employee" | "customer";
  name: string;
  mobile: string;
  username?: string | null;
  email?: string;
  employee_code?: string;
  mobile_verified?: boolean;
}

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  loginStaff: (identifier: string, password: string) => Promise<AuthUser>;
  completeSession: (data: any) => AuthUser;
  updateUser: (patch: Partial<AuthUser>) => void;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null as any);

const sameUser = (a: AuthUser | null, b: AuthUser) => !!a && a.id === b.id && a.name === b.name && a.email === b.email && a.username === b.username && a.mobile === b.mobile;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setAuthLostHandler(() => {
      setAccessToken(null);
      setUser(null);
    });
    setSessionHandler((u) => { if (u) setUser((cur) => (sameUser(cur, u) ? cur : u)); });
    // Restore the session from the HttpOnly refresh cookie (tokens are never kept in localStorage).
    // A network hiccup on start is retried; only the server saying "no session" means signed out.
    (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await refreshSession();
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      setLoading(false);
    })();
  }, []);

  const completeSession = useCallback((data: any) => {
    setAccessToken(data.access_token);
    setUser(data.user);
    return data.user as AuthUser;
  }, []);

  const updateUser = useCallback((patch: Partial<AuthUser>) => setUser((cur) => (cur ? { ...cur, ...patch } : cur)), []);

  const loginStaff = useCallback(
    async (identifier: string, password: string) => {
      const { data } = await post("/auth/staff/login", { identifier, password });
      return completeSession(data);
    },
    [completeSession],
  );

  const logout = useCallback(async () => {
    try {
      await post("/auth/logout");
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const value = useMemo(() => ({ user, loading, loginStaff, completeSession, updateUser, logout }), [user, loading, loginStaff, completeSession, updateUser, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
