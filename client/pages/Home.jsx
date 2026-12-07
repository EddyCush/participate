import { useEffect, useState } from "react";
import { api, fmtDate } from "../api.js";
import { useAuth } from "../auth.jsx";

export const StatusBadge = ({ status }) => <span className={`badge ${status}`}>{status === "live" ? "● Live now" : status}</span>;

export default function Home({ orgSlug }) {
  const { orgs } = useAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/api/webinars${orgSlug ? `?org=${encodeURIComponent(orgSlug)}` : ""}`).then(setList).catch((e) => setError(e.message));
  }, [orgSlug]);

  if (error) return <p className="error">{error}</p>;
  if (!list) return <p className="muted">Loading…</p>;

  const upcoming = list.filter((w) => w.status !== "ended");
  const past = list.filter((w) => w.status === "ended");

  return (
    <section>
      <h1>{orgSlug ? orgs.find((o) => o.slug === orgSlug)?.name || "Organization" : "Upcoming webinars"}</h1>
      {orgSlug && <p><a href="#/">← All organizations</a></p>}
      {upcoming.length === 0 && <p className="muted">Nothing scheduled yet. Check back soon.</p>}
      <div className="grid">
        {upcoming.map((w) => (
          <a key={w.id} className="card" href={`#/w/${w.id}`}>
            <StatusBadge status={w.status} />
            {!orgSlug && <span className="org-tag">{w.orgName}</span>}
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
