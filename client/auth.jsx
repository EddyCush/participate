import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getOrg, setOrg } from "./api.js";

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, permissions: [], needsSetup: false, orgs: [], config: {} });
  const [activeOrg, setActive] = useState(getOrg());

  const refresh = useCallback(async () => {
    try {
      const me = await api("/api/auth/me");
      if (!me.user || me.user.scope !== "platform") { setOrg(""); setActive(""); }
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

  const chooseOrg = useCallback((id) => { setOrg(id); setActive(id); }, []);
  const isPlatform = state.user?.scope === "platform";
  return <Ctx.Provider value={{ ...state, can, refresh, logout, isPlatform, activeOrg, chooseOrg }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
