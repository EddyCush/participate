import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Home from "./pages/Home.jsx";
import Detail from "./pages/Detail.jsx";
import Room from "./pages/Room.jsx";
import Admin from "./pages/Admin.jsx";
import Join from "./pages/Join.jsx";
import Login from "./pages/Login.jsx";
import Account from "./pages/Account.jsx";
import Users from "./pages/Users.jsx";
import Platform from "./pages/Platform.jsx";
import OrgSettings from "./pages/OrgSettings.jsx";
import DataHub from "./pages/DataHub.jsx";
import { PublicEvent } from "./pages/Events.jsx";
import { AuthProvider, useAuth } from "./auth.jsx";
import { Icon } from "./icons.jsx";

function useHash() {
  const [hash, setHash] = useState(location.hash || "#/");
  useEffect(() => {
    const on = () => setHash(location.hash || "#/");
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

function NavItem({ to, icon, children, hash, match }) {
  const path = hash.replace(/^#/, "") || "/";
  const active = match ? match(path) : path === to.replace(/^#/, "");
  return <a className={`nav-item ${active ? "active" : ""}`} href={to} aria-current={active ? "page" : undefined}><Icon name={icon} size={17} /><span>{children}</span></a>;
}

function Sidebar({ hash, open, onClose }) {
  const { user, can, isPlatform, orgs, activeOrg, chooseOrg, logout, events, activeEvent, chooseEvent } = useAuth();
  const staff = isPlatform || can("webinars.create") || can("webinars.manage_own") || can("webinars.manage_all");
  const people = isPlatform || can("users.manage");
  const [orgOpen, setOrgOpen] = useState(true);
  const [evOpen, setEvOpen] = useState(true);
  const hub = isPlatform || can("registrants.view");
  const initials = (user?.name || "").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <>
      {open && <div className="scrim" onClick={onClose} />}
      <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Main menu">
        <div className="side-head">
          <a className="brand" href="#/">Participate</a>
          <button className="icon-btn only-mobile" onClick={onClose} aria-label="Close menu"><Icon name="close" /></button>
        </div>
        {isPlatform && (
          <select className="org-switch" value={activeOrg} onChange={(e) => chooseOrg(e.target.value)} aria-label="Working in organisation">
            <option value="">All organisations</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        )}
        {!isPlatform && user?.orgName && <span className="org-chip">{user.orgName}</span>}
        <nav>
          {isPlatform && (
            <>
              <p className="nav-label first">Platform</p>
              <NavItem to="#/" icon="list" hash={hash}>Overview</NavItem>
              <NavItem to="#/platform" icon="bld" hash={hash}>Organisations</NavItem>
              <NavItem to="#/platform/staff" icon="shield" hash={hash}>Staff</NavItem>
            </>
          )}
          <button type="button" className={`nav-item nav-parent ${isPlatform ? "" : "first"}`} aria-expanded={orgOpen} onClick={() => setOrgOpen(!orgOpen)}>
            <Icon name="bld" size={17} /><span>Organisation</span><span className={`chev ${orgOpen ? "open" : ""}`} aria-hidden="true">▾</span>
          </button>
          {orgOpen && people && (
            <div className="nav-sub">
              <NavItem to="#/admin/settings" icon="set" hash={hash}>Settings</NavItem>
              <NavItem to="#/admin/users" icon="users" hash={hash}>Accounts</NavItem>
            </div>
          )}
          {staff && (!isPlatform || orgs.some((o) => o.id === activeOrg)) && (
            <label className="event-switch">
              <span>Active event</span>
              <select value={activeEvent} onChange={(e) => { chooseEvent(e.target.value); if (e.target.value && !/^#\/(admin\/(webinars|data)|admin\/e\/)/.test(location.hash)) location.hash = "#/admin/webinars"; }}>
                <option value="">None selected</option>
                {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
          )}
          {staff ? (
            <>
              <div className="nav-split">
                <NavItem to="#/admin" icon="cal" hash={hash} match={(p) => p === "/admin" || p.startsWith("/admin/e/")}>Events</NavItem>
                <button type="button" className="nav-toggle" aria-label="Show or hide webinars" aria-expanded={evOpen} onClick={() => setEvOpen(!evOpen)}><span className={`chev ${evOpen ? "open" : ""}`} aria-hidden="true">▾</span></button>
              </div>
              {evOpen && (
                <div className="nav-sub">
                  <NavItem to="#/admin/webinars" icon="list" hash={hash} match={(p) => p === "/admin/webinars" || p.startsWith("/w/") || p.startsWith("/room/")}>Webinars</NavItem>
                </div>
              )}
            </>
          ) : <NavItem to="#/" icon="cal" hash={hash} match={(p) => p === "/" || p.startsWith("/w/") || p.startsWith("/o/") || p.startsWith("/room/")}>Webinars</NavItem>}
          {hub && <NavItem to="#/admin/data" icon="data" hash={hash} match={(p) => p.startsWith("/admin/data")}>Data Hub</NavItem>}
        </nav>
        <div className="side-foot">
          {user ? (
            <>
              <a className={`nav-item ${hash === "#/account" ? "active" : ""}`} href="#/account">
                <span className="avatar">{initials}</span><span className="who"><b>{user.name}</b><small>{isPlatform ? user.role.replace("_", " ") : user.role}</small></span>
              </a>
              <button className="nav-item" onClick={logout}><Icon name="out" size={17} /><span>Sign out</span></button>
            </>
          ) : (
            <NavItem to="#/login" icon="in" hash={hash}>Sign in</NavItem>
          )}
        </div>
      </aside>
    </>
  );
}

function App() {
  const hash = useHash();
  const { loading, user, needsSetup } = useAuth();
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  let page;
  if (loading) page = <p className="muted">Loading…</p>;
  else if (parts[0] === "w" && parts[1]) page = <Detail key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "room" && parts[1]) page = <Room key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "join" && parts[1]) page = <Join key={parts[1]} id={parts[1]} token={parts[2]} />;
  else if (parts[0] === "e" && parts[1]) page = <PublicEvent key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "admin" && parts[1] === "webinars") page = <Admin key="all" eventId="all" />;
  else if (parts[0] === "admin" && parts[1] === "e" && parts[2]) page = <Admin key={parts[2]} eventId={parts[2]} />;
  else if (parts[0] === "o" && parts[1]) page = <Home key={parts[1]} orgSlug={parts[1]} />;
  else if (parts[0] === "platform" && parts[1] === "staff") page = <Users staff />;
  else if (parts[0] === "platform") page = <Platform />;
  else if (parts[0] === "admin" && parts[1] === "users") page = <Users />;
  else if (parts[0] === "admin" && parts[1] === "data") page = <DataHub key={parts[2] || "list"} webinarId={parts[2]} />;
  else if (parts[0] === "admin" && parts[1] === "settings") page = <OrgSettings />;
  else if (parts[0] === "admin") page = <Admin />;
  else if (parts[0] === "account") page = <Account />;
  else if (parts[0] === "login") page = user ? <Account /> : <Login />;
  else page = <Home />;

  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [hash]);
  return (
    <div className="shell">
      <Sidebar hash={hash} open={menu} onClose={() => setMenu(false)} />
      <div className="content">
        <div className="mobilebar">
          <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Open menu"><Icon name="menu" size={22} /></button>
          <a className="brand" href="#/">Participate</a>
        </div>
      {needsSetup && !loading && !user && parts[0] !== "login" && (
        <p className="banner">This server has no admin yet. <a href="#/login">Finish first-time setup</a></p>
      )}
      <main>{page}</main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <AuthProvider>
    <App />
  </AuthProvider>,
);
