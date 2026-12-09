import { useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

export default function Login({ next = "#/" }) {
  const { needsSetup, orgs, refresh } = useAuth();
  const signupOrgs = orgs.filter((o) => o.allowSignup);
  const [orgId, setOrgId] = useState(() => signupOrgs.find((o) => (window.__route || location.hash).startsWith(`#/o/${o.slug}`))?.id || signupOrgs[0]?.id || "");
  const [mode, setMode] = useState(needsSetup ? "setup" : "login");
  const [f, setF] = useState({ firstName: "", lastName: "", email: "", password: "", setupToken: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const path = { login: "/api/auth/login", signup: "/api/auth/signup", setup: "/api/auth/setup", recover: "/api/auth/recover" }[mode];
    try {
      await api(path, { method: "POST", body: mode === "signup" ? { ...f, orgId } : f });
      await refresh();
      location.hash = next;
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const titles = { login: "Sign in", signup: "Create an account", setup: "Set up the platform admin", recover: "Recover admin access" };
  const needsName = mode === "signup" || mode === "setup";
  const needsToken = mode === "setup" || mode === "recover";

  return (
    <form className="form narrow" onSubmit={submit}>
      <h1>{titles[mode]}</h1>
      {mode === "signup" && <label>Organisation<select value={orgId} onChange={(e) => setOrgId(e.target.value)} required>{signupOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
      {mode === "setup" && <p className="hint">No accounts exist yet. Enter the server's <code>ADMIN_TOKEN</code> to prove you own it, then choose your own platform admin login.</p>}
      {mode === "recover" && <p className="hint">Enter the server's <code>ADMIN_TOKEN</code> and the email of a platform admin account to set a new password.</p>}
      {needsName && <><label>First name<input value={f.firstName} onChange={set("firstName")} required maxLength={40} autoComplete="given-name" /></label>
      <label>Last name<input value={f.lastName} onChange={set("lastName")} required maxLength={40} autoComplete="family-name" /></label></>}
      <label>Email<input type="email" value={f.email} onChange={set("email")} required maxLength={120} autoComplete="email" /></label>
      <label>
        {mode === "recover" ? "New password" : "Password"}
        <input type="password" value={f.password} onChange={set("password")} required minLength={mode === "login" ? 1 : 10} maxLength={200} autoComplete={mode === "login" ? "current-password" : "new-password"} />
        {mode !== "login" && <span className="hint">At least 10 characters.</span>}
      </label>
      {needsToken && <label>Server ADMIN_TOKEN<input type="password" value={f.setupToken} onChange={set("setupToken")} required autoComplete="off" /></label>}
      {error && <p className="error">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? "Please wait…" : titles[mode]}</button>
      <p className="hint switch">
        {mode !== "login" && <button type="button" className="link" onClick={() => setMode("login")}>Sign in</button>}
        {mode === "login" && signupOrgs.length > 0 && <button type="button" className="link" onClick={() => setMode("signup")}>Create an account</button>}
        {mode === "login" && <button type="button" className="link" onClick={() => setMode("recover")}>Admin recovery</button>}
        {mode === "login" && needsSetup && <button type="button" className="link" onClick={() => setMode("setup")}>First-time setup</button>}
      </p>
    </form>
  );
}
