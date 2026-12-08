import { useEffect, useState } from "react";
import { api, fmtDate, attendeeToken, storage } from "../api.js";
import { StatusBadge } from "./Home.jsx";
import { useAuth } from "../auth.jsx";

export default function Detail({ id }) {
  const { user, orgs } = useAuth();
  const [w, setW] = useState(null);
  const [error, setError] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [registered, setRegistered] = useState(!!attendeeToken(id));

  useEffect(() => {
    api(`/api/webinars/${id}`).then(setW).catch((e) => setError(e.message));
  }, [id]);

  const [answers, setAnswers] = useState({});
  const setA = (id, v) => setAnswers({ ...answers, [id]: v });
  const extra = (w?.regFields || []).map((f) => (
    <label key={f.id}>{f.label}{f.required ? "" : " (optional)"}
      {f.type === "choice" ? <select value={answers[f.id] || ""} onChange={(e) => setA(f.id, e.target.value)} required={f.required}><option value="">Choose…</option>{(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}</select>
        : f.type === "longtext" ? <textarea rows={3} value={answers[f.id] || ""} onChange={(e) => setA(f.id, e.target.value)} required={f.required} maxLength={300} />
        : <input value={answers[f.id] || ""} onChange={(e) => setA(f.id, e.target.value)} required={f.required} maxLength={300} />}
    </label>
  ));

  async function register(e) {
    e?.preventDefault?.();
    setBusy(true);
    setError("");
    try {
      const r = await api(`/api/webinars/${id}/register`, { method: "POST", body: user ? { answers } : { firstName, lastName, email, answers } });
      if (r.token) storage.set(`attendee:${id}`, r.token);
      setRegistered(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!w) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;

  return (
    <section className="detail" style={w.accent ? { "--accent": w.accent, "--accent-2": w.accent } : undefined}>
      {w.coverUrl && <img className="cover" src={w.coverUrl} alt="" referrerPolicy="no-referrer" />}
      <p className="org-line"><a href={`#/o/${w.orgSlug}`}>{w.orgName}</a>{w.eventName && <> › <a href={`#/e/${w.eventId}`}>{w.eventName}</a></>}</p>
      <StatusBadge status={w.status} />
      <h1>{w.title}</h1>
      <p className="muted">{fmtDate(w.startsAt)}{w.host && ` · Hosted by ${w.host}`} {w.registered !== null && ` · ${w.registered} registered`}{w.spotsLeft !== null && w.status !== "ended" && ` · ${w.spotsLeft} spots left`}</p>
      <p className="desc">{w.description}</p>
      {w.agenda && (
        <div className="agenda">
          <h2>Agenda</h2>
          <ul className="plain">{w.agenda.split("\n").filter((l) => l.trim()).map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}

      {w.status === "ended" ? (
        <div className="notice">
          <p>{w.thankYouMessage || "This webinar has ended."}</p>
          {w.replayUrl && <a className="btn" href={w.replayUrl} target="_blank" rel="noopener noreferrer">Watch the replay</a>}
        </div>
      ) : !registered && !w.registrationOpen ? (
        <p className="notice">Registration for this webinar is closed.</p>
      ) : !registered && w.spotsLeft === 0 ? (
        <p className="notice">This webinar is full.</p>
      ) : registered ? (
        <div className="notice ok">
          <p>You're registered.{w.status === "live" ? " The webinar is live now." : " The room opens when the host goes live."}</p>
          <a className="btn" href={`#/room/${id}`}>{w.status === "live" ? "Join now" : "Open waiting room"}</a>
        </div>
      ) : user ? (
        <div className="form">
          <h2>Register</h2>
          <p className="muted">You'll be registered as <b>{user.name}</b> ({user.email}).</p>
          {extra}
          {error && <p className="error">{error}</p>}
          <button className="btn" disabled={busy} onClick={register}>{busy ? "Registering…" : "Save my seat"}</button>
        </div>
      ) : (orgs.find((o) => o.id === w.orgId)?.allowGuestRegistration ?? true) ? (
        <form className="form" onSubmit={register}>
          <h2>Register</h2>
          <label>First name<input value={firstName} onChange={(e) => setFirstName(e.target.value)} required maxLength={40} autoComplete="given-name" /></label>
          <label>Last name<input value={lastName} onChange={(e) => setLastName(e.target.value)} required maxLength={40} autoComplete="family-name" /></label>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={120} autoComplete="email" /></label>
          {extra}
          {error && <p className="error">{error}</p>}
          <button className="btn" disabled={busy}>{busy ? "Registering…" : "Save my seat"}</button>
          <p className="hint">Or <a href="#/login">sign in</a> to register with your account.</p>
        </form>
      ) : (
        <div className="notice">
          <p>Please sign in to register for this webinar.</p>
          <a className="btn" href="#/login">Sign in or create an account</a>
        </div>
      )}
    </section>
  );
}
