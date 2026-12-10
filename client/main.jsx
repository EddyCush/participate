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
import Landing from "./pages/Landing.jsx";
import Forms from "./pages/Forms.jsx";
import Questions from "./pages/Questions.jsx";
import Email from "./pages/Email.jsx";
import Pages from "./pages/Pages.jsx";
import PublicForm from "./pages/PublicForm.jsx";
import PageEditor from "./pages/PageEditor.jsx";
import PagePreview from "./pages/PagePreview.jsx";
import { AuthProvider, useAuth } from "./auth.jsx";
import { Icon } from "./icons.jsx";

// The address bar only ever shows the bare web address. The real route is kept in
// memory (and in sessionStorage so a refresh returns to the same page).
function readRoute() {
  let h = location.hash;
  if (!h) {
    try {
      const nav = performance.getEntriesByType("navigation")[0];
      if (nav && nav.type === "reload") h = sessionStorage.getItem("route") || "";
    } catch {}
  }
  return h || "#/";
}
function maskUrl(h) {
  window.__route = h;
  try { sessionStorage.setItem("route", h); } catch {}
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
}

function useHash() {
  const [hash, setHash] = useState(() => { const h = readRoute(); window.__route = h; return h; });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    maskUrl(hash);
    // Every menu click counts, even to the page you are already on, so it returns to that page's top level.
    const on = () => { const h = location.hash || "#/"; setHash(h); setTick((t) => t + 1); maskUrl(h); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return [hash, tick];
}

function NavItem({ to, icon, children, hash, match }) {
  const path = hash.replace(/^#/, "") || "/";
  const active = match ? match(path) : path === to.replace(/^#/, "");
  return <a className={`nav-item ${active ? "active" : ""}`} href={to} aria-current={active ? "page" : undefined}><Icon name={icon} size={17} /><span>{children}</span></a>;
}

function Sidebar({ hash, open, onClose }) {
  const { user, can, isPlatform, orgs, activeOrg, chooseOrg, logout, events, activeEvent } = useAuth();
  const activeEventObj = events.find((e) => e.id === activeEvent);
  const staff = isPlatform || can("webinars.create") || can("webinars.manage_own") || can("webinars.manage_all");
  const people = isPlatform || can("users.manage");
  const [orgOpen, setOrgOpen] = useState(true);
  const [evOpen, setEvOpen] = useState(true);
  const [conOpen, setConOpen] = useState(true);
  const [comOpen, setComOpen] = useState(true);
  useEffect(() => { if (/^#\/admin\/(forms|pages|questions)/.test(hash)) setConOpen(true); }, [hash]);
  const hub = isPlatform || can("registrants.view");
  const initials = (user?.name || "").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <>
      {open && <div className="scrim" onClick={onClose} />}
      <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Main menu">
        <div className="side-head">
          <a className="brand" href="#/" aria-label="Participate"><img src="/logo.svg" alt="Participate" /></a>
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
              <NavItem to="#/platform/page" icon="globe" hash={hash}>Public Page</NavItem>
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
          {staff ? (
            <>
              <NavItem to="#/admin" icon="cal" hash={hash} match={(p) => p === "/admin"}>Events</NavItem>
              {activeEventObj && (
                <div className="nav-sub">
                  <NavItem to={`#/admin/e/${activeEventObj.id}`} icon="bld" hash={hash} match={(p) => p === `/admin/e/${activeEventObj.id}`}>{activeEventObj.name}</NavItem>
                  <NavItem to="#/admin/webinars" icon="list" hash={hash} match={(p) => p === "/admin/webinars" || p.startsWith("/w/") || p.startsWith("/room/")}>Webinars</NavItem>
                  <NavItem to="#/admin/page" icon="globe" hash={hash}>Public Page</NavItem>
                  {hub && <NavItem to="#/admin/data" icon="data" hash={hash} match={(p) => p.startsWith("/admin/data")}>Data Hub</NavItem>}
                  <button type="button" className="nav-item" aria-expanded={comOpen} onClick={() => setComOpen(!comOpen)}>
                    <Icon name="mail" size={17} /><span>Communication</span><span className={`chev ${comOpen ? "open" : ""}`} aria-hidden="true" style={{ marginLeft: "auto", transform: comOpen ? "none" : "rotate(-90deg)" }}>▾</span>
                  </button>
                  {comOpen && (
                    <div className="nav-sub nav-sub2">
                      <NavItem to="#/admin/email" icon="mail" hash={hash}>Email</NavItem>
                    </div>
                  )}
                  <button type="button" className="nav-item" aria-expanded={conOpen} onClick={() => setConOpen(!conOpen)}>
                    <Icon name="link" size={17} /><span>Connecting</span><span className={`chev ${conOpen ? "open" : ""}`} aria-hidden="true" style={{ marginLeft: "auto", transform: conOpen ? "none" : "rotate(-90deg)" }}>▾</span>
                  </button>
                  {conOpen && (
                    <div className="nav-sub nav-sub2">
                      <NavItem to="#/admin/forms" icon="form" hash={hash}>Forms</NavItem>
                      <NavItem to="#/admin/pages" icon="pages" hash={hash}>Pages</NavItem>
                      <NavItem to="#/admin/questions" icon="ask" hash={hash}>Questions</NavItem>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : <NavItem to="#/" icon="cal" hash={hash} match={(p) => p === "/" || p.startsWith("/w/") || p.startsWith("/o/") || p.startsWith("/room/")}>Webinars</NavItem>}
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
  const [hash, tick] = useHash();
  const formPath = location.pathname.match(/^\/form\/([\w-]+)\/?$/);
  if (formPath) return <PublicForm key={formPath[1]} id={formPath[1]} />;
  const { loading, user, needsSetup } = useAuth();
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  let page;
  if (loading) page = <p className="muted">Loading…</p>;
  else if (parts[0] === "w" && parts[1]) page = <Detail key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "room" && parts[1]) page = <Room key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "join" && parts[1]) page = <Join key={parts[1]} id={parts[1]} token={parts[2]} />;
  else if (parts[0] === "e" && parts[1]) page = <Landing key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "admin" && parts[1] === "webinars") page = <Admin key="all" eventId="all" />;
  else if (parts[0] === "admin" && parts[1] === "e" && parts[2]) page = <Admin key={parts[2]} eventId={parts[2]} />;
  else if (parts[0] === "o" && parts[1]) page = <Home key={parts[1]} orgSlug={parts[1]} />;
  else if (parts[0] === "platform" && parts[1] === "staff") page = <Users staff />;
  else if (parts[0] === "platform" && parts[1] === "page") page = <PageEditor site />;
  else if (parts[0] === "platform") page = <Platform />;
  else if (parts[0] === "admin" && parts[1] === "users") page = <Users />;
  else if (parts[0] === "preview" && parts[1]) page = <PagePreview key={parts[1]} id={parts[1]} />;
  else if (parts[0] === "admin" && parts[1] === "page") page = <PageEditor />;
  else if (parts[0] === "admin" && parts[1] === "forms") page = <Forms />;
  else if (parts[0] === "admin" && parts[1] === "questions") page = <Questions />;
  else if (parts[0] === "admin" && parts[1] === "email") page = <Email />;
  else if (parts[0] === "admin" && parts[1] === "pages") page = <Pages />;
  else if (parts[0] === "admin" && parts[1] === "data") page = <DataHub key={parts[2] || "list"} webinarId={parts[2]} />;
  else if (parts[0] === "admin" && parts[1] === "settings") page = <OrgSettings />;
  else if (parts[0] === "admin") page = <Admin />;
  else if (parts[0] === "account") page = <Account />;
  else if (parts[0] === "login") page = user ? <Account /> : <Login />;
  else if (!user && parts.length === 0) page = <Landing key="site" id="site" />;
  else page = <Home />;

  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [hash]);
  if (((parts[0] === "e" || parts[0] === "preview") && parts[1] || (!user && parts.length === 0)) && !loading) return page;
  return (
    <div className="shell">
      <Sidebar hash={hash} open={menu} onClose={() => setMenu(false)} />
      <div className="content">
        <div className="mobilebar">
          <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Open menu"><Icon name="menu" size={22} /></button>
          <a className="brand" href="#/" aria-label="Participate"><img src="/logo.svg" alt="Participate" /></a>
        </div>
      {needsSetup && !loading && !user && parts[0] !== "login" && (
        <p className="banner">This server has no admin yet. <a href="#/login">Finish first-time setup</a></p>
      )}
      <main key={tick}>{page}</main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <AuthProvider>
    <App />
  </AuthProvider>,
);
