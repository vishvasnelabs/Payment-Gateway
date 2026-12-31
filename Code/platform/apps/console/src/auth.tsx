import { createContext, useCallback, useContext, useEffect, useState } from "react";

/**
 * Who is signed in.
 *
 * The BFF answers `/api/auth/me` from the session cookie; the browser never holds a token. The
 * `actions` list comes from the platform's role matrix, so the UI enables and disables from the same
 * list the server enforces — nothing here decides permission by looking at a role name.
 */
export interface Me {
  email: string; name: string; role: string; tenant: string;
  actions: string[]; source: "live" | "demo";
  /** True while the password was chosen by somebody else; the console then shows only the change screen. */
  mustChangePassword?: boolean;
  /** How the account signs in: local password or Firebase. */
  authProvider?: string | null;
  /** True once a Firebase identity is linked to this email. */
  firebaseLinked?: boolean;
}

interface AuthValue {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue>({
  me: null, loading: true, refresh: async () => {}, logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { credentials: "same-origin" });
      if (!res.ok) { setMe(null); return; }
      const body = await res.json() as Me & { authenticated?: boolean };
      setMe(body.authenticated ? body : null);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const logout = useCallback(async () => {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch { /* the cookie is cleared server-side */ }
    setMe(null);
  }, []);

  return <AuthContext.Provider value={{ me, loading, refresh, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  return useContext(AuthContext);
}

/**
 * Can the signed-in person perform this action?
 *
 * The real app never renders a screen without a session — AuthGate decides that first — so `me` being
 * null here means a screen is being rendered on its own (a unit test, or a story). In that case the
 * capability is assumed and the server still refuses anything the role may not do. When a session IS
 * present, the answer is taken from its action list and nothing is guessed.
 */
export function useCan(action: string): boolean {
  const { me } = useAuth();
  if (!me) return true;
  return me.actions.includes(action);
}
