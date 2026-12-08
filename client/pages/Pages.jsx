import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import { Icon } from "../icons.jsx";

const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };
let n = 0;

/** Form pages for the selected event: a page is a named group of questions. Forms are built by putting pages in order. */
export default function Pages() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [draft, setDraft] = useState(null);
  const [orig, setOrig] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setDraft(null); }, [activeEvent]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/pages" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit pages.</p>;
  if (!ev) return <section><h1>Pages</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const pages = ev.pages || [];
  const byName = (a, b) => a.name.localeCompare(b.name, "en-GB", { sensitivity: "base", numeric: true });
  const allQ = [...(ev.systemQuestions || []).filter((x) => !x.core), ...(ev.questions || [])].sort((a, b) => a.label.localeCompare(b.label, "en-GB", { sensitivity: "base" }));
  const qById = new Map(allQ.map((x) => [x.id, x]));
  const open = (p) => { setDraft({ ...p }); setOrig(JSON.stringify(p)); setSaved(false); setError(""); };
  const add = () => open({ key: `new${++n}`, isNew: true, name: "", description: "", questionIds: [] });
  const dirty = draft && (draft.isNew ? draft.name.trim() !== "" : JSON.stringify(draft) !== orig);
  const usedBy = (id) => (ev.forms || []).filter((f) => (f.pageIds || []).includes(id)).length;

  async function persist(next) {
    await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { pages: next } });
    await reloadEvents();
  }
  async function save() {
    setBusy(true); setError("");
    try {
      if (!draft.name.trim()) throw new Error("The page needs a name");
      const { isNew, key, ...clean } = draft;
      await persist(isNew ? [...pages, clean] : pages.map((p) => (p.id === clean.id ? clean : p)));
      setDraft(null); setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setError("");
    try { await persist(pages.filter((p) => p.id !== draft.id)); setDraft(null); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  if (draft) {
    const set = (patch) => setDraft({ ...draft, ...patch });
    const free = allQ.filter((x) => !draft.questionIds.includes(x.id));
    return (
      <section>
        <div className="bar">
          <h1>{draft.isNew ? "New page" : draft.name || "Page"}</h1>
          <div className="btns nowrap">
            <button type="button" className="btn ghost" onClick={() => setDraft(null)}>← Back</button>
            <button type="button" className="btn" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "✓ Save"}</button>
          </div>
        </div>
        <div className="form wide">
          <label>Page name<input value={draft.name} maxLength={80} placeholder="e.g. About you" onChange={(e) => set({ name: e.target.value })} autoFocus={draft.isNew} /></label>
          <label>Description (optional, shown to the person registering)<input value={draft.description || ""} maxLength={300} onChange={(e) => set({ description: e.target.value })} /></label>
          <h2 className="section">Questions on this page</h2>
          {draft.questionIds.length === 0 && <p className="muted">No questions yet. Add them below.</p>}
          {draft.questionIds.map((id, i) => {
            const x = qById.get(id);
            if (!x) return null;
            return (
              <div className="regq-row" key={id}>
                <span className="q-name">{x.label}</span>
                <span className="q-meta">{x.type === "choice" ? "Choose one" : x.type === "longtext" ? "Long answer" : "Short answer"}</span>
                <button type="button" className="btn small ghost" disabled={i === 0} onClick={() => set({ questionIds: move(draft.questionIds, i, -1) })}>Up</button>
                <button type="button" className="btn small ghost" disabled={i === draft.questionIds.length - 1} onClick={() => set({ questionIds: move(draft.questionIds, i, 1) })}>Down</button>
                <button type="button" className="btn small ghost" onClick={() => set({ questionIds: draft.questionIds.filter((x2) => x2 !== id) })}>Remove</button>
              </div>
            );
          })}
          {free.length > 0 && (
            <label>Add a question<select value="" onChange={(e) => e.target.value && set({ questionIds: [...draft.questionIds, e.target.value] })}>
              <option value="">Choose a question…</option>
              {free.map((x) => <option key={x.id} value={x.id}>{x.label}{x.system ? " (standard)" : ""}</option>)}
            </select></label>
          )}
          <p className="hint">Questions are made on the <a href="#/admin/questions">Questions</a> page. First name, last name and email are always asked on the first page of a form.</p>
          {error && <p className="error">{error}</p>}
          {!draft.isNew && <div className="btns"><button type="button" className="btn small ghost" disabled={busy} onClick={remove}>Delete page{usedBy(draft.id) ? ` (used on ${usedBy(draft.id)} form${usedBy(draft.id) === 1 ? "" : "s"})` : ""}</button></div>}
        </div>
      </section>
    );
  }

  const shown = pages.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).sort(byName);
  return (
    <section>
      <div className="bar"><h1>Pages</h1></div>
      <p className="hint">Pages for <strong>{ev.name}</strong>. Make a page, put questions on it, then add pages to a form on the <a href="#/admin/forms">Forms</a> page in any order.</p>
      <div className="q-toolbar">
        <input type="search" className="q-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search pages" />
        <button type="button" className="btn" onClick={add}>+ Add</button>
      </div>
      {saved && <p className="notice">Saved.</p>}
      <div className="q-list">
        {shown.length === 0 && <p className="muted">{pages.length ? "No pages match." : "No pages yet."}</p>}
        {shown.map((p) => (
          <div className="q-row" key={p.id}>
            <button type="button" className="q-head" onClick={() => open(p)}>
              <span className="q-ico"><Icon name="pages" size={17} /></span>
              <span className="q-name">{p.name}</span>
              <span className="q-meta">{p.questionIds.length} question{p.questionIds.length === 1 ? "" : "s"}</span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
