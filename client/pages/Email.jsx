import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import Login from "./Login.jsx";
import ImageInput from "./ImageInput.jsx";
import { renderEmail } from "../../shared/emailRender.js";
import { uid } from "./pageOps.js";

const LABELS = { heading: "Heading", text: "Text", image: "Image", button: "Button", webinar: "Webinar card", columns: "Two columns", divider: "Divider", spacer: "Space", footer: "Footer" };
const NEW = {
  heading: () => ({ text: "A headline", size: "medium", align: "left" }),
  text: () => ({ body: "Hi {name},\n\nWrite your message here. Use **double stars** for bold.", align: "left" }),
  image: () => ({ url: "", link: "", alt: "", full: false }),
  button: () => ({ label: "Find out more", url: "https://", align: "center" }),
  webinar: () => ({ label: "Your webinar", button: "Join the webinar" }),
  columns: () => ({ left: "Left column", right: "Right column" }),
  divider: () => ({}), spacer: () => ({ height: 24 }),
  footer: () => ({ text: "You are receiving this because you registered for our event." }),
};
const mk = (type) => ({ id: uid(), type, hidden: false, ...NEW[type]() });
const base = (subject, blocks) => ({ subject, preheader: "", accent: "#6b5bff", bg: "#f3f2fb", cardBg: "#ffffff", ink: "#1a1840", font: "sans", blocks });
const STARTERS = {
  Blank: () => base("", [mk("heading"), mk("text"), mk("footer")]),
  Announcement: () => base("Big news from {webinar}", [{ ...mk("heading"), text: "Big news", size: "large" }, { ...mk("text"), body: "Hi {name},\n\nWe have something exciting to share with you. Tell people what is new and why it matters." }, mk("webinar"), mk("footer")]),
  Reminder: () => base("Don't forget: {webinar}", [{ ...mk("heading"), text: "See you soon" }, { ...mk("text"), body: "Hi {name},\n\nA quick reminder that {webinar} starts on {date}. Your personal link is below." }, mk("webinar"), mk("footer")]),
  "Thank you": () => base("Thank you for joining", [{ ...mk("heading"), text: "Thank you!" }, { ...mk("text"), body: "Hi {name},\n\nThanks for being part of {webinar}. We hope you enjoyed it." }, { ...mk("button"), label: "Visit our website" }, mk("footer")]),
};
const move = (a, i, d) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return b; [b[i], b[j]] = [b[j], b[i]]; return b; };

function Fields({ b, set }) {
  const row = (label, el) => <label>{label}{el}</label>;
  const input = (k, extra = {}) => <input value={b[k] || ""} onChange={(e) => set({ [k]: e.target.value })} {...extra} />;
  const sel = (k, opts) => <select value={b[k]} onChange={(e) => set({ [k]: e.target.value })}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  const aligns = [["left", "Left"], ["center", "Centre"], ["right", "Right"]];
  if (b.type === "heading") return <>{row("Heading", input("text", { maxLength: 200 }))}{row("Size", sel("size", [["large", "Large"], ["medium", "Medium"], ["small", "Small"]]))}{row("Align", sel("align", aligns))}</>;
  if (b.type === "text") return <>{row("Message", <textarea rows={7} value={b.body || ""} onChange={(e) => set({ body: e.target.value })} />)}{row("Align", sel("align", aligns))}<p className="hint">Leave a blank line between paragraphs. Use {"{name}"}, {"{webinar}"}, {"{date}"} and {"{link}"} to personalise.</p></>;
  if (b.type === "image") return <><ImageInput value={b.url} onChange={(url) => set({ url })} />{row("Link when clicked (optional)", input("link", { placeholder: "https://" }))}{row("Description for screen readers", input("alt"))}<label className="check"><input type="checkbox" checked={!!b.full} onChange={(e) => set({ full: e.target.checked })} /> Full width, edge to edge</label></>;
  if (b.type === "button") return <>{row("Button text", input("label", { maxLength: 60 }))}{row("Link", input("url", { placeholder: "https://  or  {link} for the join link" }))}{row("Align", sel("align", aligns))}</>;
  if (b.type === "webinar") return <>{row("Small title", input("label"))}{row("Button text", input("button"))}<p className="hint">Shows each person the webinar they registered for, its date and their own join link.</p></>;
  if (b.type === "columns") return <>{row("Left column", <textarea rows={4} value={b.left || ""} onChange={(e) => set({ left: e.target.value })} />)}{row("Right column", <textarea rows={4} value={b.right || ""} onChange={(e) => set({ right: e.target.value })} />)}</>;
  if (b.type === "spacer") return row("Height", <input type="range" min={8} max={120} value={b.height || 24} onChange={(e) => set({ height: +e.target.value })} />);
  if (b.type === "footer") return row("Small print", <textarea rows={3} value={b.text || ""} onChange={(e) => set({ text: e.target.value })} />);
  return <p className="hint">A thin line across the email.</p>;
}

