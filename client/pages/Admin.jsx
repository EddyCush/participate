import { useEffect, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import { StatusBadge } from "./Home.jsx";
import Login from "./Login.jsx";

const toLocalInput = (iso) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export default function Admin() {
  const { user, can, loading, isPlatform } = useAuth();
  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin" />;
  const canCreate = can("webinars.create");
  const canManage = can("webinars.manage_own") || can("webinars.manage_all");
  if (!isPlatform && !canCreate && !canManage) {
    return (
      <section>
        <h1>Host console</h1>
        <p className="notice">Your account ({user.role}) can't create or run webinars. Ask an admin to change your role if you need to.</p>
      </section>
    );
  }
  return <Console canCreate={canCreate} />;
}

function Console({ canCreate }) {
  const { can, isPlatform, activeOrg, orgs } = useAuth();
  const manage = can("webinars.manage_own") || can("webinars.manage_all");
  const inOrg = !isPlatform || orgs.some((o) => o.id === activeOrg);
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [registrants, setRegistrants] = useState(null);

  const load = () => api("/api/admin/webinars").then(setList).catch((e) => setError(e.message));
  useEffect(() => { setList(null); load(); }, [activeOrg]);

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

  return (
    <section>
      <div className="bar">
        <h1>Host console</h1>
        {(can("users.manage") || isPlatform) && inOrg && <a className="btn ghost small" href="#/admin/users">Users and permissions</a>}
      </div>
      {error && <p className="error">{error}</p>}

      {canCreate && inOrg && <WebinarForm onSaved={load} />}
      {canCreate && !inOrg && <p className="notice">Choose an organization in the menu at the top to schedule a webinar for it.</p>}

      <h2 className="section">{isPlatform ? (inOrg ? "Webinars in this organization" : "Webinars in every organization") : "Your webinars"}</h2>
      {!list ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">No webinars yet.</p> : (
        <ul className="admin-list">
          {list.map((w) => (
            <li key={w.id} className="card row-card">
              <div>
                <StatusBadge status={w.status} />
                <h3>{w.title}</h3>
                {isPlatform && <p className="org-tag">{w.orgName}</p>}
                <p className="muted">{fmtDate(w.startsAt)} · {w.registered} registered</p>
                <p className="muted small">Public page: <code>#/w/{w.id}</code></p>
              </div>
              <div className="btns">
                {manage && w.status === "scheduled" && <button className="btn small" onClick={() => setStatus(w, "live")}>Go live</button>}
                {manage && w.status === "live" && <button className="btn small danger" onClick={() => setStatus(w, "ended")}>End webinar</button>}
                {manage && w.status === "ended" && <button className="btn small ghost" onClick={() => setStatus(w, "scheduled")}>Reopen</button>}
                <a className="btn small ghost" href={`#/room/${w.id}`}>Open room</a>
                {can("registrants.view") && <button className="btn small ghost" onClick={() => showRegistrants(w)}>Registrants</button>}
                {can("registrants.view") && <button className="btn small ghost" onClick={() => downloadCsv(w)}>CSV</button>}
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
                <thead><tr><th>Name</th><th>Email</th><th>Registered</th></tr></thead>
                <tbody>{registrants.rows.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.email}</td><td>{fmtDate(r.at)}</td></tr>)}</tbody>
              </table>
            )}
            <button className="btn small" onClick={() => setRegistrants(null)}>Close</button>
          </div>
        </div>
      )}
    </section>
  );
}

function WebinarForm({ onSaved }) {
  const { config, can, user } = useAuth();
  const empty = { title: "", description: "", host: user?.name || "", startsAt: toLocalInput(new Date(Date.now() + 86400000)), streamUrl: "", streamMode: "embed" };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const canBroadcast = config.livekit && can("stream.broadcast");

  async function submit(e) {
    e.preventDefault();
    try {
      setErr("");
      await api("/api/admin/webinars", { method: "POST", body: { ...f, startsAt: new Date(f.startsAt).toISOString() } });
      setF(empty);
      onSaved();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <h2>Schedule a webinar</h2>
      <label>Title<input value={f.title} onChange={set("title")} required maxLength={120} /></label>
      <label>Host name<input value={f.host} onChange={set("host")} maxLength={80} /></label>
      <label>Starts<input type="datetime-local" value={f.startsAt} onChange={set("startsAt")} required /></label>
      <label>Description<textarea value={f.description} onChange={set("description")} rows={3} maxLength={2000} /></label>
      <label>
        How will you present?
        <select value={f.streamMode} onChange={set("streamMode")}>
          <option value="embed">Embed a YouTube / Vimeo stream</option>
          <option value="livekit" disabled={!canBroadcast}>Broadcast from this browser{canBroadcast ? "" : config.livekit ? " (your role can't broadcast)" : " (not configured on this server)"}</option>
        </select>
      </label>
      {f.streamMode === "embed" ? (
        <label>
          Stream embed URL (https)
          <input value={f.streamUrl} onChange={set("streamUrl")} placeholder="https://www.youtube.com/embed/VIDEO_ID" />
          <span className="hint">Use the embed link from YouTube Live, Vimeo, etc. Shown to attendees only while live.</span>
        </label>
      ) : (
        <p className="hint">After you click Go live, open the room and use Start camera / Share screen. Attendees watch in their browser.</p>
      )}
      <p className="hint">Email reminders: {config.email ? "on" : "off (not configured on this server)"}</p>
      {err && <p className="error">{err}</p>}
      <button className="btn">Create webinar</button>
    </form>
  );
}
