import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import { Icon } from "../icons.jsx";

const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

/** Registration forms for the selected event. The person building a form chooses which questions go on it, in what order, and which are required. */
export default function Forms() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [list, setList] = useState([]);
  const [openKey, setOpenKey] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setList((ev?.forms || []).map((f) => ({ ...f, key: f.id, required: f.required || [] }))); }, [activeEvent, events]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/forms" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit forms.</p>;
  if (!ev) return <section><h1>Forms</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const all = [...(ev.systemQuestions || []).filter((q) => !q.core), ...(ev.questions || [])].sort((a, b) => a.label.localeCompare(b.label, "en-GB", { sensitivity: "base" }));
  const byId = new Map(all.map((q) => [q.id, q]));
  const core = (ev.systemQuestions || []).filter((q) => q.core);
  const edit = (key, patch) => { setSaved(false); setList(list.map((f) => (f.key === key ? { ...f, ...patch } : f))); };
  const add = () => { const key = `new${Date.now()}`; setSaved(false); setList([...list, { key, name: "", description: "", questionIds: [], required: [] }]); setOpenKey(key); };

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: list.filter((f) => f.name.trim()).map(({ key, id, ...f }) => ({ ...(String(key).startsWith("new") ? {} : { id }), ...f })) } });
      await reloadEvents();
      setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <section>
      <div className="bar"><h1>Forms</h1></div>
      <p className="hint">Registration forms for <strong>{ev.name}</strong>. You choose which questions each form asks, their order, and which are required. Choose a form on each webinar when you create or customise it. Questions are made on the <a href="#/admin/questions">Questions</a> page.</p>
      <form onSubmit={save} className="form wide">
        {list.length === 0 && <p className="muted">No forms yet.</p>}
        {list.map((f) => {
          const isOpen = openKey === f.key;
          const free = all.filter((q) => !f.questionIds.includes(q.id));
          return (
            <div className={`q-row ${isOpen ? "open" : ""}`} key={f.key}>
              <button type="button" className="q-head" aria-expanded={isOpen} onClick={() => setOpenKey(isOpen ? null : f.key)}>
                <span className="q-ico"><Icon name="form" size={17} /></span>
                <span className="q-name">{f.name || "New form"}</span>
                <span className="q-meta">{f.questionIds.length} question{f.questionIds.length === 1 ? "" : "s"}</span>
              </button>
              {isOpen && (
                <div className="q-edit">
                  <label>Form name<input value={f.name} maxLength={80} placeholder="e.g. Standard registration" onChange={(e) => edit(f.key, { name: e.target.value })} /></label>
                  <label>Description (optional)<input value={f.description || ""} maxLength={300} onChange={(e) => edit(f.key, { description: e.target.value })} /></label>
                  <p className="hint">Always asked, so people can register and get their confirmation: {core.map((q) => q.label).join(", ")}.</p>
                  {f.questionIds.length === 0 && <p className="muted">No extra questions yet. Add the ones you want below.</p>}
                  {f.questionIds.map((id, i) => {
                    const q = byId.get(id);
                    if (!q) return null;
                    return (
                      <div className="regq-row" key={id}>
                        <span className="q-name">{q.label}</span>
                        <label className="check"><input type="checkbox" checked={f.required.includes(id) || !!q.required} disabled={!!q.required} onChange={(e) => edit(f.key, { required: e.target.checked ? [...f.required, id] : f.required.filter((x) => x !== id) })} /> Required</label>
                        <button type="button" className="btn small ghost" disabled={i === 0} onClick={() => edit(f.key, { questionIds: move(f.questionIds, i, -1) })}>Up</button>
                        <button type="button" className="btn small ghost" disabled={i === f.questionIds.length - 1} onClick={() => edit(f.key, { questionIds: move(f.questionIds, i, 1) })}>Down</button>
                        <button type="button" className="btn small ghost" onClick={() => edit(f.key, { questionIds: f.questionIds.filter((x) => x !== id), required: f.required.filter((x) => x !== id) })}>Remove</button>
                      </div>
                    );
                  })}
                  {free.length > 0 && (
                    <label>Add a question<select value="" onChange={(e) => e.target.value && edit(f.key, { questionIds: [...f.questionIds, e.target.value] })}>
                      <option value="">Choose a question…</option>
                      {free.map((q) => <option key={q.id} value={q.id}>{q.label}{q.system ? " (standard)" : ""}</option>)}
                    </select></label>
                  )}
                  <div className="btns"><button type="button" className="btn small ghost" onClick={() => { setSaved(false); setList(list.filter((x) => x.key !== f.key)); }}>Delete form</button></div>
                </div>
              )}
            </div>
          );
        })}
        {list.length < 20 && <button type="button" className="btn ghost" onClick={add}>+ Add form</button>}
        {error && <p className="error">{error}</p>}
        {saved && <p className="notice">Saved.</p>}
        <div className="btns"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save forms"}</button></div>
      </form>
    </section>
  );
}
