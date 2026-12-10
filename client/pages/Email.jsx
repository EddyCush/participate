import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

/** Write to the people registered for the selected event, or for one of its webinars. */
export default function Email() {
  const { user, can, loading, isPlatform, activeEvent, events } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [info, setInfo] = useState(null);
  const [audience, setAudience] = useState("all");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [includeLink, setIncludeLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const load = () => ev && api(`/api/admin/events/${ev.id}/email`).then(setInfo).catch((e) => setError(e.message));
  useEffect(() => { setInfo(null); setDone(""); setError(""); setAudience("all"); load(); }, [activeEvent]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/email" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to send email.</p>;
  if (!ev) return <section><h1>Email</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const count = info?.audiences.find((a) => a.id === audience)?.count ?? 0;
  async function send(e) {
    e.preventDefault();
    if (!window.confirm(`Send this email to ${count} ${count === 1 ? "person" : "people"}? It can't be recalled.`)) return;
    setBusy(true); setError(""); setDone("");
    try {
      const r = await api(`/api/admin/events/${ev.id}/email`, { method: "POST", body: { audience, subject, body, includeLink } });
      setDone(`Sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}.`);
      setSubject(""); setBody(""); load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <section className="stack">
      <p className="small"><a href="#/admin">← Events</a></p>
      <h1>Communication · Email</h1>
      <p className="muted small">Write to the people registered for <b>{ev.name}</b>. Type {"{name}"} to greet each person by their first name.</p>
      {info && !info.configured && <p className="notice">Email isn't switched on for this system yet, so messages can't be sent. You can still write a draft here.</p>}
      <form className="card stack" onSubmit={send}>
        <label>Send to
          <select value={audience} onChange={(e) => setAudience(e.target.value)}>
            {(info?.audiences || [{ id: "all", label: "Everyone registered for this event", count: 0 }]).map((a) => <option key={a.id} value={a.id}>{a.label} ({a.count})</option>)}
          </select>
        </label>
        <label>Subject<input value={subject} maxLength={150} onChange={(e) => setSubject(e.target.value)} required /></label>
        <label>Message<textarea rows={9} value={body} maxLength={8000} onChange={(e) => setBody(e.target.value)} placeholder={"Hi {name},\n\n"} required /></label>
        <label className="check"><input type="checkbox" checked={includeLink} onChange={(e) => setIncludeLink(e.target.checked)} /> Add each person's own join link at the end</label>
        {error && <p className="error">{error}</p>}
        {done && <p className="notice">{done}</p>}
        <div><button className="btn" disabled={busy || !info?.configured || !count}>{busy ? "Sending…" : `Send to ${count}`}</button></div>
      </form>
      {info?.log?.length > 0 && (
        <div className="card stack">
          <h2>Sent so far</h2>
          <table><thead><tr><th>When</th><th>Subject</th><th>To</th><th>People</th></tr></thead><tbody>
            {info.log.map((l) => <tr key={l.id}><td>{new Date(l.at).toLocaleString("en-GB")}</td><td>{l.subject}</td><td>{l.audience}</td><td>{l.count}</td></tr>)}
          </tbody></table>
        </div>
      )}
    </section>
  );
}
