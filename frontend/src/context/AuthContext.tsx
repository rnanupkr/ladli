import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { post, refreshSession, setAccessToken, setAuthLostHandler } from "../services/api";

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
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState>(null as any);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setAuthLostHandler(() => {
      setAccessToken(null);
      setUser(null);
    });
    // Restore the session from the HttpOnly refresh cookie (tokens are never kept in localStorage).
    (async () => {
      const session: any = await refreshSession();
      if (session?.user) setUser(session.user);
      setLoading(false);
    })();
  }, []);

  const completeSession = useCallback((data: any) => {
    setAccessToken(data.access_token);
    setUser(data.user);
    return data.user as AuthUser;
  }, []);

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

  const value = useMemo(() => ({ user, loading, loginStaff, completeSession, logout }), [user, loading, loginStaff, completeSession, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
