import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import { Icon } from "../icons.jsx";

const siteBase = () => (/onrender\.com$/.test(location.hostname) ? "https://participate-online.com" : location.origin);
const copyText = (t) => { try { navigator.clipboard.writeText(t); } catch {} };
async function downloadResponses(id) {
  const res = await fetch(`/api/admin/forms/${id}/responses.csv`, { credentials: "same-origin" });
  if (!res.ok) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob()); a.download = `form-${id}.csv`; a.click();
}
const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

/** Registration forms for the selected event: pages in the order you choose. Each page holds questions. */
export default function Forms() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [list, setList] = useState([]);
  const [openKey, setOpenKey] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setList((ev?.forms || []).map((f) => ({ ...f, key: f.id, pageIds: f.pageIds || [], required: f.required || [] }))); }, [activeEvent, events]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/forms" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit forms.</p>;
  if (!ev) return <section><h1>Forms</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const pages = ev.pages || [];
  const pageById = new Map(pages.map((p) => [p.id, p]));
  const qById = new Map([...(ev.systemQuestions || []), ...(ev.questions || [])].map((q) => [q.id, q]));
  const hasEmail = (f) => f.pageIds.some((id) => (pageById.get(id)?.questionIds || []).includes("sys-email"));
  const edit = (key, patch) => { setSaved(false); setList(list.map((f) => (f.key === key ? { ...f, ...patch } : f))); };
  const add = () => { const key = `new${Date.now()}`; setSaved(false); setList([...list, { key, name: "", description: "", pageIds: [], required: [] }]); setOpenKey(key); };

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { forms: list.filter((f) => f.name.trim()).map(({ key, id, questionIds, ...f }) => ({ ...(String(key).startsWith("new") ? {} : { id }), ...f })) } });
      await reloadEvents();
      setSaved(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <section>
      <div className="bar"><h1>Forms</h1></div>
      <p className="hint">Registration forms for <strong>{ev.name}</strong>. Build a form by adding pages in any order. Pages and their questions are made on the <a href="#/admin/pages">Pages</a> and <a href="#/admin/questions">Questions</a> pages. Choose a form on each webinar.</p>
      <form onSubmit={save} className="form wide">
        {list.length === 0 && <p className="muted">No forms yet.</p>}
        {list.map((f) => {
          const isOpen = openKey === f.key;
          const free = pages.filter((p) => !f.pageIds.includes(p.id));
          const total = new Set(f.pageIds.flatMap((id) => pageById.get(id)?.questionIds || [])).size;
          return (
            <div className={`q-row ${isOpen ? "open" : ""}`} key={f.key}>
              <button type="button" className="q-head" aria-expanded={isOpen} onClick={() => setOpenKey(isOpen ? null : f.key)}>
                <span className="q-ico"><Icon name="form" size={17} /></span>
                <span className="q-name">{f.name || "New form"}</span>
                <span className="q-meta">{f.pageIds.length} page{f.pageIds.length === 1 ? "" : "s"} · {total} question{total === 1 ? "" : "s"}</span>
              </button>
              {isOpen && (
                <div className="q-edit">
                  <label>Form name<input value={f.name} maxLength={80} placeholder="e.g. Standard registration" onChange={(e) => edit(f.key, { name: e.target.value })} /></label>
                  <label>Description (optional)<input value={f.description || ""} maxLength={300} onChange={(e) => edit(f.key, { description: e.target.value })} /></label>
                  {!String(f.key).startsWith("new") ? (
                    <div className="card">
                      <b>Web address</b>
                      <p><a href={`${siteBase()}/form/${f.id}`} target="_blank" rel="noopener noreferrer">{siteBase()}/form/{f.id}</a></p>
                      <div className="btns">
                        <button type="button" className="btn small ghost" onClick={() => copyText(`${siteBase()}/form/${f.id}`)}>Copy link</button>
                        <button type="button" className="btn small ghost" onClick={() => downloadResponses(f.id)}>Download responses</button>
                      </div>
                    </div>
                  ) : <p className="hint">Save this form to get its web address.</p>}
                  {!hasEmail(f) && <p className="hint">This form has no Email Address question. Signed-in people can still register, but guests can't. Add Email Address to one of its pages if guests should register.</p>}
                  {f.pageIds.length === 0 && <p className="muted">No pages yet. Add one below.</p>}
                  {f.pageIds.map((pid, i) => {
                    const p = pageById.get(pid);
                    if (!p) return null;
                    return (
                      <div className="card" key={pid}>
                        <div className="regq-row">
                          <b className="q-name">{i + 1}. {p.name}</b>
                          <button type="button" className="btn small ghost" disabled={i === 0} onClick={() => edit(f.key, { pageIds: move(f.pageIds, i, -1) })}>Up</button>
                          <button type="button" className="btn small ghost" disabled={i === f.pageIds.length - 1} onClick={() => edit(f.key, { pageIds: move(f.pageIds, i, 1) })}>Down</button>
                          <button type="button" className="btn small ghost" onClick={() => edit(f.key, { pageIds: f.pageIds.filter((x) => x !== pid) })}>Remove</button>
                        </div>
                        {p.questionIds.length === 0 && <p className="muted">This page has no questions yet.</p>}
                        {p.questionIds.map((qid) => { const q = qById.get(qid); return q && (
                          <label className="check" key={qid}><input type="checkbox" checked={f.required.includes(qid) || !!q.required} disabled={!!q.required} onChange={(e) => edit(f.key, { required: e.target.checked ? [...f.required, qid] : f.required.filter((x) => x !== qid) })} /> {q.label} <span className="muted">· required</span></label>
                        ); })}
                      </div>
                    );
                  })}
                  {free.length > 0 && (
                    <label>Add a page<select value="" onChange={(e) => e.target.value && edit(f.key, { pageIds: [...f.pageIds, e.target.value] })}>
                      <option value="">Choose a page…</option>
                      {free.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select></label>
                  )}
                  {pages.length === 0 && <p className="hint">You haven't made any pages yet. <a href="#/admin/pages">Make one on the Pages page.</a></p>}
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
