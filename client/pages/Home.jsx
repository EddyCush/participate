import { useEffect, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";
import PlatformHome from "./PlatformHome.jsx";

export const StatusBadge = ({ status }) => <span className={`badge ${status}`}>{status === "live" ? "● Live now" : status}</span>;

/** Platform staff get an overview of every organisation; everyone else sees the public webinar list. */
export default function Home({ orgSlug }) {
  const { isPlatform, user, can } = useAuth();
  const registrant = !!user && !isPlatform && !orgSlug && !can("webinars.create") && !can("webinars.manage_own") && !can("webinars.manage_all") && !can("events.manage");
  const [checked, setChecked] = useState(!registrant);
  // Registrants who sign in land on their event's page, with its menu bar across the top.
  useEffect(() => {
    if (!registrant) return;
    api("/api/me/landing").then((r) => { if (r.eventId) location.replace(`#/e/${r.eventId}`); else setChecked(true); }).catch(() => setChecked(true));
  }, [registrant]);
  if (!checked) return <p className="muted">Loading…</p>;
  return isPlatform && !orgSlug ? <PlatformHome /> : <PublicHome orgSlug={orgSlug} />;
}

function PublicHome({ orgSlug }) {
  const { orgs, isPlatform, activeOrg } = useAuth();
  const chosen = isPlatform && activeOrg ? orgs.find((o) => o.id === activeOrg)?.slug : "";
  const slug = orgSlug || chosen || "";
  const [list, setList] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/api/webinars${slug ? `?org=${encodeURIComponent(slug)}` : ""}`).then(setList).catch((e) => setError(e.message));
  }, [slug]);

  if (error) return <p className="error">{error}</p>;
  if (!list) return <p className="muted">Loading…</p>;

  const upcoming = list.filter((w) => w.status !== "ended");
  const past = list.filter((w) => w.status === "ended");

  return (
    <section>
      <h1>{slug ? orgs.find((o) => o.slug === slug)?.name || "Organisation" : "Upcoming webinars"}</h1>
      {orgSlug && <p><a href="#/">← All organisations</a></p>}
      {upcoming.length === 0 && <p className="muted">Nothing scheduled yet. Check back soon.</p>}
      <div className="grid">
        {upcoming.map((w) => (
          <a key={w.id} className="card" href={`#/w/${w.id}`}>
            <StatusBadge status={w.status} />
            {!slug && <span className="org-tag">{w.orgName}</span>}
            <h2>{w.title}</h2>
            <p className="muted">{fmtDate(w.startsAt)}{w.host && ` · ${w.host}`}</p>
            <p className="clamp">{w.description}</p>
          </a>
        ))}
      </div>
      {past.length > 0 && (
        <>
          <h2 className="section">Past</h2>
          <ul className="plain">
            {past.map((w) => (
              <li key={w.id}><a href={`#/w/${w.id}`}>{w.title}</a> <span className="muted">· {fmtDate(w.startsAt)}</span></li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
