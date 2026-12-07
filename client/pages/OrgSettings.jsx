import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

/** Settings for the current organisation: its name, public address and how people can join. */
export default function OrgSettings() {
  const { user, can, loading, isPlatform, activeOrg, orgs, refresh } = useAuth();
  const [s, setS] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const inOrg = !isPlatform || orgs.some((o) => o.id === activeOrg);

  useEffect(() => {
    if (!user || !inOrg) return;
    setS(null);
    api("/api/org").then(setS).catch((e) => setError(e.message));
  }, [user, activeOrg, inOrg]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/settings" />;
  if (!isPlatform && !can("users.manage")) return <p className="error">You don't have permission to change organisation settings.</p>;
  if (!inOrg) return <section><h1>Settings</h1><p className="notice">Choose an organisation in the menu on the left to see its settings.</p></section>;
  if (!s) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;

  const set = (k, v) => { setSaved(false); setS({ ...s, [k]: v }); };
  async function save(e) {
    e.preventDefault();
    setError("");
    try {
      setS(await api("/api/org", { method: "PATCH", body: { name: s.name, allowSignup: s.allowSignup, allowGuestRegistration: s.allowGuestRegistration } }));
      setSaved(true);
      refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <h1>Settings{isPlatform ? ` · ${s.name}` : ""}</h1>
      <form className="form wide" onSubmit={save}>
        <h2>Organisation</h2>
        <label>Name<input value={s.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} /></label>
        <p className="muted small">Public page: <code>#/o/{s.slug}</code></p>
        <h2>Joining</h2>
        <label className="check"><input type="checkbox" checked={s.allowSignup} onChange={(e) => set("allowSignup", e.target.checked)} /> Anyone can create an attendee account</label>
        <label className="check"><input type="checkbox" checked={s.allowGuestRegistration} onChange={(e) => set("allowGuestRegistration", e.target.checked)} /> Guests can register for webinars with just a name and email (no account)</label>
        {error && <p className="error">{error}</p>}
        <div className="btns"><button className="btn">Save settings</button>{saved && <span className="muted">Saved.</span>}</div>
      </form>
    </section>
  );
}
