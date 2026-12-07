import { useEffect, useMemo, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import { StatusBadge } from "./Home.jsx";
import Login from "./Login.jsx";

const cell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
};

/** Data Hub: the registration information captured for each show (webinar), stored and viewed per show. */
export default function DataHub({ webinarId }) {
  const { user, can, loading, isPlatform, activeOrg, orgs, events, activeEvent, chooseEvent } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!user) return;
    setData(null);
    if (!activeEvent) return;
    api(`/api/admin/registrations?event=${encodeURIComponent(activeEvent)}`).then(setData).catch((e) => setError(e.message));
  }, [user, activeOrg, activeEvent]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next={webinarId ? `#/admin/data/${webinarId}` : "#/admin/data"} />;
  if (!isPlatform && !can("registrants.view")) return <p className="error">You don't have permission to view registration data.</p>;
  const inOrg = !isPlatform || orgs.some((o) => o.id === activeOrg);
  if (!inOrg) return <section><h1>Data Hub</h1><p className="notice">Choose an organisation in the menu on the left first.</p></section>;
  if (!activeEvent) {
    return (
      <section>
        <h1>Data Hub</h1>
        <p className="notice">Registration data is kept per event. Choose an event to see its shows.</p>
        {events.length === 0 ? <p className="muted">No events yet. <a href="#/admin">Create one first.</a></p> : (
          <ul className="admin-list">{events.map((e) => <li key={e.id} className="card row-card"><div><h3>{e.name}</h3></div><div className="btns"><button className="btn small" onClick={() => chooseEvent(e.id)}>Select</button></div></li>)}</ul>
        )}
      </section>
    );
  }
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;

  const orgName = orgs.find((o) => o.id === activeOrg)?.name;
  const suffix = ` · ${events.find((e) => e.id === activeEvent)?.name || ""}${isPlatform && orgName ? ` (${orgName})` : ""}`;
  return webinarId
    ? <Show data={data} webinarId={webinarId} />
    : <Shows data={data} q={q} setQ={setQ} suffix={suffix} />;
}

function Shows({ data, q, setQ, suffix }) {
  const stats = useMemo(() => {
    const m = new Map();
    for (const r of data.rows) {
      const s = m.get(r.webinarId) || { count: 0, last: null };
      s.count += 1;
      if (!s.last || r.at > s.last) s.last = r.at;
      m.set(r.webinarId, s);
    }
    return m;
  }, [data]);
  const t = q.trim().toLowerCase();
  const shows = data.webinars
    .filter((w) => (!t || w.title.toLowerCase().includes(t)))
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
  const unique = new Set(data.rows.map((r) => r.email.toLowerCase())).size;

  return (
    <section>
      <h1>Data Hub{suffix}</h1>
      <p className="muted small">The information captured when people register, stored separately for each show.</p>
      <ul className="stats">
        <li><b>{data.rows.length}</b><span>Registrations</span></li>
        <li><b>{unique}</b><span>Unique people</span></li>
        <li><b>{data.webinars.length}</b><span>Shows</span></li>
      </ul>
      <div className="filters">
        <input type="search" placeholder="Search shows…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {shows.length === 0 ? <p className="muted">No shows yet. Registration data appears here once a webinar is created.</p> : (
        <ul className="admin-list">
          {shows.map((w) => {
            const s = stats.get(w.id);
            return (
              <li key={w.id} className="card row-card show-card">
                <div>
                  <StatusBadge status={w.status} />
                  <h3>{w.title}</h3>
                  <p className="muted">{fmtDate(w.startsAt)}</p>
                  <p className="muted small">{s ? `${s.count} registered · latest ${fmtDate(s.last)}` : "No registrations yet"}{w.regFields.length ? ` · ${w.regFields.length} extra question${w.regFields.length > 1 ? "s" : ""}` : ""}</p>
                </div>
                <div className="btns"><a className="btn small" href={`#/admin/data/${w.id}`}>Open data</a></div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Show({ data, webinarId }) {
  const [q, setQ] = useState("");
  const w = data.webinars.find((x) => x.id === webinarId);
  if (!w) return <section><p className="small"><a href="#/admin/data">← Data Hub</a></p><p className="error">That show wasn't found, or you can't view its data.</p></section>;
  const fields = w.regFields;
  const all = data.rows.filter((r) => r.webinarId === w.id);
  const t = q.trim().toLowerCase();
  const rows = all.filter((r) => !t || [r.name, r.email, ...Object.values(r.answers)].some((x) => String(x || "").toLowerCase().includes(t)));

  function exportCsv() {
    const head = ["name", "email", ...fields.map((f) => f.label), "registered_at"];
    const lines = rows.map((r) => [r.name, r.email, ...fields.map((f) => r.answers[f.id] || ""), r.at].map(cell).join(","));
    const url = URL.createObjectURL(new Blob([[head.map(cell).join(","), ...lines].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `data-${w.id}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section>
      <div className="bar">
        <div>
          <p className="small"><a href="#/admin/data">← Data Hub</a></p>
          <h1>{w.title}</h1>
          <p className="muted small">{all.length} registered · {fmtDate(w.startsAt)}</p>
        </div>
        <button className="btn" disabled={!rows.length} onClick={exportCsv}>Export CSV</button>
      </div>
      <div className="filters"><input type="search" placeholder="Search this show's registrations…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {rows.length === 0 ? <p className="muted">{all.length ? "No registrations match." : "Nobody has registered yet."}</p> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Email</th>{fields.map((f) => <th key={f.id}>{f.label}</th>)}<th>Registered</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.email}</td>{fields.map((f) => <td key={f.id}>{r.answers[f.id] || "–"}</td>)}<td>{fmtDate(r.at)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
