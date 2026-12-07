import { useEffect, useState } from "react";
import { api, adminToken, storage, fmtDate } from "../api.js";
import { StatusBadge } from "./Home.jsx";

export default function Admin() {
  const [token, setToken] = useState(adminToken());
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  async function login(e) {
    e.preventDefault();
    try {
      await api("/api/admin/check", { admin: input });
      storage.set("adminToken", input);
      setToken(input);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  if (!token)
    return (
      <form className="form narrow" onSubmit={login}>
        <h1>Host console</h1>
        <label>Admin token<input type="password" value={input} onChange={(e) => setInput(e.target.value)} required autoFocus /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn">Sign in</button>
      </form>
    );

  return <Console token={token} signOut={() => { storage.del("adminToken"); setToken(null); }} />;
}

const toLocalInput = (iso) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function Console({ token, signOut }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [registrants, setRegistrants] = useState(null);

  const load = () =>
    api("/api/admin/webinars", { admin: token })
      .then(setList)
      .catch((e) => {
        if (/token/i.test(e.message)) signOut();
        else setError(e.message);
      });
  useEffect(() => { load(); }, []);

  const act = async (fn) => {
    setError("");
    try { await fn(); await load(); } catch (e) { setError(e.message); }
  };
  const setStatus = (w, status) => act(() => api(`/api/admin/webinars/${w.id}`, { method: "PATCH", body: { status }, admin: token }));
  const remove = (w) => confirm(`Delete "${w.title}" and all its registrations, chat and questions?`) && act(() => api(`/api/admin/webinars/${w.id}`, { method: "DELETE", admin: token }));

  async function showRegistrants(w) {
    try { setRegistrants({ w, rows: await api(`/api/admin/webinars/${w.id}/registrants`, { admin: token }) }); } catch (e) { setError(e.message); }
  }
  async function downloadCsv(w) {
    const res = await fetch(`/api/admin/webinars/${w.id}/registrants.csv`, { headers: { Authorization: `Bearer ${token}` } });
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
        <button className="btn ghost small" onClick={signOut}>Sign out</button>
      </div>
      {error && <p className="error">{error}</p>}

      <WebinarForm token={token} onSaved={load} />

      <h2 className="section">Your webinars</h2>
      {!list ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">No webinars yet.</p> : (
        <ul className="admin-list">
          {list.map((w) => (
            <li key={w.id} className="card row-card">
              <div>
                <StatusBadge status={w.status} />
                <h3>{w.title}</h3>
                <p className="muted">{fmtDate(w.startsAt)} · {w.registered} registered</p>
                <p className="muted small">Public page: <code>#/w/{w.id}</code></p>
              </div>
              <div className="btns">
                {w.status === "scheduled" && <button className="btn small" onClick={() => setStatus(w, "live")}>Go live</button>}
                {w.status === "live" && <button className="btn small danger" onClick={() => setStatus(w, "ended")}>End webinar</button>}
                {w.status === "ended" && <button className="btn small ghost" onClick={() => setStatus(w, "scheduled")}>Reopen</button>}
                <a className="btn small ghost" href={`#/room/${w.id}`}>Open room</a>
                <button className="btn small ghost" onClick={() => showRegistrants(w)}>Registrants</button>
                <button className="btn small ghost" onClick={() => downloadCsv(w)}>CSV</button>
                <button className="btn small ghost" onClick={() => remove(w)}>Delete</button>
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

function WebinarForm({ token, onSaved }) {
  const empty = { title: "", description: "", host: "", startsAt: toLocalInput(new Date(Date.now() + 86400000)), streamUrl: "", streamMode: "embed" };
  const [cfg, setCfg] = useState({ livekit: false, email: false });
  useEffect(() => { api("/api/config").then(setCfg).catch(() => {}); }, []);
  const [f, setF] = useState(empty);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    try {
      setErr("");
      await api("/api/admin/webinars", { method: "POST", admin: token, body: { ...f, startsAt: new Date(f.startsAt).toISOString() } });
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
          <option value="livekit" disabled={!cfg.livekit}>Broadcast from this browser{cfg.livekit ? "" : " (not configured on this server)"}</option>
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
      <p className="hint">Email reminders: {cfg.email ? "on" : "off (not configured on this server)"}</p>
      {err && <p className="error">{err}</p>}
      <button className="btn">Create webinar</button>
    </form>
  );
}
