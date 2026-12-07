import { useEffect, useMemo, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import { StatusBadge } from "./Home.jsx";

/** Platform staff landing page: every active organisation, plus one search box across organisations and webinars. */
export default function PlatformHome() {
  const { chooseOrg } = useAuth();
  const [orgs, setOrgs] = useState(null);
  const [webinars, setWebinars] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    api("/api/platform/orgs", { org: "all" }).then(setOrgs).catch((e) => setError(e.message));
    api("/api/admin/webinars", { org: "all" }).then(setWebinars).catch((e) => setError(e.message));
  }, []);

  const term = q.trim().toLowerCase();
  const active = useMemo(() => (orgs || []).filter((o) => !o.disabled), [orgs]);
  const foundOrgs = useMemo(() => active.filter((o) => !term || `${o.name} ${o.slug}`.toLowerCase().includes(term)), [active, term]);
  const foundWebinars = useMemo(
    () => (webinars || []).filter((w) => term && `${w.title} ${w.host} ${w.orgName} ${w.eventName} ${w.description}`.toLowerCase().includes(term)),
    [webinars, term],
  );

  const open = (o, to) => { chooseOrg(o.id); location.hash = to; };
  const manage = (w) => { chooseOrg(w.orgId); location.hash = "#/admin"; };

  if (error) return <p className="error">{error}</p>;
  if (!orgs || !webinars) return <p className="muted">Loading…</p>;

  const live = webinars.filter((w) => w.status === "live").length;

  return (
    <section>
      <h1>Overview</h1>
      <ul className="stats">
        <li><b>{active.length}</b> active organisations</li>
        <li><b>{webinars.length}</b> webinars</li>
        <li><b>{live}</b> live now</li>
      </ul>

      <label className="search">
        <span className="sr">Search organisations and webinars</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search organisations or webinars…" autoComplete="off" />
      </label>

      {term && (
        <>
          <h2 className="section">Webinars matching “{q.trim()}”</h2>
          {foundWebinars.length === 0 ? <p className="muted">No webinars match.</p> : (
            <ul className="admin-list">
              {foundWebinars.map((w) => (
                <li key={w.id} className="card row-card">
                  <div>
                    <StatusBadge status={w.status} />
                    <h3>{w.title}</h3>
                    <p className="muted small"><span className="org-tag" style={{ margin: 0 }}>{w.orgName}</span>{w.eventName && ` › ${w.eventName}`} · {fmtDate(w.startsAt)}{w.host && ` · ${w.host}`}</p>
                  </div>
                  <div className="btns">
                    <a className="btn small ghost" href={`#/w/${w.id}`}>Open page</a>
                    <button className="btn small" onClick={() => manage(w)}>Manage</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <h2 className="section">{term ? "Organisations matching" : "Active organisations"}</h2>
      {foundOrgs.length === 0 ? (
        <p className="muted">{active.length === 0 ? "No organisations yet. Create the first from the Organisations page." : "No organisations match."}</p>
      ) : (
        <div className="grid">
          {foundOrgs.map((o) => (
            <div key={o.id} className="card org-card">
              <h3>{o.name} {o.live > 0 && <span className="badge live">{o.live} live</span>}</h3>
              <p className="muted small">{o.webinars} webinars · {o.users} users · {o.registrations} registrations</p>
              <div className="btns">
                <button className="btn small" onClick={() => open(o, "#/admin")}>Events</button>
                <button className="btn small ghost" onClick={() => open(o, "#/admin/users")}>Accounts</button>
                <a className="btn small ghost" href={`#/o/${o.slug}`}>Public page</a>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
