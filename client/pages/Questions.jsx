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
  const [draft, setDraft] = useState(null); // the question being edited, in its own page
  const [orig, setOrig] = useState("");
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

  const opts = (x) => (x.type === "choice" ? x.optionsText.split("\n").map((o) => o.trim()).filter(Boolean) : []);
  const byName = (a, b) => a.label.localeCompare(b.label, "en-GB", { sensitivity: "base", numeric: true });
  const shown = items.filter((x) => (kind === "all" || (kind === "system") === x.system) && x.label.toLowerCase().includes(q.trim().toLowerCase())).sort(byName);
  const openItem = (x) => { setDraft({ ...x }); setOrig(JSON.stringify(x)); setSaved(false); setError(""); };
  const add = () => { openItem({ key: `new${++n}`, isNew: true, label: "", type: "text", required: false, options: [], optionsText: "", system: false }); };
  const dirty = draft && (draft.isNew ? draft.label.trim() !== "" : JSON.stringify(draft) !== orig);

  async function persist(next) {
    const sysQuestions = {};
    for (const x of next.filter((i) => i.system)) sysQuestions[x.id] = { label: x.label, type: x.type, required: !!x.required, options: opts(x) };
    const questions = next.filter((i) => !i.system && i.label.trim()).map((x) => ({ id: x.id, label: x.label, type: x.type, required: !!x.required, options: opts(x) }));
    await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { questions, sysQuestions } });
    await reloadEvents();
  }
  async function saveDraft() {
    setBusy(true); setError("");
    try {
      if (!draft.label.trim()) throw new Error("The question needs some text");
      const { isNew, ...clean } = draft;
      await persist(isNew ? [clean, ...items] : items.map((x) => (x.key === clean.key ? clean : x)));
      setDraft(null); setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function removeDraft() {
    setBusy(true); setError("");
    try { await persist(items.filter((x) => x.key !== draft.key)); setDraft(null); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  if (draft) {
    const core = draft.system && draft.core;
    const set = (patch) => setDraft({ ...draft, ...patch });
    return (
      <section>
        <div className="bar">
          <h1>{draft.isNew ? "New question" : draft.label || "Question"}</h1>
          <div className="btns nowrap">
            <button type="button" className="btn ghost" onClick={() => setDraft(null)}>← Back</button>
            <button type="button" className="btn" disabled={!dirty || busy} onClick={saveDraft}>{busy ? "Saving…" : "✓ Save"}</button>
          </div>
        </div>
        <div className="form wide">
          <label>Question<input value={draft.label} maxLength={120} onChange={(e) => set({ label: e.target.value })} autoFocus={draft.isNew} /></label>
          {!core && (
            <>
              {draft.fixedOptions && <p className="hint">Shown as a drop-down menu of every country in the ISO 3166-1 list.</p>}
              {!draft.fixedOptions && <label>Answer type<select value={draft.type} onChange={(e) => set({ type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
              {!draft.fixedOptions && draft.type === "choice" && <label>Options, one per line<textarea rows={5} value={draft.optionsText} onChange={(e) => set({ optionsText: e.target.value })} /></label>}
              <label className="check"><input type="checkbox" checked={!!draft.required} onChange={(e) => set({ required: e.target.checked })} /> Required</label>
            </>
          )}
          {core && <p className="hint">This fills in the registrant's own details, so only its wording can change.</p>}
          {draft.system && <p className="hint">Standard question: it can be edited but not removed.</p>}
          {error && <p className="error">{error}</p>}
          {!draft.system && !draft.isNew && <div className="btns"><button type="button" className="btn small ghost" disabled={busy} onClick={removeDraft}>Remove question</button></div>}
        </div>
      </section>
    );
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
      {saved && <p className="notice">Saved.</p>}
      <div className="q-list">
        {shown.length === 0 && <p className="muted">No questions match.</p>}
        {shown.map((x) => (
          <div className="q-row" key={x.key}>
            <button type="button" className="q-head" onClick={() => openItem(x)}>
              <span className="q-ico"><Icon name={x.system ? "lock" : "ask"} size={17} /></span>
              <span className="q-name">{x.label}</span>
              <span className="q-meta">{x.system && x.core ? "Registrant detail" : `${typeName(x.type)}${x.required ? " · Required" : ""}`}</span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
