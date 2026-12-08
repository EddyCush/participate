import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import PageView from "./PageView.jsx";

/** The landing page registrants see: a menu bar across the top and content the organisation edits under Public Page. */
export default function Landing({ id }) {
  const { user, can, isPlatform, logout } = useAuth();
  const [ev, setEv] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/api/events/${id}`).then(setEv).catch((e) => setError(e.message)); }, [id]);

  if (error) return <main className="landing-main"><p className="error">{error}</p></main>;
  if (!ev) return <main className="landing-main"><p className="muted">Loading…</p></main>;
  const staff = isPlatform || can("events.manage") || can("webinars.create");
  const right = user ? (
    <>
      {staff && <a href="#/admin">Admin</a>}
      <a href="#/account">{user.firstName || user.name}</a>
      <button className="linklike" onClick={logout}>Sign out</button>
    </>
  ) : <a href="#/login">Sign in</a>;
  return <PageView ev={ev} page={ev.page} right={right} />;
}
