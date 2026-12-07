import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getOrg, setOrg } from "./api.js";

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, permissions: [], needsSetup: false, orgs: [], config: {} });
  const [activeOrg, setActive] = useState(getOrg());
  const [events, setEvents] = useState([]);
  const [eventPick, setEventPick] = useState(() => { try { return sessionStorage.getItem("participate.event") || ""; } catch { return ""; } });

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
  const chooseEvent = useCallback((id) => { setEventPick(id || ""); try { sessionStorage.setItem("participate.event", id || ""); } catch { /* ignore */ } }, []);
  const inOrgNow = !!state.user && (state.user.scope !== "platform" || state.orgs.some((o) => o.id === activeOrg));
  const reloadEvents = useCallback(async () => {
    if (!state.user || !inOrgNow) return setEvents([]);
    try { setEvents(await api("/api/admin/events")); } catch { setEvents([]); }
  }, [state.user, inOrgNow, activeOrg]);
  useEffect(() => { reloadEvents(); }, [reloadEvents]);
  // Only an event that belongs to the organisation being worked in can be active.
  const activeEvent = events.some((e) => e.id === eventPick) ? eventPick : "";
  const isPlatform = state.user?.scope === "platform";
  return <Ctx.Provider value={{ ...state, can, refresh, logout, isPlatform, activeOrg, chooseOrg, events, reloadEvents, activeEvent, chooseEvent }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
