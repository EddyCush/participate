import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const fmtDay = (d) => (d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
export const eventDates = (e) => (e.startsOn && e.endsOn && e.endsOn !== e.startsOn ? `${fmtDay(e.startsOn)} – ${fmtDay(e.endsOn)}` : fmtDay(e.startsOn || e.endsOn));

/** Layer 3: the events inside the chosen organisation. Each event holds its own webinars. */
export default function Events() {
  const { can, isPlatform, activeOrg, orgs, chooseOrg, reloadEvents, activeEvent } = useAuth();
  const inOrg = !isPlatform || orgs.some((o) => o.id === activeOrg);
  const orgName = orgs.find((o) => o.id === activeOrg)?.name;
  const canManage = can("events.manage");
  const [list, setList] = useState(null);
  const [loose, setLoose] = useState(0);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null); // null | {} (new) | event (edit)

  const load = async () => {
    try {
      const [ev, ws] = await Promise.all([api("/api/admin/events"), api("/api/admin/webinars")]);
      setList(ev);
      reloadEvents();
      setLoose(ws.filter((w) => !w.eventId).length);
    } catch (e) {
      setError(e.message);
    }
  };
  useEffect(() => { setList(null); load(); }, [activeOrg]);

  const remove = async (e) => {
    if (!confirm(`Delete the event "${e.name}"? Its webinars are kept, but no longer grouped.`)) return;
    try { await api(`/api/admin/events/${e.id}`, { method: "DELETE" }); load(); } catch (err) { setError(err.message); }
  };

  return (
    <section>
      <div className="bar">
        <h1>Events{isPlatform ? ` · ${inOrg ? orgName : "all organisations"}` : ""}</h1>
        {canManage && (inOrg ? <button className="btn" onClick={() => setForm(form ? null : {})}>{form ? "Close" : "+ Create event"}</button> : <select className="org-switch" value="" onChange={(e) => e.target.value && chooseOrg(e.target.value)} aria-label="Choose an organisation"><option value="">Choose organisation to create an event in…</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>)}
      </div>
      {error && <p className="error">{error}</p>}
      {canManage && !inOrg && <p className="notice">Events belong to an organisation. Choose one to create an event for it.</p>}
      {form && inOrg && <EventForm initial={form.id ? form : null} onSaved={() => { setForm(null); load(); }} onCancel={() => setForm(null)} />}

      {!list ? <p className="muted">Loading…</p> : (
        <>
          {list.length === 0 && loose === 0 && <p className="muted">No events yet.{canManage && inOrg && " Use “Create event” to add the first, then add webinars inside it."}</p>}
          <div className="grid">
            {list.map((e) => (
              <div key={e.id} className="card org-card">
                <h3>{e.name} {e.id === activeEvent && <span className="badge">Selected</span>} {e.live > 0 && <span className="badge live">{e.live} live</span>}</h3>
                {isPlatform && <p className="org-tag" style={{ margin: 0 }}>{e.orgName}</p>}
                <p className="muted small">{[eventDates(e), `${e.webinars} webinar${e.webinars === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
                {e.description && <p className="clamp small">{e.description}</p>}
                <div className="btns">
                  <a className="btn small" href={`#/admin/e/${e.id}`}>Open</a>
                  {canManage && <button className="btn small ghost" onClick={() => { setForm(e); scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>}
                  {canManage && <button className="btn small ghost" onClick={() => remove(e)}>Delete</button>}
                </div>
              </div>
            ))}
            {loose > 0 && (
              <div className="card org-card">
                <h3>Webinars without an event</h3>
                <p className="muted small">{loose} webinar{loose === 1 ? "" : "s"} created before events existed, or ungrouped.</p>
                <div className="btns"><a className="btn small ghost" href="#/admin/e/none">Open</a></div>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function EventForm({ initial, onSaved, onCancel }) {
  const editing = !!initial;
  const [f, setF] = useState({ name: initial?.name || "", description: initial?.description || "", startsOn: initial?.startsOn || "", endsOn: initial?.endsOn || "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api(editing ? `/api/admin/events/${initial.id}` : "/api/admin/events", { method: editing ? "PATCH" : "POST", body: f });
      onSaved();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      <h2>{editing ? `Edit ${initial.name}` : "Create an event"}</h2>
      <label>Event name<input value={f.name} onChange={set("name")} required maxLength={120} /></label>
      <div className="two-col">
        <label>Starts<input type="date" value={f.startsOn} onChange={set("startsOn")} /></label>
        <label>Ends<input type="date" value={f.endsOn} onChange={set("endsOn")} /></label>
      </div>
      <label>Description<textarea value={f.description} onChange={set("description")} rows={3} maxLength={2000} /></label>
      {err && <p className="error">{err}</p>}
      <div className="btns">
        <button className="btn" disabled={busy}>{busy ? "Saving…" : editing ? "Save event" : "Create event"}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Public page for one event: its details and webinars. */
export function PublicEvent({ id }) {
  const [ev, setEv] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/api/events/${id}`).then(setEv).catch((e) => setError(e.message)); }, [id]);
  if (error) return <p className="error">{error}</p>;
  if (!ev) return <p className="muted">Loading…</p>;
  return (
    <section>
      <p className="org-line"><a href={`#/o/${ev.orgSlug}`}>{ev.orgName}</a></p>
      <h1>{ev.name}</h1>
      <p className="muted">{eventDates(ev)}</p>
      {ev.description && <p className="desc">{ev.description}</p>}
      <h2 className="section">Webinars</h2>
      {ev.webinars.length === 0 ? <p className="muted">No webinars yet.</p> : (
        <ul className="admin-list">
          {ev.webinars.map((w) => (
            <li key={w.id}><a className="card" href={`#/w/${w.id}`}><b>{w.title}</b><br /><span className="muted">{new Date(w.startsAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{w.host && ` · ${w.host}`}</span></a></li>
          ))}
        </ul>
      )}
    </section>
  );
}
