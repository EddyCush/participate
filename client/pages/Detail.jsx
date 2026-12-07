import { useEffect, useState } from "react";
import { api, fmtDate, attendeeToken, storage } from "../api.js";
import { StatusBadge } from "./Home.jsx";

export default function Detail({ id }) {
  const [w, setW] = useState(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [registered, setRegistered] = useState(!!attendeeToken(id));

  useEffect(() => {
    api(`/api/webinars/${id}`).then(setW).catch((e) => setError(e.message));
  }, [id]);

  async function register(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api(`/api/webinars/${id}/register`, { method: "POST", body: { name, email } });
      storage.set(`attendee:${id}`, r.token);
      setRegistered(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!w) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;

  return (
    <section className="detail">
      <StatusBadge status={w.status} />
      <h1>{w.title}</h1>
      <p className="muted">{fmtDate(w.startsAt)}{w.host && ` · Hosted by ${w.host}`} · {w.registered} registered</p>
      <p className="desc">{w.description}</p>

      {w.status === "ended" ? (
        <p className="notice">This webinar has ended.</p>
      ) : registered ? (
        <div className="notice ok">
          <p>You're registered.{w.status === "live" ? " The webinar is live now." : " The room opens when the host goes live."}</p>
          <a className="btn" href={`#/room/${id}`}>{w.status === "live" ? "Join now" : "Open waiting room"}</a>
        </div>
      ) : (
        <form className="form" onSubmit={register}>
          <h2>Register</h2>
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" /></label>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={120} autoComplete="email" /></label>
          {error && <p className="error">{error}</p>}
          <button className="btn" disabled={busy}>{busy ? "Registering…" : "Save my seat"}</button>
        </form>
      )}
    </section>
  );
}
