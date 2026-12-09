import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import PageView from "./PageView.jsx";
import BlockStyle from "./BlockStyle.jsx";
import HeroControls from "./HeroControls.jsx";
import { moveItem, removeById, updateBlock, getBlock, totalBlocks, usePageSync, uid, insertBefore, duplicateBlock } from "./pageOps.js";
import { TYPES, BlockFields } from "./PageEditor.jsx";
import { PageEditContext } from "./pageCtx.js";

const ADD_TYPES = Object.entries(TYPES).filter(([k]) => k !== "row").map(([k, v]) => [k, v[0]]);

/** Live preview in its own tab. Drag and remove here, and the editor tab follows (and the other way round). */
export default function PagePreview({ id }) {
  const { user, can, loading, isPlatform } = useAuth();
  const [ev, setEv] = useState(null);
  const [pg, setPg] = useState(null);
  const [error, setError] = useState("");
  const [device, setDevice] = useState("desktop");
  const [history, setHistory] = useState([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const changed = useRef(false);
  const pgRef = useRef(null);
  pgRef.current = pg;

  const send = usePageSync(id, {
    onState: (page) => { setPg(page); setLinked(true); setSaved(false); },
    onSaved: () => setSaved(true),
  });

  useEffect(() => {
    if (!user) return;
    api(`/api/events/${id}`).then((d) => { setEv(d); setPg((p) => p || d.page); }).catch((e) => setError(e.message));
  }, [id, user]);
  // Ask any open editor tab for its latest (possibly unsaved) version of the page.
  useEffect(() => { if (ev) send("hello"); }, [ev, send]);
  useEffect(() => { if (changed.current && pg) { changed.current = false; send("state", { page: pg }); } }, [pg, send]);

  const apply = useCallback((blocks) => {
    const cur = pgRef.current;
    if (totalBlocks(blocks) < totalBlocks(cur.blocks)) setHistory((h) => [...h.slice(-19), cur.blocks]);
    changed.current = true;
    setSaved(false);
    setPg({ ...cur, blocks });
  }, []);
  const editPage = useCallback((patch) => { changed.current = true; setSaved(false); setPg({ ...pgRef.current, ...patch }); }, []);
  const undo = () => { const last = history[history.length - 1]; if (!last) return; setHistory(history.slice(0, -1)); changed.current = true; setSaved(false); setPg({ ...pg, blocks: last }); };

  const onText = useCallback((id, patch) => apply(updateBlock(pgRef.current.blocks, id, patch)), [apply]);
  const onAdd = useCallback((beforeId, type) => {
    const nb = { id: uid(), type, hidden: false, menuLabel: "", ...TYPES[type][1]() };
    apply(insertBefore(pgRef.current.blocks, beforeId, nb));
    setSelectedId(nb.id);
  }, [apply]);
  const onDuplicate = useCallback((id) => { const r = duplicateBlock(pgRef.current.blocks, id); if (r.id) { apply(r.blocks); setSelectedId(r.id); } }, [apply]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/events/${id}`, { method: "PATCH", body: { page: pg } });
      setSaved(true);
      send("saved");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const selected = pg && selectedId ? getBlock(pg.blocks, selectedId) : null;

  if (loading) return <main className="landing-main"><p className="muted">Loading…</p></main>;
  if (!user) return <main className="landing-main"><Login next={`#/preview/${id}`} /></main>;
  if (id === "site" ? !isPlatform : (!isPlatform && !can("events.manage"))) return <main className="landing-main"><p className="error">You don't have permission to edit this page.</p></main>;
  if (error && !ev) return <main className="landing-main"><p className="error">{error}</p></main>;
  if (!ev || !pg) return <main className="landing-main"><p className="muted">Loading…</p></main>;

  return (
    <div className={`preview-tab ${selected ? "has-inspector" : ""}`}>
      <div className="preview-bar sticky">
        <span>Click any text to edit it · <b>+</b> between blocks adds one · drag <b>⠿</b> to move · <b>⧉</b> copies{linked ? " · linked to the editor" : ""}</span>
        <span className="btns">
          {error && <span className="error">{error}</span>}
          {history.length > 0 && <button type="button" className="btn small ghost" onClick={undo}>Undo</button>}
          {[["desktop", "Computer"], ["tablet", "Tablet"], ["phone", "Phone"]].map(([k, l]) => <button key={k} type="button" className={`btn small ${device === k ? "" : "ghost"}`} onClick={() => setDevice(k)}>{l}</button>)}
          <button type="button" className="btn small" disabled={busy} onClick={save}>{busy ? "Saving…" : saved ? "Saved ✓" : "Save"}</button>
        </span>
      </div>
      <div className={`preview-frame ${device}`}>
        <PageView ev={ev} page={pg} preview selectedId={selected?.id} onSelect={setSelectedId} onHeroEdit={editPage} onText={onText} onAdd={onAdd} onDuplicate={onDuplicate} addTypes={ADD_TYPES}
          onMove={(src, dest) => apply(moveItem(pg.blocks, src, dest))}
          onRemove={(id) => { if (id === selectedId) setSelectedId(null); apply(removeById(pg.blocks, id)); }}
          right={<a href="#/account" onClick={(e) => e.preventDefault()}>{user.firstName || user.name}</a>} />
      </div>
      {selected && (
        <div className={`inspector ${selected.type === "banner" ? "hero-inspector" : ""}`}>
          <div className="blk-head"><b>{selected.type === "row" ? "Row" : TYPES[selected.type]?.[0] || selected.type}: edit</b><button type="button" className="btn small ghost" onClick={() => setSelectedId(null)}>Done</button></div>
          {selected.type === "banner" && <HeroControls pg={pg} edit={editPage} />}
          {selected.type === "title" && <label>Headline<input value={pg.headline} onChange={(e) => editPage({ headline: e.target.value })} maxLength={120} placeholder={ev.name} /></label>}
          {selected.type === "intro" && <label>Introduction<textarea rows={3} value={pg.intro} onChange={(e) => editPage({ intro: e.target.value })} maxLength={2000} /></label>}
          {!["row", "banner", "title", "intro"].includes(selected.type) && (
            <details className="style-details" open><summary>Content (pictures, links and other settings)</summary>
              <PageEditContext.Provider value={{ pg, edit: editPage }}><div className="form"><BlockFields b={selected} set={(patch) => apply(updateBlock(pg.blocks, selected.id, patch))} moveOut={() => {}} /></div></PageEditContext.Provider>
            </details>
          )}
          <BlockStyle b={selected} set={(patch) => apply(updateBlock(pg.blocks, selected.id, patch))} />
        </div>
      )}
    </div>
  );
}
