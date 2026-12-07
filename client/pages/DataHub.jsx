import { useEffect, useMemo, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

const cell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
};

/** Data Hub: all registration information collected across the organisation's webinars, in one place. */
export default function DataHub() {
  const { user, can, loading, isPlatform, activeOrg, orgs } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [eventId, setEventId] = useState("");
  const [webinarId, setWebinarId] = useState("");
  const [events, setEvents] = useState([]);

  useEffect(() => {
    if (!user) return;
    setData(null);
    Promise.all([api("/api/admin/registrations"), api("/api/admin/events").catch(() => [])])
      .then(([d, ev]) => { setData(d); setEvents(ev); setEventId(""); setWebinarId(""); })
      .catch((e) => setError(e.message));
  }, [user, activeOrg]);

  const rows = useMemo(() => {
    if (!data) return [];
    const t = q.trim().toLowerCase();
    return data.rows.filter((r) => (!eventId || r.eventId === eventId) && (!webinarId || r.webinarId === webinarId) && (!t || [r.name, r.email, r.webinar, r.event, r.org].some((x) => String(x || "").toLowerCase().includes(t))));
  }, [data, q, eventId, webinarId]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/data" />;
  if (!isPlatform && !can("registrants.view")) return <p className="error">You don't have permission to view registration data.</p>;

  const webinars = (data?.webinars || []).filter((w) => !eventId || w.eventId === eventId);
  const unique = new Set(rows.map((r) => r.email.toLowerCase())).size;
  const orgName = orgs.find((o) => o.id === activeOrg)?.name;

  function exportCsv() {
    const head = ["name", "email", "webinar", "event", ...(isPlatform ? ["organisation"] : []), "registered_at"];
    const lines = rows.map((r) => [r.name, r.email, r.webinar, r.event, ...(isPlatform ? [r.org] : []), r.at].map(cell).join(","));
    const url = URL.createObjectURL(new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "participate-data-hub.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section>
      <div className="bar">
        <div>
          <h1>Data Hub{isPlatform ? ` · ${orgName || "all organisations"}` : ""}</h1>
          <p className="muted small">Everyone who has registered for your webinars, in one place.</p>
        </div>
        <button className="btn" disabled={!rows.length} onClick={exportCsv}>Export CSV</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <ul className="stats">
            <li><b>{rows.length}</b><span>Registrations</span></li>
            <li><b>{unique}</b><span>Unique people</span></li>
            <li><b>{new Set(rows.map((r) => r.webinarId)).size}</b><span>Webinars</span></li>
          </ul>
          <div className="filters">
            <input type="search" placeholder="Search name, email or webinar…" value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={eventId} onChange={(e) => { setEventId(e.target.value); setWebinarId(""); }}><option value="">All events</option>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
            <select value={webinarId} onChange={(e) => setWebinarId(e.target.value)}><option value="">All webinars</option>{webinars.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}</select>
          </div>
          {rows.length === 0 ? <p className="muted">No registrations match.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Webinar</th><th>Event</th>{isPlatform && <th>Organisation</th>}<th>Registered</th></tr></thead>
                <tbody>{rows.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.email}</td><td>{r.webinar}</td><td>{r.event || "–"}</td>{isPlatform && <td>{r.org}</td>}<td>{fmtDate(r.at)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
