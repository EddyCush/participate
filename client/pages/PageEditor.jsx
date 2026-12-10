import { useContext, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import ImageInput from "./ImageInput.jsx";
import VideoInput from "./VideoInput.jsx";
import HeroControls from "./HeroControls.jsx";
import { PageEditContext } from "./pageCtx.js";
import BlockStyle from "./BlockStyle.jsx";
import { uid, move, totalBlocks, usePageSync } from "./pageOps.js";

const toLocal = (iso) => { if (!iso) return ""; const d = new Date(iso); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

export const TYPES = {
  heading: ["Heading", () => ({ text: "Heading", size: "h2", align: "left" })],
  text: ["Text", () => ({ title: "", body: "", imageUrl: "" })],
  image: ["Image", () => ({ url: "", caption: "", link: "", width: "full" })],
  video: ["Video", () => ({ url: "", caption: "" })],
  button: ["Button", () => ({ label: "Button", url: "", look: "solid", size: "medium", align: "left" })],
  columns: ["Columns", () => ({ cols: [{ title: "", body: "", imageUrl: "" }, { title: "", body: "", imageUrl: "" }] })],
  gallery: ["Image gallery or logos", () => ({ title: "", images: [] })],
  speakers: ["Speakers or team", () => ({ title: "Speakers", people: [] })],
  agenda: ["Agenda", () => ({ title: "Agenda", items: [] })],
  countdown: ["Countdown", () => ({ label: "Starts in", target: "" })],
  faq: ["FAQ", () => ({ title: "FAQ", items: [] })],
  contact: ["Contact", () => ({ title: "Contact", text: "", email: "" })],
  hero: ["Hero: headline, buttons and featured webinar", () => ({ headline: "Your next webinar is one click away", text: "Find an event, register, and join live with chat and questions. No downloads.", btn1Label: "Find a webinar", btn1Url: "#webinars", btn2Label: "Sign in", btn2Url: "#/login", imageUrl: "" })],
  banner: ["Banner image (crop and adjust)", () => ({})],
  title: ["Headline and dates", () => ({})],
  intro: ["Introduction text", () => ({})],
  divider: ["Divider", () => ({})],
  spacer: ["Spacer", () => ({ size: "medium" })],
  webinars: ["Webinar list", () => ({ title: "Webinars" })],
  row: ["Row: side by side or grid", () => ({ perRow: 2, widths: "equal", valign: "top", gap: "medium", layout: "grid", justify: "start", children: [] })],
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

export function BlockFields({ b, set, moveOut }) {
  const pc = useContext(PageEditContext);
  const t = (k, label, extra = {}) => <Field label={label}><input value={b[k] || ""} onChange={(e) => set({ [k]: e.target.value })} {...extra} /></Field>;
  const area = (k, label, rows = 4) => <Field label={label} hint="Blank line = new paragraph. Use - for bullets, **bold**, *italic*, [text](https://link)."><textarea rows={rows} value={b[k] || ""} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  switch (b.type) {
    case "heading": return <>{t("text", "Heading text", { maxLength: 120 })}<Field label="Size"><Sel value={b.size} onChange={(v) => set({ size: v })} options={[["h1", "Large"], ["h2", "Medium"], ["h3", "Small"]]} /></Field><Field label="Alignment"><Sel value={b.align} onChange={(v) => set({ align: v })} options={[["left", "Left"], ["center", "Centre"]]} /></Field></>;
    case "text": return <>{t("title", "Title (optional)", { maxLength: 80 })}{area("body", "Text", 5)}<Field label="Image (optional)"><ImageInput value={b.imageUrl} onChange={(v) => set({ imageUrl: v })} /></Field></>;
    case "image": return <><Field label="Image"><ImageInput value={b.url} onChange={(v) => set({ url: v })} /></Field>{t("caption", "Caption (optional)")}{t("link", "Link when clicked (optional)", { placeholder: "https://…" })}<Field label="Width"><Sel value={b.width} onChange={(v) => set({ width: v })} options={[["full", "Full width"], ["half", "Half width"]]} /></Field></>;
    case "video": return <><Field label="Video"><VideoInput value={b.url} onChange={(v) => set({ url: v })} /></Field><label className="check"><input type="checkbox" checked={!!b.autoplay} onChange={(e) => set({ autoplay: e.target.checked })} /> Play automatically (starts muted, because browsers block sound until someone taps)</label>{t("caption", "Caption (optional)")}</>;
    case "button": return <>{t("label", "Button label", { maxLength: 40 })}{t("url", "Link", { placeholder: "https://…" })}<Field label="Alignment"><Sel value={b.align} onChange={(v) => set({ align: v })} options={[["left", "Left"], ["center", "Centre"]]} /></Field></>;
    case "columns": return <Items list={b.cols} blank={() => ({ title: "", body: "", imageUrl: "" })} max={3} add="+ Add column" onChange={(cols) => set({ cols })} render={(c, up) => <><input placeholder="Column title" value={c.title} onChange={(e) => up({ title: e.target.value })} /><textarea rows={3} placeholder="Column text" value={c.body} onChange={(e) => up({ body: e.target.value })} /><ImageInput value={c.imageUrl} onChange={(v) => up({ imageUrl: v })} /></>} />;
    case "gallery": return <>{t("title", "Title (optional)")}<Items list={b.images} blank={() => ({ url: "", caption: "", link: "" })} max={8} add="+ Add picture" onChange={(images) => set({ images })} render={(g, up) => <><ImageInput value={g.url} onChange={(v) => up({ url: v })} /><input placeholder="Caption (optional)" value={g.caption} onChange={(e) => up({ caption: e.target.value })} /><input placeholder="Link (optional) https://…" value={g.link} onChange={(e) => up({ link: e.target.value })} /></>} /></>;
    case "speakers": return <>{t("title", "Title")}<Items list={b.people} blank={() => ({ name: "", role: "", bio: "", photoUrl: "" })} max={12} add="+ Add person" onChange={(people) => set({ people })} render={(p, up) => <><input placeholder="Name" value={p.name} onChange={(e) => up({ name: e.target.value })} /><input placeholder="Job title" value={p.role} onChange={(e) => up({ role: e.target.value })} /><textarea rows={2} placeholder="Short bio" value={p.bio} onChange={(e) => up({ bio: e.target.value })} /><ImageInput value={p.photoUrl} onChange={(v) => up({ photoUrl: v })} placeholder="Photo link, or upload one (optional)" /></>} /></>;
    case "agenda": return <>{t("title", "Title")}<Items list={b.items} blank={() => ({ time: "", title: "", detail: "" })} max={20} add="+ Add item" onChange={(items) => set({ items })} render={(a, up) => <><input placeholder="Time, e.g. 10:00" value={a.time} onChange={(e) => up({ time: e.target.value })} /><input placeholder="Title" value={a.title} onChange={(e) => up({ title: e.target.value })} /><input placeholder="Details (optional)" value={a.detail} onChange={(e) => up({ detail: e.target.value })} /></>} /></>;
    case "countdown": return <>{t("label", "Label")}<Field label="Counts down to"><input type="datetime-local" value={toLocal(b.target)} onChange={(e) => set({ target: e.target.value ? new Date(e.target.value).toISOString() : "" })} /></Field></>;
    case "faq": return <>{t("title", "Title")}<Items list={b.items} blank={() => ({ q: "", a: "" })} max={15} add="+ Add question" onChange={(items) => set({ items })} render={(f, up) => <><input placeholder="Question" value={f.q} onChange={(e) => up({ q: e.target.value })} /><textarea rows={2} placeholder="Answer" value={f.a} onChange={(e) => up({ a: e.target.value })} /></>} /></>;
    case "contact": return <>{t("title", "Title")}{area("text", "Text", 3)}{t("email", "Contact email (optional)", { type: "email" })}</>;
    case "spacer": return <Field label="Size"><Sel value={b.size} onChange={(v) => set({ size: v })} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} /></Field>;
    case "banner": return pc ? <HeroControls pg={pc.pg} edit={pc.edit} /> : null;
    case "title": return pc ? <Field label="Headline" hint="Shown with the event name and dates underneath."><input value={pc.pg.headline} onChange={(e) => pc.edit({ headline: e.target.value })} maxLength={120} /></Field> : null;
    case "intro": return pc ? <Field label="Introduction" hint="Blank line = new paragraph. Use - for bullets, **bold**, *italic*, [text](https://link)."><textarea rows={4} value={pc.pg.intro} onChange={(e) => pc.edit({ intro: e.target.value })} maxLength={2000} /></Field> : null;
    case "hero": return <>{t("headline", "Headline", { maxLength: 120 })}<Field label="Text"><textarea rows={3} maxLength={400} value={b.text || ""} onChange={(e) => set({ text: e.target.value })} /></Field>{t("btn1Label", "First button label", { maxLength: 40 })}{t("btn1Url", "First button link", { placeholder: "#webinars, #/login or https://…" })}{t("btn2Label", "Second button label (optional)", { maxLength: 40 })}{t("btn2Url", "Second button link", { placeholder: "#/login or https://…" })}<Field label="Video on the right (optional)" hint="Replaces the webinar card."><VideoInput value={b.videoUrl} onChange={(v) => set({ videoUrl: v })} /></Field><label className="check"><input type="checkbox" checked={!!b.autoplay} onChange={(e) => set({ autoplay: e.target.checked })} /> Play automatically (starts muted, because browsers block sound until someone taps)</label><label className="check"><input type="checkbox" checked={!!b.hideCard} onChange={(e) => set({ hideCard: e.target.checked })} /> Show nothing on the right when there is no video or picture (hides the webinar card)</label><Field label="Picture on the right (optional)" hint="Leave empty to show the live or next webinar instead."><ImageInput value={b.imageUrl} onChange={(v) => set({ imageUrl: v })} /></Field></>;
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
      <BlockStyle b={b} set={set} />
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
          <details className="style-details"><summary>Size and spacing</summary><BlockStyle b={c} set={(patch) => upd(i, patch)} /></details>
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
export default function PageEditor({ site = false }) {
  const { user, can, loading, isPlatform, activeEvent, events, reloadEvents } = useAuth();
  const [siteEv, setSiteEv] = useState(null);
  useEffect(() => { if (site) api("/api/events/site").then(setSiteEv).catch(() => {}); }, [site]);
  const ev = site ? siteEv : events.find((e) => e.id === activeEvent);
  const [pg, setPg] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = useRef(false);
  const pgRef = useRef(null);
  const [newType, setNewType] = useState("text");
  const [history, setHistory] = useState([]);

  useEffect(() => {
    setSaved(false);
    setHistory([]);
    if (!ev) return setPg(null);
    setPg({ ...ev.page, blocks: ev.page.blocks.map((b) => ({ ...b })) });
  }, [activeEvent, events.length, site, siteEv]);

  pgRef.current = pg;
  const send = usePageSync(ev?.id, {
    onState: (page) => { setPg(page); setSaved(false); },
    onHello: () => { if (pgRef.current) send("state", { page: pgRef.current }); },
    onSaved: () => setSaved(true),
  });
  // Tell the live preview tab about every change made here.
  useEffect(() => { if (changed.current && pg) { changed.current = false; send("state", { page: pg }); } }, [pg, send]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next={site ? "#/platform/page" : "#/admin/page"} />;
  if (site ? !isPlatform : (!isPlatform && !can("events.manage"))) return <p className="error">You don't have permission to edit the public page.</p>;
  if (!ev && site) return <p className="muted">Loading…</p>;
  if (!ev) return <section><h1>Public Page</h1><p className="notice">Choose an event first. <a href="#/admin">Go to Events</a></p></section>;
  if (!pg) return <p className="muted">Loading…</p>;

    // Removing anything keeps a copy so it can be undone.
  const edit = (patch) => {
    setSaved(false);
    changed.current = true;
    if (patch.blocks && totalBlocks(patch.blocks) < totalBlocks(pg.blocks)) setHistory((h) => [...h.slice(-19), pg.blocks]);
    setPg((p) => ({ ...p, ...patch }));
  };
  const undo = () => { const last = history[history.length - 1]; if (!last) return; setHistory(history.slice(0, -1)); setSaved(false); changed.current = true; setPg((p) => ({ ...p, blocks: last })); };
  const set = (k) => (e) => edit({ [k]: e.target.value });
  const setBlocks = (blocks) => edit({ blocks });
  const patchBlock = (i, patch) => setBlocks(pg.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const addBlock = () => setBlocks([...pg.blocks, { id: uid(), type: newType, hidden: false, menuLabel: "", ...TYPES[newType][1]() }]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/events/${ev.id}`, { method: "PATCH", body: { page: pg } });
      if (!site) await reloadEvents();
      setSaved(true);
      send("saved");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function resetEvent() {
    if (!window.confirm("Reset this page to the standard layout (title, introduction, webinars)? Blocks you added will be removed. Nothing is saved until you press Save.")) return;
    edit({ blocks: [{ id: "title", type: "title" }, { id: "intro", type: "intro" }, { id: "webinars", type: "webinars", title: "Webinars", menuLabel: "Webinars" }], heroUrl: "", headline: "", intro: "" });
  }

  async function resetSite() {
    if (!window.confirm("Reset the home page to the original design? Your changes to it will be lost.")) return;
    setBusy(true); setError("");
    try {
      await api("/api/admin/events/site", { method: "PATCH", body: { reset: true } });
      setSiteEv(await api("/api/events/site"));
      send("saved");
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <section>
      <div className="bar">
        <div>
          <p className="small">{site ? <a href="#/platform">← Platform</a> : <a href="#/admin">← Events</a>}</p>
          <h1>Public Page · {site ? "Participate (main page)" : ev.name}</h1>
          <p className="muted small">{site ? "The home page of the whole system: what anyone sees when they open the web address and are not signed in." : "What registrants see when they sign in."} Open the live preview in a new tab to see changes as you make them, and to drag and remove blocks there. Nothing goes live until you save.</p>
        </div>
        <span className="btns nowrap">
          {site ? <button type="button" className="btn ghost" disabled={busy} onClick={resetSite}>Reset to original</button> : <button type="button" className="btn ghost" disabled={busy} onClick={resetEvent}>Reset to standard layout</button>}
          <a className="btn ghost" href={`#/preview/${ev.id}`} target="_blank" rel="noopener noreferrer">Live preview ↗</a>
          <a className="btn ghost" href={`#/e/${ev.id}`} target="_blank" rel="noopener noreferrer">View page ↗</a>
        </span>
      </div>

      <div>
        <PageEditContext.Provider value={{ pg, edit }}><form className="form wide edit-pane" onSubmit={save}>
          <fieldset>
            <legend>Look and feel</legend>
            <Field label="Theme"><Sel value={pg.theme} onChange={(v) => edit({ theme: v })} options={[["dark", "Dark"], ["light", "Light"]]} /></Field>
            <Field label="Font"><Sel value={pg.font} onChange={(v) => edit({ font: v })} options={[["sans", "Modern (sans-serif)"], ["serif", "Classic (serif)"]]} /></Field>
            <Field label="Accent colour"><input value={pg.accent} onChange={set("accent")} placeholder="#8b7cff" maxLength={7} /></Field>
            <Field label="Logo (menu bar)"><ImageInput value={pg.logoUrl} onChange={(v) => edit({ logoUrl: v })} /></Field>
            <Field label="Background image"><ImageInput value={pg.bgUrl} onChange={(v) => edit({ bgUrl: v })} /></Field>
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
                {b.type !== "row" && <details className="style-details"><summary>Size and spacing</summary><BlockStyle b={b} set={(patch) => patchBlock(i, patch)} /></details>}
                {!["divider", "spacer"].includes(b.type) && <Field label="Name in menu bar (optional)"><input value={b.menuLabel || ""} maxLength={30} onChange={(e) => patchBlock(i, { menuLabel: e.target.value })} /></Field>}
              </div>
            ))}
            {pg.blocks.length < 40 && (
              <div className="regq-row">
                <Sel value={newType} onChange={setNewType} options={Object.entries(TYPES).filter(([k]) => !["banner", "title", "intro"].includes(k) || !pg.blocks.some((x) => x.type === k)).map(([k, v]) => [k, v[0]])} />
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
        </form></PageEditContext.Provider>

      </div>
    </section>
  );
}