/** Build proper emails from blocks, preview them as they will look, save them, test them and send them to an event's registrants. */
export default function Email() {
  const { user, can, loading, isPlatform, activeEvent, events } = useAuth();
  const ev = events.find((e) => e.id === activeEvent);
  const [info, setInfo] = useState(null);
  const [tpls, setTpls] = useState([]);
  const [design, setDesign] = useState(null);
  const [tplId, setTplId] = useState(null);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(null);
  const [device, setDevice] = useState("desktop");
  const [audience, setAudience] = useState("all");
  const [add, setAdd] = useState("text");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const load = () => { if (!ev) return; api(`/api/admin/events/${ev.id}/email`).then(setInfo).catch((e) => setError(e.message)); api(`/api/admin/events/${ev.id}/email/templates`).then(setTpls).catch(() => {}); };
  useEffect(() => { setInfo(null); setDesign(null); setTplId(null); setError(""); setNote(""); setAudience("all"); load(); }, [activeEvent]);

  const sample = useMemo(() => {
    const w = (ev && info?.audiences?.find((a) => a.id !== "all")) || null;
    return { name: user?.firstName || "Alex", webinar: w?.label || "Your webinar title", date: "Tuesday 3 March 2026, 10:00 UTC", link: "https://participate-online.com/#/join/sample" };
  }, [info, user, ev]);
  const preview = useMemo(() => (design ? renderEmail(design, sample, location.origin).html : ""), [design, sample]);

  if (loading) return <p className="muted">Loading…</p>;
  if (!user) return <Login next="#/admin/email" />;
  if (!isPlatform && !can("events.manage")) return <p className="error">You don't have permission to send email.</p>;
  if (!ev) return <section><h1>Email</h1><p className="notice">Choose an event on the <a href="#/admin">Events</a> page first.</p></section>;

  const count = info?.audiences.find((a) => a.id === audience)?.count ?? 0;
  const upd = (patch) => { setNote(""); setDesign((d) => ({ ...d, ...patch })); };
  const setBlock = (id, patch) => upd({ blocks: design.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const startNew = (k) => { setDesign(STARTERS[k]()); setTplId(null); setName(k === "Blank" ? "" : k); setOpen(null); setError(""); setNote(""); };
  const guard = async (what, fn) => { setBusy(what); setError(""); setNote(""); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(""); } };

  const save = () => guard("save", async () => {
    const body = { name: name || design.subject || "Untitled email", design };
    const t = tplId ? await api(`/api/admin/events/${ev.id}/email/templates/${tplId}`, { method: "PUT", body }) : await api(`/api/admin/events/${ev.id}/email/templates`, { method: "POST", body });
    setTplId(t.id); setName(t.name); setDesign(t.design); setNote("Saved."); load();
  });
  const test = () => guard("test", async () => { const r = await api(`/api/admin/events/${ev.id}/email/test`, { method: "POST", body: { design, audience } }); setNote(`Test sent to ${r.to}.`); });
  const sendAll = () => {
    if (!window.confirm(`Send this email to ${count} ${count === 1 ? "person" : "people"}? It can't be recalled.`)) return;
    guard("send", async () => { const r = await api(`/api/admin/events/${ev.id}/email`, { method: "POST", body: { audience, design } }); setNote(`On its way to ${r.sent} ${r.sent === 1 ? "person" : "people"}.`); load(); });
  };
  const del = (t) => { if (!window.confirm(`Delete "${t.name}"?`)) return; guard("del", async () => { await api(`/api/admin/events/${ev.id}/email/templates/${t.id}`, { method: "DELETE" }); load(); }); };

  if (!design) {
    return (
      <section className="stack">
        <p className="small"><a href="#/admin">← Events</a></p>
        <h1>Communication · Email</h1>
        <p className="muted small">Build emails for <b>{ev.name}</b> from blocks, see how they will look, and send them to the people registered.</p>
        {info && !info.configured && <p className="notice">Email isn't switched on for this system yet, so emails can't be sent. You can still design and save them.</p>}
        {error && <p className="error">{error}</p>}
        <div className="card stack"><h2>Start a new email</h2>
          <div className="row-wrap">{Object.keys(STARTERS).map((k) => <button key={k} className="btn" onClick={() => startNew(k)}>{k}</button>)}</div>
        </div>
        {tpls.length > 0 && (
          <div className="card stack"><h2>Saved emails</h2>
            {tpls.map((t) => (
              <div key={t.id} className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span><b>{t.name}</b> <span className="muted small">· {t.design.subject || "no subject"}</span></span>
                <span className="row-wrap"><button className="btn small" onClick={() => { setDesign(t.design); setTplId(t.id); setName(t.name); setOpen(null); }}>Open</button><button className="btn small ghost" onClick={() => del(t)}>Delete</button></span>
              </div>
            ))}
          </div>
        )}
        {info?.log?.length > 0 && (
          <div className="card stack"><h2>Sent so far</h2>
            <table><thead><tr><th>When</th><th>Subject</th><th>To</th><th>People</th></tr></thead><tbody>
              {info.log.map((l) => <tr key={l.id}><td>{new Date(l.at).toLocaleString("en-GB")}</td><td>{l.subject}</td><td>{l.audience}</td><td>{l.count}</td></tr>)}
            </tbody></table>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="stack eb">
      <div className="eb-bar">
        <button className="btn small ghost" onClick={() => { setDesign(null); load(); }}>← All emails</button>
        <input className="eb-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this email (only you see it)" maxLength={80} />
        <button className="btn ghost" disabled={!!busy} onClick={save}>{busy === "save" ? "Saving…" : "Save"}</button>
        <button className="btn ghost" disabled={!!busy || !info?.configured} onClick={test} title="Sends a sample to your own address">Send test to me</button>
        <select value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Send to">
          {(info?.audiences || []).map((a) => <option key={a.id} value={a.id}>{a.label} ({a.count})</option>)}
        </select>
        <button className="btn" disabled={!!busy || !info?.configured || !count || !design.subject} onClick={sendAll}>{busy === "send" ? "Sending…" : `Send to ${count}`}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {note && <p className="notice">{note}</p>}
      {info && !info.configured && <p className="notice">Email isn't switched on for this system yet, so sending is off. Everything else works.</p>}
      <div className="eb-grid">
        <div className="eb-side stack">
          <div className="card stack">
            <label>Subject<input value={design.subject} maxLength={150} onChange={(e) => upd({ subject: e.target.value })} placeholder="What people see in their inbox" /></label>
            <label>Preview text<input value={design.preheader} maxLength={200} onChange={(e) => upd({ preheader: e.target.value })} placeholder="The grey line after the subject" /></label>
            <div className="row-wrap">
              <label>Button colour<input type="color" value={design.accent || "#6b5bff"} onChange={(e) => upd({ accent: e.target.value })} /></label>
              <label>Background<input type="color" value={design.bg || "#f3f2fb"} onChange={(e) => upd({ bg: e.target.value })} /></label>
              <label>Email colour<input type="color" value={design.cardBg || "#ffffff"} onChange={(e) => upd({ cardBg: e.target.value })} /></label>
              <label>Text colour<input type="color" value={design.ink || "#1a1840"} onChange={(e) => upd({ ink: e.target.value })} /></label>
              <label>Font<select value={design.font} onChange={(e) => upd({ font: e.target.value })}><option value="sans">Clean</option><option value="serif">Classic</option><option value="mono">Typewriter</option></select></label>
            </div>
          </div>
          {design.blocks.map((b, i) => (
            <div key={b.id} className={`card eb-block ${b.hidden ? "off" : ""}`}>
              <div className="eb-head">
                <button type="button" className="linklike" onClick={() => setOpen(open === b.id ? null : b.id)}>{open === b.id ? "▾" : "▸"} <b>{LABELS[b.type]}</b> <span className="muted small">{(b.text || b.label || b.body || b.left || "").slice(0, 28)}</span></button>
                <span className="eb-tools">
                  <button type="button" className="btn small ghost" aria-label="Move up" disabled={i === 0} onClick={() => upd({ blocks: move(design.blocks, i, -1) })}>↑</button>
                  <button type="button" className="btn small ghost" aria-label="Move down" disabled={i === design.blocks.length - 1} onClick={() => upd({ blocks: move(design.blocks, i, 1) })}>↓</button>
                  <button type="button" className="btn small ghost" aria-label="Copy" onClick={() => { const c = { ...b, id: uid() }; const a = [...design.blocks]; a.splice(i + 1, 0, c); upd({ blocks: a }); setOpen(c.id); }}>⧉</button>
                  <button type="button" className="btn small ghost" aria-label={b.hidden ? "Show" : "Hide"} onClick={() => setBlock(b.id, { hidden: !b.hidden })}>{b.hidden ? "Show" : "Hide"}</button>
                  <button type="button" className="btn small ghost" aria-label="Delete" onClick={() => upd({ blocks: design.blocks.filter((x) => x.id !== b.id) })}>✕</button>
                </span>
              </div>
              {open === b.id && <div className="stack eb-fields"><Fields b={b} set={(p) => setBlock(b.id, p)} /></div>}
            </div>
          ))}
          <div className="card row-wrap">
            <select value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Block to add">{Object.entries(LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button type="button" className="btn" onClick={() => { const b = mk(add); upd({ blocks: [...design.blocks, b] }); setOpen(b.id); }}>Add block</button>
          </div>
        </div>
        <div className="eb-view">
          <div className="row-wrap"><button className={`btn small ${device === "desktop" ? "" : "ghost"}`} onClick={() => setDevice("desktop")}>Computer</button><button className={`btn small ${device === "phone" ? "" : "ghost"}`} onClick={() => setDevice("phone")}>Phone</button><span className="muted small">Preview uses sample details.</span></div>
          <div className="eb-frame"><iframe title="Email preview" sandbox="" srcDoc={preview} style={{ width: device === "phone" ? 375 : "100%", height: 760 }} /></div>
        </div>
      </div>
    </section>
  );
}
