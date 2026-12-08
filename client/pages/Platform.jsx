import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

/** Layer 1 view: every organisation on the platform, with a way to create one and to step inside it. */
export default function Platform() {
  const { user, can, loading, isPlatform, chooseOrg, refresh } = useAuth();
  const [orgs, setOrgs] = useState(null);
  const [error, setError] = useState("");
  const empty = { name: "", slug: "", adminFirstName: "", adminLastName: "", adminEmail: "", adminPassword: "" };
  const [f, setF] = useState(empty);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const canManage = can("platform.manage_orgs");

  const load = () => api("/api/platform/orgs", { org: "all" }).then(setOrgs).catch((e) => setError(e.message));
  useEffect(() => { if (isPlatform) load(); }, [isPlatform]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/platform" />;
  if (!isPlatform) return <p className="error">Only platform staff can see this page.</p>;

  const act = async (fn) => {
    setError("");
    try { await fn(); await load(); await refresh(); } catch (e) { setError(e.message); }
  };
  const create = (e) => {
    e.preventDefault();
    act(async () => { await api("/api/platform/orgs", { method: "POST", body: f, org: "all" }); setF(empty); });
  };
  const toggle = (o) => act(() => api(`/api/platform/orgs/${o.id}`, { method: "PATCH", body: { disabled: !o.disabled }, org: "all" }));
  const rename = (o) => {
    const name = prompt("Organisation name", o.name);
    if (name) act(() => api(`/api/platform/orgs/${o.id}`, { method: "PATCH", body: { name }, org: "all" }));
  };
  const open = (o, to) => { chooseOrg(o.id); location.hash = to; };

  const totals = (orgs || []).reduce((t, o) => ({ users: t.users + o.users, webinars: t.webinars + o.webinars, live: t.live + o.live, registrations: t.registrations + o.registrations }), { users: 0, webinars: 0, live: 0, registrations: 0 });

  return (
    <section>
      <div className="bar"><h1>Organisations</h1><a className="btn ghost small" href="#/platform/staff">Platform staff</a></div>
      {error && <p className="error">{error}</p>}
      {orgs && (
        <ul className="stats">
          <li><b>{orgs.length}</b> organisations</li>
          <li><b>{totals.users}</b> users</li>
          <li><b>{totals.webinars}</b> webinars</li>
          <li><b>{totals.live}</b> live now</li>
          <li><b>{totals.registrations}</b> registrations</li>
        </ul>
      )}
      {!orgs ? <p className="muted">Loading…</p> : orgs.length === 0 ? <p className="muted">No organisations yet. Create the first one below.</p> : (
        <ul className="admin-list">
          {orgs.map((o) => (
            <li key={o.id} className="card row-card">
              <div>
                <h3>{o.name} {o.disabled && <span className="badge">disabled</span>} {o.live > 0 && <span className="badge live">{o.live} live</span>}</h3>
                <p className="muted small">{o.users} users · {o.webinars} webinars · {o.registrations} registrations</p>
                <p className="muted small">Admins: {o.admins.length ? o.admins.map((a) => `${a.name} (${a.email})`).join(", ") : "none"}</p>
                <p className="muted small">Public page: <code>#/o/{o.slug}</code></p>
              </div>
              <div className="btns">
                <button className="btn small" onClick={() => open(o, "#/admin")}>Events</button>
                <button className="btn small ghost" onClick={() => open(o, "#/admin/users")}>Users</button>
                {canManage && <button className="btn small ghost" onClick={() => rename(o)}>Rename</button>}
                {canManage && <button className="btn small ghost" onClick={() => toggle(o)}>{o.disabled ? "Enable" : "Disable"}</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form className="form" onSubmit={create}>
          <h2>Create an organisation</h2>
          <label>Organisation name<input value={f.name} onChange={set("name")} required maxLength={80} /></label>
          <label>Web address<input value={f.slug} onChange={set("slug")} maxLength={40} placeholder="optional, e.g. acme" /><span className="hint">Used in the public page link. Leave blank to use the name.</span></label>
          <p className="hint">Its first administrator, who will then manage their own users, roles and webinars:</p>
          <label>Admin first name<input value={f.adminFirstName} onChange={set("adminFirstName")} required maxLength={40} /></label>
          <label>Admin last name<input value={f.adminLastName} onChange={set("adminLastName")} required maxLength={40} /></label>
          <label>Admin email<input type="email" value={f.adminEmail} onChange={set("adminEmail")} required /></label>
          <label>Temporary password<input type="password" value={f.adminPassword} onChange={set("adminPassword")} required minLength={10} autoComplete="new-password" /><span className="hint">At least 10 characters. They can change it in Account.</span></label>
          <button className="btn">Create organisation</button>
        </form>
      )}
    </section>
  );
}
