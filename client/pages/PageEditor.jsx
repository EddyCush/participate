import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

/** Public Page: edit the landing page registrants see for the active event. */
export default function PageEditor() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [pg, setPg] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setPg(ev ? ev.page : null); setSaved(false); }, [activeEvent, events.length]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/page" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit the public page.</p>;
  if (!ev) return <section><h1>Public Page</h1><p className="notice">Choose an event first. <a href="#/admin">Go to Events</a></p></section>;
  if (!pg) return <p className="muted">Loading…</p>;

  const set = (k) => (e) => { setSaved(false); setPg({ ...pg, [k]: e.target.value }); };
  const upd = (k, list) => { setSaved(false); setPg({ ...pg, [k]: list }); };
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: pg } });
      await reloadEvents();
      setSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="bar">
        <div>
          <p className="small"><a href="#/admin">← Events</a></p>
          <h1>Public Page · {ev.name}</h1>
          <p className="muted small">What registrants see when they sign in, with the menu bar across the top.</p>
        </div>
        <a className="btn ghost" href={`#/e/${ev.id}`} target="_blank" rel="noopener noreferrer">View page ↗</a>
      </div>
      <form className="form wide" onSubmit={save}>
        <fieldset>
          <legend>Top of the page</legend>
          <label>Headline<input value={pg.headline} onChange={set("headline")} maxLength={120} placeholder={ev.name} /></label>
          <label>Introduction<textarea rows={5} value={pg.intro} onChange={set("intro")} maxLength={2000} placeholder="A welcome for your registrants. Leave a blank line between paragraphs." /></label>
          <label>Banner image address<input value={pg.heroUrl} onChange={set("heroUrl")} placeholder="https://…" /></label>
          <label>Accent colour<input value={pg.accent} onChange={set("accent")} placeholder="#8b7cff" maxLength={7} /></label>
        </fieldset>

        <fieldset>
          <legend>Sections</legend>
          <p className="hint">Each section appears on the page and as a link in the top menu bar. Up to 8.</p>
          {pg.sections.map((s, i) => (
            <div className="regq-block" key={s.id || i}>
              <input value={s.title} maxLength={80} placeholder="Section title" onChange={(e) => upd("sections", pg.sections.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
              <textarea rows={4} value={s.body} maxLength={4000} placeholder="Section text" onChange={(e) => upd("sections", pg.sections.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
              <input value={s.imageUrl || ""} placeholder="Image address (optional) https://…" onChange={(e) => upd("sections", pg.sections.map((x, j) => (j === i ? { ...x, imageUrl: e.target.value } : x)))} />
              <div className="btns">
                <button type="button" className="btn small ghost" disabled={i === 0} onClick={() => upd("sections", move(pg.sections, i, -1))}>Move up</button>
                <button type="button" className="btn small ghost" disabled={i === pg.sections.length - 1} onClick={() => upd("sections", move(pg.sections, i, 1))}>Move down</button>
                <button type="button" className="btn small ghost" onClick={() => upd("sections", pg.sections.filter((_, j) => j !== i))}>Remove</button>
              </div>
            </div>
          ))}
          {pg.sections.length < 8 && <button type="button" className="btn small ghost" onClick={() => upd("sections", [...pg.sections, { title: "", body: "", imageUrl: "" }])}>+ Add section</button>}
        </fieldset>

        <fieldset>
          <legend>Extra menu links</legend>
          <p className="hint">Links to other websites, shown at the end of the menu bar. Up to 6.</p>
          {pg.menu.map((m, i) => (
            <div className="regq-row" key={m.id || i}>
              <input value={m.label} maxLength={30} placeholder="Label" onChange={(e) => upd("menu", pg.menu.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input value={m.url} placeholder="https://…" onChange={(e) => upd("menu", pg.menu.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              <button type="button" className="btn small ghost" onClick={() => upd("menu", pg.menu.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          {pg.menu.length < 6 && <button type="button" className="btn small ghost" onClick={() => upd("menu", [...pg.menu, { label: "", url: "" }])}>+ Add link</button>}
        </fieldset>

        {error && <p className="error">{error}</p>}
        <div className="btns"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save page"}</button>{saved && <span className="muted">Saved.</span>}</div>
      </form>
    </section>
  );
}
