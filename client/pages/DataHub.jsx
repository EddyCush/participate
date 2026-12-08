import { useEffect, useMemo, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

const cell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
};

/** Data Hub: the registration database for the active event. It always opens on the table, even when empty. */
export default function DataHub({ webinarId }) {
  const { user, can, loading, isPlatform, activeOrg, orgs, events, activeEvent, chooseEvent } = useAuth();
  const [data, setData] = useState({ rows: [], webinars: [] });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [show, setShow] = useState(webinarId || "");
  const inOrg = !isPlatform || orgs.some((o) => o.id === activeOrg);

  // Open on the first event when none has been chosen yet.
  useEffect(() => { if (!activeEvent && events.length) chooseEvent(events[0].id); }, [activeEvent, events]);

  useEffect(() => {
    setShow(webinarId || "");
    setQ("");
    if (!user || !activeEvent) { setData({ rows: [], webinars: [] }); setReady(true); return; }
    setReady(false);
    api(`/api/admin/registrations?event=${encodeURIComponent(activeEvent)}`)
      .then((d) => { setData(d); setError(""); })
      .catch((e) => setError(e.message))
      .finally(() => setReady(true));
  }, [user, activeOrg, activeEvent, webinarId]);

  // Columns follow the registration form: first name, last name, each question, then email and show.
  const byWebinar = useMemo(() => new Map(data.webinars.map((w) => [w.id, w])), [data]);
  const columns = useMemo(() => {
    const seen = new Map();
    for (const w of data.webinars) {
      if (show && w.id !== show) continue;
      for (const f of w.regFields) if (!seen.has(f.label.toLowerCase())) seen.set(f.label.toLowerCase(), f.label);
    }
    return [...seen.values()];
  }, [data, show]);
  const split = (n) => { const p = String(n || "").trim().split(/\s+/); return [p[0] || "", p.slice(1).join(" ")]; };
  const answer = (r, label) => {
    const f = byWebinar.get(r.webinarId)?.regFields.find((x) => x.label.toLowerCase() === label.toLowerCase());
    return (f && r.answers[f.id]) || "";
  };
  const line = (r) => [...split(r.name), ...columns.map((c) => answer(r, c)), r.email, r.webinar, r.at];
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.rows.filter((r) => (!show || r.webinarId === show) && (!t || [r.name, r.email, r.webinar, ...Object.values(r.answers || {})].some((x) => String(x || "").toLowerCase().includes(t))));
  }, [data, q, show]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/data" />;
  if (!isPlatform && !can("registrants.view")) return <p className="error">You don't have permission to view registration data.</p>;

  const ev = events.find((e) => e.id === activeEvent);
  const orgName = orgs.find((o) => o.id === activeOrg)?.name;
  const unique = new Set(rows.map((r) => r.email.toLowerCase())).size;

  function exportCsv() {
    const head = ["First name", "Last name", ...columns, "Email", "Show", "Registered"];
    const lines = rows.map((r) => line(r).map(cell).join(","));
    const url = URL.createObjectURL(new Blob([[head.map(cell).join(","), ...lines].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `data-hub-${(ev?.name || "event").replace(/[^\w-]+/g, "-")}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section>
      <div className="bar">
        <div>
          <h1>Data Hub{ev ? ` · ${ev.name}` : ""}</h1>
          <p className="muted small">{inOrg ? (ev ? `Registration data for ${ev.name}${isPlatform && orgName ? ` (${orgName})` : ""}.` : "Create an event and the registration data for its shows will appear here.") : "Choose an organisation in the menu on the left to see its data."}</p>
        </div>
        <button className="btn" disabled={!rows.length} onClick={exportCsv}>Export CSV</button>
      </div>
      {error && <p className="error">{error}</p>}
      <ul className="stats">
        <li><b>{rows.length}</b><span>Registrations</span></li>
        <li><b>{unique}</b><span>Unique people</span></li>
        <li><b>{data.webinars.length}</b><span>Shows in this event</span></li>
      </ul>
      <div className="filters">
        <input type="search" placeholder="Search registrations…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show"><option value="">All shows</option>{data.webinars.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}</select>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>First name</th><th>Last name</th>{columns.map((c) => <th key={c}>{c}</th>)}<th>Email</th><th>Show</th><th>Registered</th></tr></thead>
          <tbody>
            {rows.map((r, i) => { const [fn, ln] = split(r.name); return <tr key={i}><td>{fn}</td><td>{ln || "–"}</td>{columns.map((c) => <td key={c}>{answer(r, c) || "–"}</td>)}<td>{r.email}</td><td>{r.webinar}</td><td>{fmtDate(r.at)}</td></tr>; })}
            {rows.length === 0 && <tr><td colSpan={5 + columns.length} className="muted">{!ready ? "Loading…" : data.rows.length ? "No registrations match." : "No registrations yet."}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
