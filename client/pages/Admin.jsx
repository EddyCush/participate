import { useEffect, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import { StatusBadge } from "./Home.jsx";
import Login from "./Login.jsx";
import WebinarForm from "./WebinarForm.jsx";
import Events, { eventDates } from "./Events.jsx";

export default function Admin({ eventId }) {
  const { user, can, loading, isPlatform } = useAuth();
  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next={eventId === "all" ? "#/admin/webinars" : eventId ? `#/admin/e/${eventId}` : "#/admin"} />;
  const canCreate = can("webinars.create");
  const canManage = can("webinars.manage_own") || can("webinars.manage_all");
  if (!isPlatform && !canCreate && !canManage) {
    return (
      <section>
        <h1>Events</h1>
        <p className="notice">Your account ({user.role}) can't create or run webinars. Ask an admin to change your role if you need to.</p>
      </section>
    );
  }
  return eventId ? <Console key={eventId} canCreate={canCreate} eventId={eventId} /> : <Events />;
}

function Console({ canCreate, eventId }) {
  const { can, isPlatform, activeOrg, orgs, chooseOrg, activeEvent, chooseEvent } = useAuth();
  const manage = can("webinars.manage_own") || can("webinars.manage_all");
  const inOrg = !isPlatform || orgs.some((o) => o.id === activeOrg);
  const [events, setEvents] = useState([]);
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [registrants, setRegistrants] = useState(null);
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const loose = eventId === "none";
  const all = eventId === "all";
  const event = events.find((e) => e.id === eventId);
  const picked = all ? activeEvent : "";
  useEffect(() => { if (!all && eventId && eventId !== "none") chooseEvent(eventId); }, [eventId]);

  const load = () => Promise.all([api(all ? `/api/admin/webinars?event=${encodeURIComponent(picked || "none-selected")}` : "/api/admin/webinars"), api("/api/admin/events")]).then(([ws, evs]) => { setEvents(evs); setList(ws.filter((w) => (all ? w.eventId === picked : loose ? !w.eventId : w.eventId === eventId))); }).catch((e) => setError(e.message));
  useEffect(() => { setList(null); load(); }, [activeOrg, picked]);

  const act = async (fn) => {
    setError("");
    try { await fn(); await load(); } catch (e) { setError(e.message); }
  };
  const setStatus = (w, status) => act(() => api(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status } }));
  const remove = (w) => confirm(`Delete "${w.title}" and all its registrations, chat and questions?`) && act(() => api(`/api/admin/webinars/${w.id}`, { method: "DELETE" }));

  async function showRegistrants(w) {
    try { setRegistrants({ w, rows: await api(`/api/admin/webinars/${w.id}/registrants`) }); } catch (e) { setError(e.message); }
  }
  async function downloadCsv(w) {
    const res = await fetch(`/api/admin/webinars/${w.id}/registrants.csv`, { credentials: "same-origin" });
    if (!res.ok) return setError("Could not download CSV");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `registrants-${w.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (editing) {
    return (
      <section>
        <p className="small"><a href="#" onClick={(e) => { e.preventDefault(); setEditing(null); }}>← Back to webinars</a></p>
        <h1>Customise · {editing.title}</h1>
        <WebinarForm initial={editing} events={events} onSaved={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} />
      </section>
    );
  }

  if (all && inOrg && !picked) {
    return (
      <section>
        <h1>Webinars</h1>
        <p className="notice">Webinars live inside an event. Choose an event to see and create its webinars.</p>
        {events.length === 0 ? <p className="muted">No events yet. <a href="#/admin">Create one first.</a></p> : (
          <ul className="admin-list">{events.map((e) => <li key={e.id} className="card row-card"><div><h3>{e.name}</h3><p className="muted small">{eventDates(e)}</p></div><div className="btns"><button className="btn small" onClick={() => chooseEvent(e.id)}>Select</button></div></li>)}</ul>
        )}
      </section>
    );
  }

  return (
    <section>
      <div className="bar">
        <div>
          {!all && <p className="small"><a href="#/admin">← Events</a></p>}
          {all && <p className="small"><a href="#/admin">← Change event</a></p>}
          <h1>{all ? (events.find((e) => e.id === picked)?.name ? `Webinars · ${events.find((e) => e.id === picked).name}` : "Webinars") : loose ? "Webinars without an event" : event?.name || "Event"}</h1>
          {event && <p className="muted small">{[isPlatform && event.orgName, eventDates(event)].filter(Boolean).join(" · ")}</p>}
        </div>
        {canCreate && (inOrg ? <button className="btn" onClick={() => setCreating((v) => !v)}>{creating ? "Close" : "+ Create webinar"}</button> : <select className="org-switch" value="" onChange={(e) => e.target.value && chooseOrg(e.target.value)} aria-label="Choose an organisation"><option value="">Choose organisation to create a webinar in…</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>)}
      </div>
      {event?.description && <p className="desc">{event.description}</p>}
      {error && <p className="error">{error}</p>}

      {canCreate && creating && inOrg && <WebinarForm eventId={loose ? null : all ? picked || null : eventId} events={events} onSaved={() => { setCreating(false); load(); }} onCancel={() => setCreating(false)} />}
      {canCreate && !inOrg && <p className="notice">Webinars belong to an organisation. Choose one to create a webinar for it.</p>}

      {!list ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">{all ? "No webinars yet." : "No webinars in this event yet."}{canCreate && inOrg && " Use “Create webinar” to add the first."}</p> : (
        <ul className="admin-list">
          {list.map((w) => (
            <li key={w.id} className="card row-card">
              <div>
                <StatusBadge status={w.status} />
                <h3>{w.title}</h3>
                {isPlatform && <p className="org-tag">{w.orgName}</p>}
                {all && w.eventName && <p className="muted small">Event: {w.eventName}</p>}
                <p className="muted">{fmtDate(w.startsAt)} · {w.registered} registered</p>
                <p className="muted small">Public link: <a href={`#/w/${w.id}`}>{location.origin}/#/w/{w.id}</a></p>
              </div>
              <div className="btns">
                {manage && w.status === "scheduled" && <button className="btn small" onClick={() => setStatus(w, "live")}>Go live</button>}
                {manage && w.status === "live" && <button className="btn small danger" onClick={() => setStatus(w, "ended")}>End webinar</button>}
                {manage && w.status === "ended" && <button className="btn small ghost" onClick={() => setStatus(w, "scheduled")}>Reopen</button>}
                <a className="btn small ghost" href={`#/w/${w.id}`}>Public page</a>
                <a className="btn small ghost" href={`#/room/${w.id}`}>Open room</a>
                {can("registrants.view") && <button className="btn small ghost" onClick={() => showRegistrants(w)}>Registrants</button>}
                {can("registrants.view") && <button className="btn small ghost" onClick={() => downloadCsv(w)}>CSV</button>}
                {manage && <button className="btn small ghost" onClick={() => setEditing(w)}>Customise</button>}
                {manage && <button className="btn small ghost" onClick={() => remove(w)}>Delete</button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {registrants && (
        <div className="modal" onClick={() => setRegistrants(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <h3>Registrants · {registrants.w.title}</h3>
            {registrants.rows.length === 0 ? <p className="muted">Nobody yet.</p> : (
              <table>
                <thead><tr><th>First name</th><th>Last name</th><th>Email</th><th>Registered</th></tr></thead>
                <tbody>{registrants.rows.map((r, i) => <tr key={i}><td>{r.firstName}</td><td>{r.lastName || "–"}</td><td>{r.email}</td><td>{fmtDate(r.at)}</td></tr>)}</tbody>
              </table>
            )}
            <button className="btn small" onClick={() => setRegistrants(null)}>Close</button>
          </div>
        </div>
      )}
    </section>
  );
}
