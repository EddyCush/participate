import { useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

export default function Account() {
  const { user, refresh, logout, loading } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/account" />;

  async function save(body, ok) {
    setError("");
    setMsg("");
    try {
      await api("/api/auth/account", { method: "PATCH", body });
      await refresh();
      setMsg(ok);
      setCur("");
      setNext("");
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <section>
      <h1>Your account</h1>
      <p className="muted">{user.email} · role: <b>{user.role}</b></p>
      {msg && <p className="notice ok">{msg}</p>}
      {error && <p className="error">{error}</p>}
      <form className="form" onSubmit={(e) => { e.preventDefault(); save({ name }, "Name updated."); }}>
        <h2>Name</h2>
        <label>Display name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
        <button className="btn small">Save name</button>
      </form>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save({ currentPassword: cur, newPassword: next }, "Password changed. Other devices were signed out."); }}>
        <h2>Change password</h2>
        <label>Current password<input type="password" value={cur} onChange={(e) => setCur(e.target.value)} required autoComplete="current-password" /></label>
        <label>New password<input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} autoComplete="new-password" /><span className="hint">At least 10 characters.</span></label>
        <button className="btn small">Change password</button>
      </form>
      <p><button className="btn ghost small" onClick={logout}>Sign out</button></p>
    </section>
  );
}
