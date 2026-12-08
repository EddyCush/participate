import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";

const TYPES = [["text", "Short answer"], ["longtext", "Long answer"], ["choice", "Choose one"]];

/** The questions for the selected event. Forms pick from these. */
export default function Questions() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [list, setList] = useState([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setList((ev?.questions || []).map((q) => ({ ...q, optionsText: (q.options || []).join("\n") }))); setSaved(false); }, [activeEvent, events.length]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/questions" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit questions.</p>;
  if (!ev) return <section><h1>Questions</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const edit = (i, patch) => { setSaved(false); setList(list.map((q, j) => (j === i ? { ...q, ...patch } : q))); };
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const questions = list.filter((q) => q.label.trim()).map((q) => ({ id: q.id, label: q.label, type: q.type, required: !!q.required, options: q.type === "choice" ? q.optionsText.split("\n").map((x) => x.trim()).filter(Boolean) : [] }));
      await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { questions } });
      await reloadEvents();
      setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <section>
      <div className="bar"><h1>Questions</h1></div>
      <p className="hint">Questions for <strong>{ev.name}</strong>. Build forms from these questions on the <a href="#/admin/forms">Forms</a> page.</p>
      <h2 className="section">Standard questions</h2>
      <p className="hint">Every event has these. Pick them on a form. They can't be edited.</p>
      <p className="muted">{(ev.systemQuestions || []).map((x) => x.label + (x.core ? " (always asked)" : "")).join(" · ")}</p>
      <h2 className="section">Your own questions</h2>
      <form onSubmit={save} className="form wide">
        {list.length === 0 && <p className="muted">No questions yet.</p>}
        {list.map((q, i) => (
          <div className="card" key={q.id || i}>
            <div className="regq-row">
              <input value={q.label} maxLength={120} placeholder="e.g. Job title, Company, How did you hear about us?" onChange={(e) => edit(i, { label: e.target.value })} aria-label="Question" />
              <select value={q.type} onChange={(e) => edit(i, { type: e.target.value })} aria-label="Answer type">{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <label className="check"><input type="checkbox" checked={!!q.required} onChange={(e) => edit(i, { required: e.target.checked })} /> Required</label>
              <button type="button" className="btn small ghost" onClick={() => { setSaved(false); setList(list.filter((_, j) => j !== i)); }}>Remove</button>
            </div>
            {q.type === "choice" && <label>Options, one per line<textarea rows={3} value={q.optionsText} onChange={(e) => edit(i, { optionsText: e.target.value })} /></label>}
          </div>
        ))}
        {list.length < 40 && <button type="button" className="btn ghost" onClick={() => { setSaved(false); setList([...list, { label: "", type: "text", required: false, options: [], optionsText: "" }]); }}>+ Add question</button>}
        {error && <p className="error">{error}</p>}
        {saved && <p className="notice">Saved.</p>}
        <div className="btns"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save questions"}</button></div>
      </form>
    </section>
  );
}
