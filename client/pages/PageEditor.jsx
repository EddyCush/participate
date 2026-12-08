import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import PageView from "./PageView.jsx";

const uid = () => Math.random().toString(16).slice(2, 10);
const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };
const toLocal = (iso) => { if (!iso) return ""; const d = new Date(iso); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

const TYPES = {
  heading: ["Heading", () => ({ text: "Heading", size: "h2", align: "left" })],
  text: ["Text", () => ({ title: "", body: "", imageUrl: "" })],
  image: ["Image", () => ({ url: "", caption: "", link: "", width: "full" })],
  video: ["Video", () => ({ url: "", caption: "" })],
  button: ["Button", () => ({ label: "Button", url: "", style: "solid", align: "left" })],
  columns: ["Columns", () => ({ cols: [{ title: "", body: "", imageUrl: "" }, { title: "", body: "", imageUrl: "" }] })],
  gallery: ["Image gallery or logos", () => ({ title: "", images: [] })],
  speakers: ["Speakers or team", () => ({ title: "Speakers", people: [] })],
  agenda: ["Agenda", () => ({ title: "Agenda", items: [] })],
  countdown: ["Countdown", () => ({ label: "Starts in", target: "" })],
  faq: ["FAQ", () => ({ title: "FAQ", items: [] })],
  contact: ["Contact", () => ({ title: "Contact", text: "", email: "" })],
  divider: ["Divider", () => ({})],
  spacer: ["Spacer", () => ({ size: "medium" })],
  webinars: ["Webinar list", () => ({ title: "Webinars" })],
  row: ["Row: side by side or grid", () => ({ perRow: 2, widths: "equal", valign: "top", gap: "medium", children: [] })],
};

function Field({ label, children, hint }) { return <label>{label}{children}{hint && <span className="hint">{hint}</span>}</label>; }
const Sel = ({ value, onChange, options }) => <select value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;

/** A list of sub-items (column, picture, person, question…) with add and remove. */
function Items({ list, blank, max, onChange, render, add }) {
  return (
    <>
      {list.map((it, i) => (
        <div className="sub-row" key={i}>
          {render(it, (patch) => onChange(list.map((x, j) => (j === i ? { ...x, ...patch } : x))))}
          <div className="btns">
            <button type="button" className="btn small ghost" disabled={i === 0} onClick={() => onChange(move(list, i, -1))}>Up</button>
            <button type="button" className="btn small ghost" disabled={i === list.length - 1} onClick={() => onChange(move(list, i, 1))}>Down</button>
            <button type="button" className="btn small ghost" onClick={() => onChange(list.filter((_, j) => j !== i))}>Remove</button>
          </div>
        </div>
      ))}
      {list.length < max && <button type="button" className="btn small ghost" onClick={() => onChange([...list, blank()])}>{add}</button>}
    </>
  );
}

function BlockFields({ b, set, moveOut }) {
  const t = (k, label, extra = {}) => <Field label={label}><input value={b[k] || ""} onChange={(e) => set({ [k]: e.target.value })} {...extra} /></Field>;
  const area = (k, label, rows = 4) => <Field label={label} hint="Blank line = new paragraph. Use - for bullets, **bold**, *italic*, [text](https://link)."><textarea rows={rows} value={b[k] || ""} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  switch (b.type) {
    case "heading": return <>{t("text", "Heading text", { maxLength: 120 })}<Field label="Size"><Sel value={b.size} onChange={(v) => set({ size: v })} options={[["h1", "Large"], ["h2", "Medium"], ["h3", "Small"]]} /></Field><Field label="Alignment"><Sel value={b.align} onChange={(v) => set({ align: v })} options={[["left", "Left"], ["center", "Centre"]]} /></Field></>;
    case "text": return <>{t("title", "Title (optional)", { maxLength: 80 })}{area("body", "Text", 5)}{t("imageUrl", "Image address (optional)", { placeholder: "https://…" })}</>;
    case "image": return <>{t("url", "Image address", { placeholder: "https://…" })}{t("caption", "Caption (optional)")}{t("link", "Link when clicked (optional)", { placeholder: "https://…" })}<Field label="Width"><Sel value={b.width} onChange={(v) => set({ width: v })} options={[["full", "Full width"], ["half", "Half width"]]} /></Field></>;
    case "video": return <>{t("url", "Video link", { placeholder: "A YouTube or Vimeo link, https://…" })}{t("caption", "Caption (optional)")}</>;
    case "button": return <>{t("label", "Button label", { maxLength: 40 })}{t("url", "Link", { placeholder: "https://…" })}<Field label="Style"><Sel value={b.style} onChange={(v) => set({ style: v })} options={[["solid", "Solid"], ["outline", "Outline"]]} /></Field><Field label="Alignment"><Sel value={b.align} onChange={(v) => set({ align: v })} options={[["left", "Left"], ["center", "Centre"]]} /></Field></>;
    case "columns": return <Items list={b.cols} blank={() => ({ title: "", body: "", imageUrl: "" })} max={3} add="+ Add column" onChange={(cols) => set({ cols })} render={(c, up) => <><input placeholder="Column title" value={c.title} onChange={(e) => up({ title: e.target.value })} /><textarea rows={3} placeholder="Column text" value={c.body} onChange={(e) => up({ body: e.target.value })} /><input placeholder="Image address (optional) https://…" value={c.imageUrl} onChange={(e) => up({ imageUrl: e.target.value })} /></>} />;
    case "gallery": return <>{t("title", "Title (optional)")}<Items list={b.images} blank={() => ({ url: "", caption: "", link: "" })} max={8} add="+ Add picture" onChange={(images) => set({ images })} render={(g, up) => <><input placeholder="Image address https://…" value={g.url} onChange={(e) => up({ url: e.target.value })} /><input placeholder="Caption (optional)" value={g.caption} onChange={(e) => up({ caption: e.target.value })} /><input placeholder="Link (optional) https://…" value={g.link} onChange={(e) => up({ link: e.target.value })} /></>} /></>;
    case "speakers": return <>{t("title", "Title")}<Items list={b.people} blank={() => ({ name: "", role: "", bio: "", photoUrl: "" })} max={12} add="+ Add person" onChange={(people) => set({ people })} render={(p, up) => <><input placeholder="Name" value={p.name} onChange={(e) => up({ name: e.target.value })} /><input placeholder="Job title" value={p.role} onChange={(e) => up({ role: e.target.value })} /><textarea rows={2} placeholder="Short bio" value={p.bio} onChange={(e) => up({ bio: e.target.value })} /><input placeholder="Photo address (optional) https://…" value={p.photoUrl} onChange={(e) => up({ photoUrl: e.target.value })} /></>} /></>;
    case "agenda": return <>{t("title", "Title")}<Items list={b.items} blank={() => ({ time: "", title: "", detail: "" })} max={20} add="+ Add item" onChange={(items) => set({ items })} render={(a, up) => <><input placeholder="Time, e.g. 10:00" value={a.time} onChange={(e) => up({ time: e.target.value })} /><input placeholder="Title" value={a.title} onChange={(e) => up({ title: e.target.value })} /><input placeholder="Details (optional)" value={a.detail} onChange={(e) => up({ detail: e.target.value })} /></>} /></>;
    case "countdown": return <>{t("label", "Label")}<Field label="Counts down to"><input type="datetime-local" value={toLocal(b.target)} onChange={(e) => set({ target: e.target.value ? new Date(e.target.value).toISOString() : "" })} /></Field></>;
    case "faq": return <>{t("title", "Title")}<Items list={b.items} blank={() => ({ q: "", a: "" })} max={15} add="+ Add question" onChange={(items) => set({ items })} render={(f, up) => <><input placeholder="Question" value={f.q} onChange={(e) => up({ q: e.target.value })} /><textarea rows={2} placeholder="Answer" value={f.a} onChange={(e) => up({ a: e.target.value })} /></>} /></>;
    case "contact": return <>{t("title", "Title")}{area("text", "Text", 3)}{t("email", "Contact email (optional)", { type: "email" })}</>;
    case "spacer": return <Field label="Size"><Sel value={b.size} onChange={(v) => set({ size: v })} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} /></Field>;
    case "webinars": return t("title", "Title");
    case "row": return <RowFields b={b} set={set} moveOut={moveOut} />;
    default: return null;
  }
}

