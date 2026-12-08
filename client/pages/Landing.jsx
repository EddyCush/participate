import { useEffect, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import { eventDates } from "./Events.jsx";
import { StatusBadge } from "./Home.jsx";

/** The landing page registrants see: a menu bar across the top and content the organisation edits under Public Page. */
export default function Landing({ id }) {
  const { user, can, isPlatform, logout } = useAuth();
  const [ev, setEv] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => { api(`/api/events/${id}`).then(setEv).catch((e) => setError(e.message)); }, [id]);

  if (error) return <main className="landing-main"><p className="error">{error}</p></main>;
  if (!ev) return <main className="landing-main"><p className="muted">Loading…</p></main>;
  const pg = ev.page;
  const staff = isPlatform || can("events.manage") || can("webinars.create");
  const jump = (e, anchor) => { e.preventDefault(); setOpen(false); document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" }); };
  const paras = (t) => String(t || "").split(/\n{2,}/).filter(Boolean);

  return (
    <div className="landing" style={pg.accent ? { "--accent": pg.accent, "--accent-2": pg.accent } : undefined}>
      <header className="topnav">
        <a className="topnav-brand" href={`#/e/${ev.id}`}>{ev.orgName}</a>
        <button className="icon-btn topnav-toggle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>☰</button>
        <nav className={open ? "open" : ""}>
          <a href={`#/e/${ev.id}`} onClick={(e) => jump(e, "top")}>Home</a>
          {pg.sections.map((s) => <a key={s.id} href={`#/e/${ev.id}`} onClick={(e) => jump(e, `s-${s.id}`)}>{s.title}</a>)}
          <a href={`#/e/${ev.id}`} onClick={(e) => jump(e, "webinars")}>Webinars</a>
          {pg.menu.map((m) => <a key={m.id} href={m.url} target="_blank" rel="noopener noreferrer">{m.label}</a>)}
        </nav>
        <div className="topnav-user">
          {user ? (
            <>
              {staff && <a href="#/admin">Admin</a>}
              <a href="#/account">{user.firstName || user.name}</a>
              <button className="linklike" onClick={logout}>Sign out</button>
            </>
          ) : <a href="#/login">Sign in</a>}
        </div>
      </header>

      <div className="landing-main" id="top">
        {pg.heroUrl && <img className="cover" src={pg.heroUrl} alt="" referrerPolicy="no-referrer" />}
        <h1>{pg.headline || ev.name}</h1>
        <p className="muted">{[pg.headline && ev.name, eventDates(ev)].filter(Boolean).join(" · ")}</p>
        {paras(pg.intro || ev.description).map((t, i) => <p key={i} className="desc">{t}</p>)}

        {pg.sections.map((s) => (
          <section key={s.id} id={`s-${s.id}`} className="land-section">
            <h2 className="section">{s.title}</h2>
            {s.imageUrl && <img className="cover" src={s.imageUrl} alt="" referrerPolicy="no-referrer" />}
            {paras(s.body).map((t, i) => <p key={i} className="desc">{t}</p>)}
          </section>
        ))}

        <section id="webinars" className="land-section">
          <h2 className="section">Webinars</h2>
          {ev.webinars.length === 0 ? <p className="muted">No webinars yet.</p> : (
            <ul className="admin-list">
              {ev.webinars.map((w) => (
                <li key={w.id}>
                  <a className="card" href={`#/w/${w.id}`}>
                    <StatusBadge status={w.status} /> <b>{w.title}</b><br />
                    <span className="muted">{fmtDate(w.startsAt)}{w.host && ` · ${w.host}`}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
