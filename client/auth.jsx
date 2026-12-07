import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api.js";

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, permissions: [], needsSetup: false, settings: { allowSignup: true, allowGuestRegistration: true }, config: {} });

  const refresh = useCallback(async () => {
    try {
      const me = await api("/api/auth/me");
      setState({ loading: false, ...me });
    } catch {
      setState((s) => ({ ...s, loading: false }));
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const can = useCallback((p) => state.permissions.includes(p), [state.permissions]);
  const logout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    await refresh();
    location.hash = "#/";
  }, [refresh]);

  return <Ctx.Provider value={{ ...state, can, refresh, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
