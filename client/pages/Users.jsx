import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

const ROLE_HELP = {
  admin: "Full control. Always has every permission.",
  host: "Runs their own webinars.",
  moderator: "Helps moderate chat and Q&A in any webinar.",
  attendee: "Watches and takes part.",
};

export default function Users() {
  const { user, can, loading } = useAuth();
  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/users" />;
  if (!can("users.manage")) return <p className="error">You don't have permission to manage users.</p>;
  return (
    <section>
      <div className="bar"><h1>Users and permissions</h1><a className="btn ghost small" href="#/admin">Host console</a></div>
      <UserList me={user} />
      <Permissions />
    </section>
  );
}

function UserList({ me }) {
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState(["admin", "host", "moderator", "attendee"]);
  const [error, setError] = useState("");
  const [f, setF] = useState({ name: "", email: "", password: "", role: "attendee" });

  const load = () => api("/api/users").then(setUsers).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const act = async (fn) => {
    setError("");
    try { await fn(); await load(); } catch (e) { setError(e.message); }
  };
  const patch = (u, body) => act(() => api(`/api/users/${u.id}`, { method: "PATCH", body }));
  const resetPw = (u) => {
    const pw = prompt(`New password for ${u.name} (min 10 characters). They will be signed out everywhere.`);
    if (pw) patch(u, { password: pw });
  };
  const remove = (u) => confirm(`Delete ${u.name}? Their webinars move to you.`) && act(() => api(`/api/users/${u.id}`, { method: "DELETE" }));
  const add = (e) => {
    e.preventDefault();
    act(async () => { await api("/api/users", { method: "POST", body: f }); setF({ name: "", email: "", password: "", role: "attendee" }); });
  };

  return (
    <>
      {error && <p className="error">{error}</p>}
      {!users ? <p className="muted">Loading…</p> : (
        <ul className="admin-list">
          {users.map((u) => (
            <li key={u.id} className="card row-card">
              <div>
                <h3>{u.name}{u.id === me.id && " (you)"} {u.disabled && <span className="badge">disabled</span>}</h3>
                <p className="muted small">{u.email}</p>
              </div>
              <div className="btns">
                <select value={u.role} onChange={(e) => patch(u, { role: e.target.value })} disabled={u.id === me.id} aria-label={`Role for ${u.name}`}>
                  {roles.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <button className="btn small ghost" onClick={() => resetPw(u)}>Reset password</button>
                {u.id !== me.id && <button className="btn small ghost" onClick={() => patch(u, { disabled: !u.disabled })}>{u.disabled ? "Enable" : "Disable"}</button>}
                {u.id !== me.id && <button className="btn small ghost" onClick={() => remove(u)}>Delete</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="form" onSubmit={add}>
        <h2>Add a user</h2>
        <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} /></label>
        <label>Email<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></label>
        <label>Temporary password<input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={10} autoComplete="new-password" /><span className="hint">At least 10 characters. Tell them to change it in Account.</span></label>
        <label>Role<select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{r} — {ROLE_HELP[r]}</option>)}</select></label>
        <button className="btn">Add user</button>
      </form>
    </>
  );
}

function Permissions() {
  const [s, setS] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => { api("/api/settings").then(setS).catch((e) => setError(e.message)); }, []);
  if (!s) return error ? <p className="error">{error}</p> : null;

  const toggle = (role, perm) => {
    setSaved(false);
    const cur = s.rolePermissions[role];
    setS({ ...s, rolePermissions: { ...s.rolePermissions, [role]: cur.includes(perm) ? cur.filter((x) => x !== perm) : [...cur, perm] } });
  };
  async function save() {
    setError("");
    try {
      setS(await api("/api/settings", { method: "PUT", body: { rolePermissions: s.rolePermissions, allowSignup: s.allowSignup, allowGuestRegistration: s.allowGuestRegistration } }));
      setSaved(true);
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <h2 className="section">Permission settings</h2>
      <div className="form wide">
        <label className="check"><input type="checkbox" checked={s.allowSignup} onChange={(e) => { setSaved(false); setS({ ...s, allowSignup: e.target.checked }); }} /> Anyone can create an attendee account</label>
        <label className="check"><input type="checkbox" checked={s.allowGuestRegistration} onChange={(e) => { setSaved(false); setS({ ...s, allowGuestRegistration: e.target.checked }); }} /> Guests can register with just a name and email (no account)</label>
      </div>
      <div className="matrix-wrap">
        <table className="matrix">
          <thead>
            <tr><th>Permission</th>{s.roles.map((r) => <th key={r}>{r}</th>)}</tr>
          </thead>
          <tbody>
            {Object.entries(s.catalog).map(([perm, label]) => (
              <tr key={perm}>
                <td>{label}</td>
                {s.roles.map((r) => (
                  <td key={r} className="c">
                    <input type="checkbox" checked={s.rolePermissions[r].includes(perm)} disabled={r === "admin"} onChange={() => toggle(r, perm)} aria-label={`${r}: ${label}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">Guests who register without an account use the attendee column. The admin role is locked so you can't lock yourself out.</p>
      {error && <p className="error">{error}</p>}
      <button className="btn" onClick={save}>Save permission settings</button> {saved && <span className="muted">Saved.</span>}
    </>
  );
}
