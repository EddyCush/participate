import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

/** Registration forms for the selected event: a name plus a choice of the event's questions. */
export default function Forms() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [list, setList] = useState([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setList(ev?.forms || []); setSaved(false); }, [activeEvent, events.length]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/forms" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit forms.</p>;
  if (!ev) return <section><h1>Forms</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const questions = ev.questions || [];
  const sys = (ev.systemQuestions || []).filter((q) => !q.core);
  const edit = (i, patch) => { setSaved(false); setList(list.map((f, j) => (j === i ? { ...f, ...patch } : f))); };
  const toggle = (i, id) => { const ids = list[i].questionIds; edit(i, { questionIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] }); };
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: list.filter((f) => f.name.trim()) } });
      await reloadEvents();
      setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <section>
      <div className="bar"><h1>Forms</h1></div>
      <p className="hint">Registration forms for <strong>{ev.name}</strong>. Choose a form on each webinar when you create or customise it.</p>
      <form onSubmit={save} className="form wide">
        {list.length === 0 && <p className="muted">No forms yet.</p>}
        {list.map((f, i) => (
          <div className="card" key={f.id || i}>
            <div className="regq-row">
              <input value={f.name} maxLength={80} placeholder="Form name, e.g. Standard registration" onChange={(e) => edit(i, { name: e.target.value })} aria-label="Form name" />
              <button type="button" className="btn small ghost" onClick={() => { setSaved(false); setList(list.filter((_, j) => j !== i)); }}>Remove</button>
            </div>
            <label>Description (optional)<input value={f.description || ""} maxLength={300} onChange={(e) => edit(i, { description: e.target.value })} /></label>
            <p className="hint">Questions on this form (up to 30):</p>
            <p className="hint">Standard questions (name and email are always asked):</p>
            {sys.map((q) => (
              <div className="regq-row" key={q.id}>
                <label className="check"><input type="checkbox" checked={f.questionIds.includes(q.id)} onChange={() => toggle(i, q.id)} /> {q.label}</label>
                {f.questionIds.includes(q.id) && <label className="check muted"><input type="checkbox" checked={(f.required || []).includes(q.id)} onChange={() => { const r = f.required || []; edit(i, { required: r.includes(q.id) ? r.filter((x) => x !== q.id) : [...r, q.id] }); }} /> Required</label>}
              </div>
            ))}
            {questions.length > 0 && <p className="hint">Your own questions:</p>}
            {questions.map((q) => (
              <label className="check" key={q.id}><input type="checkbox" checked={f.questionIds.includes(q.id)} onChange={() => toggle(i, q.id)} /> {q.label}{q.required ? " *" : ""}</label>
            ))}
          </div>
        ))}
        {list.length < 20 && <button type="button" className="btn ghost" onClick={() => { setSaved(false); setList([...list, { name: "", description: "", questionIds: [] }]); }}>+ Add form</button>}
        {error && <p className="error">{error}</p>}
        {saved && <p className="notice">Saved.</p>}
        <div className="btns"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save forms"}</button></div>
      </form>
    </section>
  );
}
