import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import { Icon } from "../icons.jsx";

const TYPES = [["text", "Short answer"], ["longtext", "Long answer"], ["choice", "Choose one"]];
const typeName = (t) => TYPES.find(([v]) => v === t)?.[1] || "Short answer";
let n = 0;

/** Every question for the selected event, standard and your own, as one searchable list. All of them can be edited. */
export default function Questions() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ev) return;
    const all = [...(ev.systemQuestions || []).map((x) => ({ ...x, system: true })), ...(ev.questions || []).map((x) => ({ ...x, system: false }))]
      .map((x) => ({ ...x, key: x.id, optionsText: (x.options || []).join("\n") }));
    all.sort((a, b) => a.label.localeCompare(b.label));
    setItems(all);
  }, [activeEvent, events]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/questions" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit questions.</p>;
  if (!ev) return <section><h1>Questions</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const edit = (key, patch) => { setSaved(false); setItems(items.map((x) => (x.key === key ? { ...x, ...patch } : x))); };
  const add = () => { const key = `new${++n}`; setItems([{ key, label: "", type: "text", required: false, options: [], optionsText: "", system: false }, ...items]); setOpen(key); setKind("all"); setQ(""); };
  const shown = items.filter((x) => (kind === "all" || (kind === "system") === x.system) && x.label.toLowerCase().includes(q.trim().toLowerCase()));
  const opts = (x) => (x.type === "choice" ? x.optionsText.split("\n").map((o) => o.trim()).filter(Boolean) : []);

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const sysQuestions = {};
      for (const x of items.filter((i) => i.system)) sysQuestions[x.id] = { label: x.label, type: x.type, required: !!x.required, options: opts(x) };
      const questions = items.filter((i) => !i.system && i.label.trim()).map((x) => ({ id: x.id, label: x.label, type: x.type, required: !!x.required, options: opts(x) }));
      await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { questions, sysQuestions } });
      await reloadEvents();
      setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <section>
      <div className="bar"><h1>Questions</h1></div>
      <p className="hint">All the questions for <strong>{ev.name}</strong>. Tap one to edit it, then put questions on a form on the <a href="#/admin/forms">Forms</a> page.</p>
      <div className="q-toolbar">
        <input type="search" className="q-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search questions" />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Show">
          <option value="all">All</option><option value="system">System</option><option value="custom">Custom</option>
        </select>
        <button type="button" className="btn" onClick={add}>+ Add</button>
      </div>
      <form onSubmit={save}>
        <div className="q-list">
          {shown.length === 0 && <p className="muted">No questions match.</p>}
          {shown.map((x) => {
            const isOpen = open === x.key;
            const core = x.system && x.core;
            return (
              <div className={`q-row ${isOpen ? "open" : ""}`} key={x.key}>
                <button type="button" className="q-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : x.key)}>
                  <span className="q-ico">{x.system ? <Icon name="lock" size={17} /> : <Icon name="ask" size={17} />}</span>
                  <span className="q-name">{x.label || "New question"}</span>
                  <span className="q-meta">{core ? "Always asked" : `${typeName(x.type)}${x.required ? " · Required" : ""}`}</span>
                </button>
                {isOpen && (
                  <div className="q-edit">
                    <label>Question<input value={x.label} maxLength={120} onChange={(e) => edit(x.key, { label: e.target.value })} autoFocus /></label>
                    {!core && (
                      <>
                        <label>Answer type<select value={x.type} onChange={(e) => edit(x.key, { type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                        {x.type === "choice" && <label>Options, one per line<textarea rows={4} value={x.optionsText} onChange={(e) => edit(x.key, { optionsText: e.target.value })} /></label>}
                        <label className="check"><input type="checkbox" checked={!!x.required} onChange={(e) => edit(x.key, { required: e.target.checked })} /> Required</label>
                      </>
                    )}
                    {core && <p className="hint">This is always asked on every registration, so only its wording can change.</p>}
                    {!x.system && <div className="btns"><button type="button" className="btn small ghost" onClick={() => { setSaved(false); setItems(items.filter((i) => i.key !== x.key)); setOpen(null); }}>Remove</button></div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {error && <p className="error">{error}</p>}
        {saved && <p className="notice">Saved.</p>}
        <div className="btns q-save"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div>
      </form>
    </section>
  );
}