const CHILD_TYPES = Object.entries(TYPES).filter(([k]) => k !== "row");

/** A row puts blocks side by side (2 to 4 per row); more blocks than columns wrap into a grid. */
function RowFields({ b, set, moveOut }) {
  const [add, setAdd] = useState("text");
  const kids = b.children;
  const upd = (i, patch) => set({ children: kids.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <>
      <Field label="Blocks per row" hint="Add more blocks than columns and they wrap into a grid."><Sel value={String(b.perRow)} onChange={(v) => set({ perRow: Number(v) })} options={[["1", "1 (stacked)"], ["2", "2 (side by side)"], ["3", "3"], ["4", "4"]]} /></Field>
      {Number(b.perRow) === 2 && <Field label="Column widths"><Sel value={b.widths} onChange={(v) => set({ widths: v })} options={[["equal", "Equal"], ["wide-left", "Wider on the left"], ["wide-right", "Wider on the right"]]} /></Field>}
      <Field label="Line up"><Sel value={b.valign} onChange={(v) => set({ valign: v })} options={[["top", "Top"], ["center", "Middle"]]} /></Field>
      <Field label="Space between"><Sel value={b.gap} onChange={(v) => set({ gap: v })} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} /></Field>
      {kids.map((c, i) => (
        <div key={c.id} className={`blk ${c.hidden ? "hidden-blk" : ""}`}>
          <div className="blk-head">
            <b>{i + 1}. {TYPES[c.type]?.[0] || c.type}{c.hidden ? " (hidden)" : ""}</b>
            <div className="btns">
              <button type="button" className="btn small ghost" disabled={i === 0} onClick={() => set({ children: move(kids, i, -1) })}>Up</button>
              <button type="button" className="btn small ghost" disabled={i === kids.length - 1} onClick={() => set({ children: move(kids, i, 1) })}>Down</button>
              <button type="button" className="btn small ghost" onClick={() => upd(i, { hidden: !c.hidden })}>{c.hidden ? "Show" : "Hide"}</button>
              <button type="button" className="btn small ghost" onClick={() => moveOut(i)}>Move out of row</button>
              <button type="button" className="btn small ghost" onClick={() => set({ children: kids.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          </div>
          <BlockFields b={c} set={(patch) => upd(i, patch)} />
        </div>
      ))}
      {kids.length < 12 && (
        <div className="regq-row">
          <Sel value={add} onChange={setAdd} options={CHILD_TYPES.map(([k, v]) => [k, v[0]])} />
          <button type="button" className="btn small" onClick={() => set({ children: [...kids, { id: uid(), type: add, hidden: false, menuLabel: "", ...TYPES[add][1]() }] })}>+ Add to row</button>
        </div>
      )}
    </>
  );
}

/** Public Page: edit the landing page registrants see for the active event, with a live preview. */
export default function PageEditor() {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [pg, setPg] = useState(null);
  const [webinars, setWebinars] = useState([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState("edit"); // small screens: edit | preview
  const [phone, setPhone] = useState(false);
  const [newType, setNewType] = useState("text");
  const [history, setHistory] = useState([]);

  useEffect(() => {
    setSaved(false);
    setHistory([]);
    if (!ev) return setPg(null);
    setPg({ ...ev.page, blocks: ev.page.blocks.map((b) => ({ ...b })) });
    api(`/api/events/${ev.id}`).then((d) => setWebinars(d.webinars)).catch(() => {});
  }, [activeEvent, events.length]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/page" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to edit the public page.</p>;
  if (!ev) return <section><h1>Public Page</h1><p className="notice">Choose an event first. <a href="#/admin">Go to Events</a></p></section>;
  if (!pg) return <p className="muted">Loading…</p>;

  const total = (list) => list.reduce((n, b) => n + 1 + (b.children ? b.children.length : 0), 0);
  // Removing anything keeps a copy so it can be undone.
  const edit = (patch) => {
    setSaved(false);
    if (patch.blocks && total(patch.blocks) < total(pg.blocks)) setHistory((h) => [...h.slice(-19), pg.blocks]);
    setPg((p) => ({ ...p, ...patch }));
  };
  const undo = () => { const last = history[history.length - 1]; if (!last) return; setHistory(history.slice(0, -1)); setSaved(false); setPg((p) => ({ ...p, blocks: last })); };
  const removeAt = (i) => setBlocks(pg.blocks.filter((_, j) => j !== i));
  const removeChild = (i, ci) => setBlocks(pg.blocks.map((b, j) => (j === i ? { ...b, children: b.children.filter((_, k) => k !== ci) } : b)));
  const set = (k) => (e) => edit({ [k]: e.target.value });
  const setBlocks = (blocks) => edit({ blocks });
  const patchBlock = (i, patch) => setBlocks(pg.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  // Called by the preview when a block is dropped: put it before block `before` (null = the end).
  const reorder = (from, before) => {
    setPg((p) => {
      const list = [...p.blocks];
      const [item] = list.splice(from, 1);
      let at = before === null ? list.length : before > from ? before - 1 : before;
      list.splice(at, 0, item);
      return { ...p, blocks: list };
    });
    setSaved(false);
  };
  const addBlock = () => setBlocks([...pg.blocks, { id: uid(), type: newType, hidden: false, menuLabel: "", ...TYPES[newType][1]() }]);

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

  const previewEv = { ...ev, webinars };
  return (
    <section>
      <div className="bar">
        <div>
          <p className="small"><a href="#/admin">← Events</a></p>
          <h1>Public Page · {ev.name}</h1>
          <p className="muted small">What registrants see when they sign in. The preview updates as you type; nothing goes live until you save.</p>
        </div>
        <a className="btn ghost" href={`#/e/${ev.id}`} target="_blank" rel="noopener noreferrer">View page ↗</a>
      </div>

      <div className="editor-tabs">
        <button type="button" className={`btn small ${view === "edit" ? "" : "ghost"}`} onClick={() => setView("edit")}>Edit</button>
        <button type="button" className={`btn small ${view === "preview" ? "" : "ghost"}`} onClick={() => setView("preview")}>Preview</button>
      </div>

      <div className={`editor-grid show-${view}`}>
        <form className="form edit-pane" onSubmit={save}>
          <fieldset>
            <legend>Look and feel</legend>
            <Field label="Theme"><Sel value={pg.theme} onChange={(v) => edit({ theme: v })} options={[["dark", "Dark"], ["light", "Light"]]} /></Field>
            <Field label="Font"><Sel value={pg.font} onChange={(v) => edit({ font: v })} options={[["sans", "Modern (sans-serif)"], ["serif", "Classic (serif)"]]} /></Field>
            <Field label="Accent colour"><input value={pg.accent} onChange={set("accent")} placeholder="#8b7cff" maxLength={7} /></Field>
            <Field label="Logo address (menu bar)"><input value={pg.logoUrl} onChange={set("logoUrl")} placeholder="https://…" /></Field>
            <Field label="Background image address"><input value={pg.bgUrl} onChange={set("bgUrl")} placeholder="https://…" /></Field>
          </fieldset>

          <fieldset>
            <legend>Top of the page</legend>
            <Field label="Headline"><input value={pg.headline} onChange={set("headline")} maxLength={120} placeholder={ev.name} /></Field>
            <Field label="Introduction" hint="Blank line = new paragraph. Use - for bullets, **bold**, *italic*, [text](https://link)."><textarea rows={4} value={pg.intro} onChange={set("intro")} maxLength={2000} /></Field>
            <Field label="Banner image address"><input value={pg.heroUrl} onChange={set("heroUrl")} placeholder="https://…" /></Field>
            <Field label="Banner height"><Sel value={pg.heroHeight} onChange={(v) => edit({ heroHeight: v })} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} /></Field>
            <label className="check"><input type="checkbox" checked={pg.heroOverlay} onChange={(e) => edit({ heroOverlay: e.target.checked })} /> Show the headline on top of the banner image</label>
          </fieldset>

          <fieldset>
            <legend>Page content</legend>
            <p className="hint">Add blocks and put them in any order. Give a block a menu name to add it to the menu bar.</p>
            {pg.blocks.map((b, i) => (
              <div key={b.id} className={`blk ${b.hidden ? "hidden-blk" : ""}`}>
                <div className="blk-head">
                  <b>{TYPES[b.type]?.[0] || b.type}{b.hidden ? " (hidden)" : ""}</b>
                  <div className="btns">
                    <button type="button" className="btn small ghost" disabled={i === 0} onClick={() => setBlocks(move(pg.blocks, i, -1))}>Up</button>
                    <button type="button" className="btn small ghost" disabled={i === pg.blocks.length - 1} onClick={() => setBlocks(move(pg.blocks, i, 1))}>Down</button>
                    {i > 0 && pg.blocks[i - 1].type === "row" && b.type !== "row" && pg.blocks[i - 1].children.length < 12 && (
                      <button type="button" className="btn small ghost" onClick={() => setBlocks(pg.blocks.flatMap((x, j) => (j === i - 1 ? [{ ...x, children: [...x.children, b] }] : j === i ? [] : [x])))}>Move into row above</button>
                    )}
                    <button type="button" className="btn small ghost" onClick={() => patchBlock(i, { hidden: !b.hidden })}>{b.hidden ? "Show" : "Hide"}</button>
                    <button type="button" className="btn small ghost" onClick={() => { const c = JSON.parse(JSON.stringify(b)); c.id = uid(); setBlocks([...pg.blocks.slice(0, i + 1), c, ...pg.blocks.slice(i + 1)]); }}>Duplicate</button>
                    <button type="button" className="btn small ghost" onClick={() => setBlocks(pg.blocks.filter((_, j) => j !== i))}>Remove</button>
                  </div>
                </div>
                <BlockFields b={b} set={(patch) => patchBlock(i, patch)} moveOut={(ci) => { const child = b.children[ci]; const rest = b.children.filter((_, j) => j !== ci); setBlocks([...pg.blocks.slice(0, i), { ...b, children: rest }, child, ...pg.blocks.slice(i + 1)]); }} />
                {!["divider", "spacer"].includes(b.type) && <Field label="Name in menu bar (optional)"><input value={b.menuLabel || ""} maxLength={30} onChange={(e) => patchBlock(i, { menuLabel: e.target.value })} /></Field>}
              </div>
            ))}
            {pg.blocks.length < 40 && (
              <div className="regq-row">
                <Sel value={newType} onChange={setNewType} options={Object.entries(TYPES).map(([k, v]) => [k, v[0]])} />
                <button type="button" className="btn small" onClick={addBlock}>+ Add block</button>
              </div>
            )}
          </fieldset>

          <fieldset>
            <legend>Extra menu links</legend>
            <p className="hint">Links to other websites at the end of the menu bar. Up to 6.</p>
            <Items list={pg.menu} blank={() => ({ id: uid(), label: "", url: "" })} max={6} add="+ Add link" onChange={(menu) => edit({ menu })} render={(m, up) => <><input placeholder="Label" maxLength={30} value={m.label} onChange={(e) => up({ label: e.target.value })} /><input placeholder="https://…" value={m.url} onChange={(e) => up({ url: e.target.value })} /></>} />
          </fieldset>

          <fieldset>
            <legend>Footer</legend>
            <Field label="Footer text"><input value={pg.footer.text} maxLength={300} onChange={(e) => edit({ footer: { ...pg.footer, text: e.target.value } })} /></Field>
            <Items list={pg.footer.links} blank={() => ({ label: "", url: "" })} max={4} add="+ Add footer link" onChange={(links) => edit({ footer: { ...pg.footer, links } })} render={(l, up) => <><input placeholder="Label" maxLength={30} value={l.label} onChange={(e) => up({ label: e.target.value })} /><input placeholder="https://…" value={l.url} onChange={(e) => up({ url: e.target.value })} /></>} />
          </fieldset>

          {error && <p className="error">{error}</p>}
          <div className="btns"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save page"}</button>{saved && <span className="muted">Saved. The live page is updated.</span>}</div>
        </form>

        <aside className="preview-pane">
          <div className="preview-bar">
            <span>Live preview · drag <b>⠿</b> to move, <b>✕</b> to remove</span>
            <span className="btns">
              {history.length > 0 && <button type="button" className="btn small ghost" onClick={undo}>Undo</button>}
              <button type="button" className="btn small" disabled={busy} onClick={save}>{busy ? "Saving…" : saved ? "Saved ✓" : "Save"}</button><button type="button" className={`btn small ${phone ? "ghost" : ""}`} onClick={() => setPhone(false)}>Desktop</button><button type="button" className={`btn small ${phone ? "" : "ghost"}`} onClick={() => setPhone(true)}>Phone</button></span>
          </div>
          <div className="preview-scroll"><div className={`preview-frame ${phone ? "phone" : ""}`}><PageView ev={previewEv} page={pg} preview onReorder={reorder} onRemove={removeAt} onRemoveChild={removeChild} right={<a href="#/account" onClick={(e) => e.preventDefault()}>{user.firstName || user.name}</a>} /></div></div>
        </aside>
      </div>
    </section>
  );
}
